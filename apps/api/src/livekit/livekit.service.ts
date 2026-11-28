import { Injectable, Logger } from '@nestjs/common';
import {
  CHAT_TOPIC,
  CHAT_TRANSLATION_TOPIC,
  INTERPRETER_AGENT_NAME,
  isPrivileged,
  LOBBY_TOPIC,
  MAX_MEETING_MEMBERS,
  PARTICIPANT_ATTR,
  type ChatMessageDto,
  type ChatTranslationEvent,
  type MemberRole,
  type ParticipantMetadata,
  type RoomMetadata,
  type RoomPermissions,
} from '@gg-meet/shared';
import {
  AccessToken,
  AgentDispatchClient,
  DataPacket_Kind,
  RoomServiceClient,
  TrackSource,
  type ParticipantInfo,
} from 'livekit-server-sdk';
import { AppConfig } from '../config';

const SCREEN_SOURCES = [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO];
const BATCH_SIZE = 50;
/** Thời gian giữ chỗ chia sẻ màn hình sau khi được cấp quyền, chờ trình duyệt bắt đầu phát */
const SCREEN_RESERVE_MS = 20_000;
const encoder = new TextEncoder();

export interface MemberAccess {
  role: MemberRole;
  /** Được chủ phòng cho phát biểu: bật được mic kể cả khi phòng khóa mic */
  canSpeak: boolean;
}

/**
 * Quyền phát của một người, tính từ vai trò, quyền nói riêng và quyền toàn phòng.
 * Chia sẻ màn hình không bao giờ có sẵn: chỉ người đang giữ lượt chia sẻ (`sharingScreen`) mới được phát.
 */
export function publishPermissionFor(
  { role, canSpeak }: MemberAccess,
  permissions: RoomPermissions,
  sharingScreen = false,
) {
  const privileged = isPrivileged(role);
  const sources: TrackSource[] = [];
  if (privileged || permissions.allowMic || canSpeak) sources.push(TrackSource.MICROPHONE);
  if (privileged || permissions.allowCamera) sources.push(TrackSource.CAMERA);
  if (sharingScreen && (privileged || permissions.allowScreenShare)) sources.push(...SCREEN_SOURCES);

  // Lưu ý: danh sách nguồn RỖNG trong LiveKit nghĩa là "được phát tất cả",
  // nên khi không còn nguồn nào phải tắt hẳn canPublish.
  return sources.length ? { canPublish: true, canPublishSources: sources } : { canPublish: false, canPublishSources: [] };
}

function roleOf(p: ParticipantInfo): MemberRole {
  try {
    return (JSON.parse(p.metadata || '{}') as Partial<ParticipantMetadata>).role ?? 'MEMBER';
  } catch {
    return 'MEMBER';
  }
}

const accessOf = (p: ParticipantInfo): MemberAccess => ({
  role: roleOf(p),
  canSpeak: p.attributes?.[PARTICIPANT_ATTR.speaker] === '1',
});

const isSharingScreen = (p: ParticipantInfo) => p.tracks.some((t) => t.source === TrackSource.SCREEN_SHARE);

export type ScreenShareClaim = { ok: true } | { ok: false; sharerName: string };

async function inBatches<T>(items: T[], fn: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    await Promise.allSettled(items.slice(i, i + BATCH_SIZE).map(fn));
  }
}

/** Cầu nối tới LiveKit (media plane). Mọi kiểm soát quyền đều thực hiện ở đây, phía server */
@Injectable()
export class LivekitService {
  private readonly logger = new Logger(LivekitService.name);
  private readonly rooms: RoomServiceClient;
  private readonly dispatch: AgentDispatchClient;
  /**
   * Người đang giữ lượt chia sẻ màn hình của từng phòng.
   * Lưu trong bộ nhớ: đủ cho một tiến trình api. Chạy nhiều bản api thì cần chuyển sang Redis.
   */
  private readonly screenHolders = new Map<string, { identity: string; since: number }>();

  constructor(private readonly config: AppConfig) {
    const { url, apiKey, apiSecret } = config.livekit;
    const host = url.replace(/^ws/, 'http');
    this.rooms = new RoomServiceClient(host, apiKey, apiSecret);
    this.dispatch = new AgentDispatchClient(host, apiKey, apiSecret);
  }

  /** Gọi agent phiên dịch vào phòng (nếu chưa có) */
  async ensureInterpreter(roomName: string): Promise<void> {
    const existing = await this.dispatch.listDispatch(roomName).catch(() => []);
    if (existing.some((d) => d.agentName === INTERPRETER_AGENT_NAME)) return;
    await this.dispatch.createDispatch(roomName, INTERPRETER_AGENT_NAME);
  }

  /** Huỷ lệnh gọi agent. Agent cũng tự rời phòng khi thấy metadata tắt phiên dịch */
  async removeInterpreter(roomName: string): Promise<void> {
    const existing = await this.dispatch.listDispatch(roomName).catch(() => []);
    await Promise.allSettled(
      existing
        .filter((d) => d.agentName === INTERPRETER_AGENT_NAME)
        .map((d) => this.dispatch.deleteDispatch(d.id, roomName)),
    );
  }

  get publicUrl(): string {
    return this.config.livekit.url;
  }

  /** Tạo phòng LiveKit nếu chưa có, và ghi trạng thái hiện tại vào metadata phòng */
  async ensureRoom(name: string, metadata: RoomMetadata): Promise<void> {
    const json = JSON.stringify(metadata);
    await this.rooms.createRoom({ name, maxParticipants: MAX_MEETING_MEMBERS, emptyTimeout: 300, metadata: json });
    await this.rooms.updateRoomMetadata(name, json);
  }

  async updateRoomMetadata(name: string, metadata: RoomMetadata): Promise<void> {
    try {
      await this.rooms.updateRoomMetadata(name, JSON.stringify(metadata));
    } catch (e) {
      this.logger.warn(`Không cập nhật được metadata phòng ${name}: ${String(e)}`);
    }
  }

  async createToken(params: {
    roomName: string;
    identity: string;
    name: string;
    access: MemberAccess;
    permissions: RoomPermissions;
  }): Promise<string> {
    const { apiKey, apiSecret } = this.config.livekit;
    const token = new AccessToken(apiKey, apiSecret, {
      identity: params.identity,
      name: params.name,
      metadata: JSON.stringify({ role: params.access.role } satisfies ParticipantMetadata),
      attributes: params.access.canSpeak ? { [PARTICIPANT_ATTR.speaker]: '1' } : undefined,
      ttl: '6h',
    });
    token.addGrant({
      room: params.roomName,
      roomJoin: true,
      canSubscribe: true,
      // Chat, giơ tay đi qua api để server kiểm tra quyền, nên client không được tự gửi data hay sửa attribute
      canPublishData: false,
      canUpdateOwnMetadata: false,
      roomAdmin: isPrivileged(params.access.role),
      ...publishPermissionFor(params.access, params.permissions),
    });
    return token.toJwt();
  }

  private async listParticipants(roomName: string): Promise<ParticipantInfo[]> {
    try {
      return await this.rooms.listParticipants(roomName);
    } catch {
      return []; // phòng chưa có ai vào
    }
  }

  private async getParticipant(roomName: string, identity: string): Promise<ParticipantInfo | null> {
    try {
      return await this.rooms.getParticipant(roomName, identity);
    } catch {
      return null; // người này không còn trong phòng
    }
  }

  /** Tắt các track mà người này không còn được phép phát */
  private async muteRevoked(roomName: string, p: ParticipantInfo, allowed: TrackSource[]) {
    const revoked = p.tracks.filter((t) => !allowed.includes(t.source) && !t.muted);
    await Promise.allSettled(revoked.map((t) => this.rooms.mutePublishedTrack(roomName, p.identity, t.sid, true)));
  }

  /**
   * Áp dụng quyền toàn phòng mới cho mọi thành viên đang trong phòng.
   * `speakers` là những người đang được cho phát biểu (vẫn giữ quyền mic).
   */
  async applyPermissions(roomName: string, metadata: RoomMetadata, speakers: ReadonlySet<string>): Promise<number> {
    const members = (await this.listParticipants(roomName)).filter((p) => !isPrivileged(roleOf(p)));

    await inBatches(members, async (p) => {
      const perm = publishPermissionFor(
        { role: 'MEMBER', canSpeak: speakers.has(p.identity) },
        metadata.permissions,
        this.holdsScreen(roomName, p.identity),
      );
      await this.rooms.updateParticipant(roomName, p.identity, {
        permission: { canSubscribe: true, canPublishData: false, ...perm },
      });
      await this.muteRevoked(roomName, p, perm.canPublishSources);
    });

    await this.updateRoomMetadata(roomName, metadata);
    return members.length;
  }

  /** Cập nhật vai trò / quyền nói của một người đang trong phòng */
  async setParticipantAccess(roomName: string, identity: string, access: MemberAccess, permissions: RoomPermissions) {
    const p = await this.getParticipant(roomName, identity);
    if (!p) return;

    const perm = publishPermissionFor(access, permissions, this.holdsScreen(roomName, identity));
    await this.rooms.updateParticipant(roomName, identity, {
      metadata: JSON.stringify({ role: access.role } satisfies ParticipantMetadata),
      permission: { canSubscribe: true, canPublishData: false, ...perm },
      // Được cho phát biểu thì tự hạ tay
      attributes: access.canSpeak
        ? { [PARTICIPANT_ATTR.speaker]: '1', [PARTICIPANT_ATTR.hand]: '' }
        : { [PARTICIPANT_ATTR.speaker]: '' },
    });
    await this.muteRevoked(roomName, p, perm.canPublishSources);
  }

  async setHand(roomName: string, identity: string, raised: boolean): Promise<void> {
    await this.rooms.updateParticipant(roomName, identity, {
      attributes: { [PARTICIPANT_ATTR.hand]: raised ? String(Date.now()) : '' },
    });
  }

  /**
   * Số người đang kết nối trong từng phòng LiveKit (kể cả AI phiên dịch).
   * Phòng không có trong kết quả = chưa ai kết nối. null = không hỏi được LiveKit
   */
  async onlineCounts(roomNames: string[]): Promise<Map<string, number> | null> {
    if (!roomNames.length) return new Map();
    try {
      const rooms = await this.rooms.listRooms(roomNames);
      return new Map(rooms.map((r) => [r.name, r.numParticipants]));
    } catch (e) {
      this.logger.warn(`Không lấy được danh sách phòng LiveKit: ${String(e)}`);
      return null;
    }
  }

  async removeParticipant(roomName: string, identity: string): Promise<void> {
    try {
      await this.rooms.removeParticipant(roomName, identity);
    } catch {
      // người này đã rời phòng
    }
  }

  /** Đóng phòng LiveKit: mọi người (kể cả agent) bị ngắt với lý do ROOM_DELETED */
  async deleteRoom(roomName: string): Promise<void> {
    this.screenHolders.delete(roomName);
    try {
      await this.rooms.deleteRoom(roomName);
    } catch (e) {
      this.logger.warn(`Không đóng được phòng ${roomName}: ${String(e)}`); // phòng có thể đã tự đóng
    }
  }

  private holdsScreen(roomName: string, identity: string): boolean {
    return this.screenHolders.get(roomName)?.identity === identity;
  }

  private async setScreenPermission(roomName: string, p: ParticipantInfo, permissions: RoomPermissions, on: boolean) {
    const perm = publishPermissionFor(accessOf(p), permissions, on);
    await this.rooms.updateParticipant(roomName, p.identity, {
      permission: { canSubscribe: true, canPublishData: false, ...perm },
    });
    if (!on) await this.muteRevoked(roomName, p, perm.canPublishSources);
  }

  /**
   * Xin lượt chia sẻ màn hình. Thành công khi không ai khác đang chia sẻ (hoặc vừa được cấp lượt và đang
   * mở hộp chọn màn hình). Người được cấp lượt mới có quyền phát nguồn màn hình trong LiveKit.
   */
  async claimScreenShare(roomName: string, identity: string, permissions: RoomPermissions): Promise<ScreenShareClaim> {
    const participants = await this.listParticipants(roomName);
    const me = participants.find((p) => p.identity === identity);
    if (!me) return { ok: false, sharerName: '' };

    // Kiểm tra và giữ chỗ liền nhau, không có await ở giữa, để hai người bấm cùng lúc chỉ một người được
    const sharer = participants.find((p) => p.identity !== identity && isSharingScreen(p));
    if (sharer) return { ok: false, sharerName: sharer.name || sharer.identity };
    const holder = this.screenHolders.get(roomName);
    const holderInfo = holder && participants.find((p) => p.identity === holder.identity);
    if (holder && holder.identity !== identity && holderInfo && Date.now() - holder.since < SCREEN_RESERVE_MS) {
      return { ok: false, sharerName: holderInfo.name || holderInfo.identity };
    }
    this.screenHolders.set(roomName, { identity, since: Date.now() });

    // Người giữ lượt cũ (đã ngừng chia sẻ nhưng chưa trả lượt) mất quyền phát màn hình
    if (holderInfo && holderInfo.identity !== identity) {
      await this.setScreenPermission(roomName, holderInfo, permissions, false).catch(() => undefined);
    }
    await this.setScreenPermission(roomName, me, permissions, true);
    return { ok: true };
  }

  /** Trả lượt chia sẻ màn hình */
  async releaseScreenShare(roomName: string, identity: string, permissions: RoomPermissions): Promise<void> {
    if (this.holdsScreen(roomName, identity)) this.screenHolders.delete(roomName);
    const me = await this.getParticipant(roomName, identity);
    if (me) await this.setScreenPermission(roomName, me, permissions, false);
  }

  /** Tắt mic của mọi thành viên (trừ chủ phòng và đồng chủ phòng) */
  async muteAllMics(roomName: string): Promise<number> {
    const targets = (await this.listParticipants(roomName))
      .filter((p) => !isPrivileged(roleOf(p)))
      .flatMap((p) =>
        p.tracks.filter((t) => t.source === TrackSource.MICROPHONE && !t.muted).map((t) => ({ p, t })),
      );
    await inBatches(targets, ({ p, t }) => this.rooms.mutePublishedTrack(roomName, p.identity, t.sid, true));
    return targets.length;
  }

  /**
   * Báo chủ phòng / đồng chủ phòng rằng phòng chờ vừa thay đổi (client tự tải lại danh sách qua api).
   * Chỉ gửi tới người có quyền quản lý, thành viên thường không biết ai đang chờ.
   */
  async notifyLobby(roomName: string): Promise<void> {
    const managers = (await this.listParticipants(roomName)).filter((p) => isPrivileged(roleOf(p))).map((p) => p.identity);
    if (managers.length === 0) return;
    try {
      await this.rooms.sendData(roomName, encoder.encode(JSON.stringify({ type: 'changed' })), DataPacket_Kind.RELIABLE, {
        topic: LOBBY_TOPIC,
        destinationIdentities: managers,
      });
    } catch (e) {
      this.logger.warn(`Không báo được phòng chờ của phòng ${roomName}: ${String(e)}`);
    }
  }

  /** Phát tin nhắn chat tới cả phòng qua data channel */
  async broadcastChat(roomName: string, message: ChatMessageDto): Promise<void> {
    try {
      await this.rooms.sendData(roomName, encoder.encode(JSON.stringify(message)), DataPacket_Kind.RELIABLE, {
        topic: CHAT_TOPIC,
      });
    } catch (e) {
      this.logger.warn(`Không phát được tin nhắn tới phòng ${roomName}: ${String(e)}`);
    }
  }

  /** Phát bản dịch của một tin nhắn chat tới cả phòng */
  async broadcastChatTranslation(roomName: string, event: ChatTranslationEvent): Promise<void> {
    try {
      await this.rooms.sendData(roomName, encoder.encode(JSON.stringify(event)), DataPacket_Kind.RELIABLE, {
        topic: CHAT_TRANSLATION_TOPIC,
      });
    } catch (e) {
      this.logger.warn(`Không phát được bản dịch chat tới phòng ${roomName}: ${String(e)}`);
    }
  }
}
