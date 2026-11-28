import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  isPrivileged,
  type CreateRoomInput,
  type JoinResult,
  type LanguageCode,
  type LobbyRequestDto,
  type LobbyStatus,
  type MemberRole,
  type RoomDto,
  type RoomMetadata,
  type RoomPermissions,
  type TranslationConfig,
  type UpdatePermissionsInput,
  type UpdateTranslationData,
  type ChatTranslationConfig,
  type UpdateChatTranslationData,
  type TranslationQuotaDto,
} from '@gg-meet/shared';
import { randomInt } from 'node:crypto';
import { Prisma, type Room, type RoomMember, type TranslationSession, type User } from '../generated/prisma/client';
import { AppConfig } from '../config';
import { LivekitService } from '../livekit/livekit.service';
import { LobbyService } from './lobby.service';
import { PrismaService } from '../prisma/prisma.service';
import { isQuotaExhausted, TranslationQuotaService, unbilledSec } from './translation-quota.service';

/** Bao lâu trừ thời gian AI phiên dịch một lần (giây lố tối đa khi hết hạn mức) */
const BILLING_EVERY_MS = 15_000;

const LETTERS = 'abcdefghijkmnopqrstuvwxyz'; // bỏ "l" cho dễ đọc
const randomLetters = (n: number) => Array.from({ length: n }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const newRoomCode = () => `${randomLetters(3)}-${randomLetters(4)}-${randomLetters(3)}`;

export const permissionsOf = (r: Room): RoomPermissions => ({
  allowMic: r.allowMic,
  allowCamera: r.allowCamera,
  allowScreenShare: r.allowScreenShare,
  allowChat: r.allowChat,
});

const toTranslationConfig = (s: TranslationSession | null): TranslationConfig | null =>
  s
    ? {
        sessionId: s.id,
        languageA: s.languageA as LanguageCode,
        languageB: s.languageB as LanguageCode,
        voice: s.voiceEnabled,
        keywords: s.keywords,
      }
    : null;

const chatTranslationOf = (r: Room): ChatTranslationConfig | null =>
  r.chatTranslation ? { languageA: r.chatLanguageA as LanguageCode, languageB: r.chatLanguageB as LanguageCode } : null;

const toRoomDto = (r: Room & { host: User }): RoomDto => ({
  id: r.id,
  code: r.code,
  title: r.title,
  status: r.status,
  hostId: r.hostId,
  hostName: r.host.displayName,
  maxMembers: r.maxMembers,
  permissions: permissionsOf(r),
  locked: r.locked,
  createdAt: r.createdAt.toISOString(),
});

@Injectable()
export class RoomsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(RoomsService.name);
  private billingTimer?: NodeJS.Timeout;
  private billing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
    private readonly lobby: LobbyService,
    private readonly config: AppConfig,
    private readonly quota: TranslationQuotaService,
  ) {}

  onModuleInit() {
    this.billingTimer = setInterval(() => void this.billTranslation(), BILLING_EVERY_MS);
    this.billingTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.billingTimer);
  }

  /** Trừ thời gian AI phiên dịch đang chạy, tắt phiên dịch ở phòng có chủ phòng đã hết thời gian */
  private async billTranslation() {
    if (this.billing) return;
    this.billing = true;
    try {
      for (const code of await this.quota.billActive()) {
        this.log.log(`Chủ phòng ${code} hết thời gian AI phiên dịch, tự tắt`);
        await this.stopTranslation(code).catch((e) => this.log.warn(`Không tắt được phiên dịch ${code}: ${e}`));
      }
    } catch (e) {
      this.log.warn(`Lỗi trừ thời gian AI phiên dịch: ${e}`);
    } finally {
      this.billing = false;
    }
  }

  /** Tắt AI phiên dịch của phòng, trừ nốt thời gian chưa trừ */
  private async endTranslationSessions(roomId: string) {
    const now = new Date();
    const active = await this.prisma.translationSession.findMany({ where: { roomId, endedAt: null } });
    for (const s of active) await this.quota.bill(s, now);
    await this.prisma.translationSession.updateMany({
      where: { roomId, endedAt: null },
      data: { endedAt: now, enabled: false },
    });
  }

  private async stopTranslation(code: string) {
    const room = await this.findByCode(code);
    await this.endTranslationSessions(room.id);
    await this.livekit.updateRoomMetadata(room.code, await this.metadataOf(room));
    await this.livekit.removeInterpreter(room.code);
  }

  /** Thời gian AI phiên dịch của chủ phòng, tính cả phần đang chạy chưa trừ */
  async translationQuota(code: string, userId: string): Promise<TranslationQuotaDto> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, userId);
    const active = await this.prisma.translationSession.findFirst({
      where: { roomId: room.id, endedAt: null, enabled: true, billedUserId: room.hostId },
    });
    const host = room.host;
    const usedSec = host.translationUsedSec + (active ? unbilledSec(active) : 0);
    return {
      limitSec: host.translationLimitSec,
      usedSec: host.translationLimitSec === null ? usedSec : Math.min(usedSec, host.translationLimitSec),
      hostEmail: userId === room.hostId ? host.email : null,
    };
  }

  async create(userId: string, input: CreateRoomInput): Promise<RoomDto> {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const room = await this.prisma.room.create({
          data: {
            code: newRoomCode(),
            title: input.title,
            hostId: userId,
            members: { create: { userId, role: 'HOST' } },
          },
          include: { host: true },
        });
        return toRoomDto(room);
      } catch (e) {
        // Trùng mã phòng (rất hiếm) thì thử mã khác
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
        throw e;
      }
    }
    throw new Error('Không tạo được mã phòng, thử lại sau');
  }

  /** Các cuộc họp gần đây mà người dùng là chủ phòng hoặc đã tham gia */
  async listForUser(userId: string): Promise<RoomDto[]> {
    const rooms = await this.prisma.room.findMany({
      where: { members: { some: { userId, removedAt: null } }, status: { not: 'ENDED' } },
      include: { host: true },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return rooms.map(toRoomDto);
  }

  async get(code: string): Promise<RoomDto> {
    return toRoomDto(await this.findByCode(code));
  }

  /**
   * Vào phòng. Chủ phòng, đồng chủ phòng và người đã là thành viên (đã từng vào hoặc đã được duyệt) vào thẳng
   * và nhận token LiveKit. Người chưa từng vào phải chờ duyệt: KHÔNG có token cho tới khi được duyệt.
   */
  async join(code: string, userId: string): Promise<JoinResult> {
    const room = await this.findByCode(code);
    if (room.status === 'ENDED') throw new BadRequestException('Cuộc họp này đã kết thúc');

    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const existing = await this.prisma.roomMember.findUnique({ where: { roomId_userId: { roomId: room.id, userId } } });
    const isHost = room.hostId === userId;

    if (existing?.removedAt && !isHost) throw new ForbiddenException('Bạn đã bị mời ra khỏi cuộc họp này');
    if (!existing && !isHost) {
      if (room.locked) throw new ForbiddenException('Cuộc họp đã khóa. Liên hệ chủ phòng để được vào');
      return this.knock(room, user);
    }
    // Đã là thành viên (vd. vừa được duyệt) thì xoá khỏi phòng chờ
    if (this.lobby.remove(room.code, userId)) void this.livekit.notifyLobby(room.code);

    const role: MemberRole = isHost ? 'HOST' : (existing?.role ?? 'MEMBER');
    const member = await this.prisma.roomMember.upsert({
      where: { roomId_userId: { roomId: room.id, userId } },
      create: { roomId: room.id, userId, role },
      update: { leftAt: null, role },
    });
    if (room.status === 'SCHEDULED') {
      await this.prisma.room.update({ where: { id: room.id }, data: { status: 'LIVE', startedAt: new Date() } });
    }

    const metadata = await this.metadataOf(room);
    await this.livekit.ensureRoom(room.code, metadata);
    // Phòng LiveKit có thể đã tự đóng khi không còn ai – gọi lại agent nếu phiên dịch đang bật
    if (metadata.translation) await this.livekit.ensureInterpreter(room.code);
    const token = await this.livekit.createToken({
      roomName: room.code,
      identity: user.id,
      name: user.displayName,
      access: { role, canSpeak: member.canSpeak },
      permissions: permissionsOf(room),
    });

    return { status: 'joined', room: toRoomDto({ ...room, status: 'LIVE' }), role, token, livekitUrl: this.livekit.publicUrl };
  }

  private async knock(room: Room & { host: User }, user: User): Promise<JoinResult> {
    const result = this.lobby.knock(room.code, { id: user.id, displayName: user.displayName });
    if (result.status === 'denied') {
      throw new ForbiddenException('Chủ phòng đã từ chối yêu cầu tham gia của bạn. Thử lại sau ít phút');
    }
    if (result.status === 'full') throw new ForbiddenException('Phòng chờ đang quá đông, thử lại sau');
    if (result.isNew) await this.livekit.notifyLobby(room.code);
    return { status: 'waiting', room: toRoomDto(room) };
  }

  // ---------- Phòng chờ ----------

  /** Người chờ hỏi trạng thái. `wait` = giữ request (long-poll) tới khi có thay đổi */
  async lobbyStatus(code: string, userId: string, waitMs: number, closed: Promise<void>): Promise<{ status: LobbyStatus }> {
    const status =
      waitMs > 0 ? await this.lobby.waitForChange(code, userId, waitMs, closed) : this.lobby.status(code, userId);
    return { status };
  }

  /** Người chờ tự huỷ yêu cầu */
  async cancelKnock(code: string, userId: string): Promise<{ cancelled: true }> {
    if (this.lobby.remove(code, userId)) await this.livekit.notifyLobby(code);
    return { cancelled: true };
  }

  async listLobby(code: string, userId: string): Promise<LobbyRequestDto[]> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, userId);
    return this.lobby.list(room.code);
  }

  /** Duyệt: người chờ thành thành viên (lưu DB) rồi được báo để gọi lại /join lấy token */
  async admit(code: string, actorId: string, targetId: string): Promise<{ admitted: true }> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, actorId);
    if (room.status === 'ENDED') throw new BadRequestException('Cuộc họp này đã kết thúc');
    await this.admitOne(room, targetId);
    await this.livekit.notifyLobby(room.code);
    return { admitted: true };
  }

  async admitAll(code: string, actorId: string): Promise<{ admitted: number }> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, actorId);
    if (room.status === 'ENDED') throw new BadRequestException('Cuộc họp này đã kết thúc');
    let admitted = 0;
    for (const r of this.lobby.list(room.code)) {
      try {
        await this.admitOne(room, r.userId);
        admitted++;
      } catch {
        // người này vừa huỷ hoặc đã bị mời ra, bỏ qua
      }
    }
    await this.livekit.notifyLobby(room.code);
    return { admitted };
  }

  async deny(code: string, actorId: string, targetId: string): Promise<{ denied: true }> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, actorId);
    if (!this.lobby.decide(room.code, targetId, 'denied')) throw new NotFoundException('Người này không còn chờ');
    await this.livekit.notifyLobby(room.code);
    return { denied: true };
  }

  private async admitOne(room: Room, targetId: string) {
    if (!this.lobby.isWaiting(room.code, targetId)) throw new NotFoundException('Người này không còn chờ');
    const existing = await this.prisma.roomMember.findUnique({ where: { roomId_userId: { roomId: room.id, userId: targetId } } });
    if (existing?.removedAt) throw new ForbiddenException('Người này đã bị mời ra khỏi cuộc họp');
    if (!existing) {
      // leftAt: chưa vào LiveKit; join sẽ đặt lại null khi người này thật sự vào
      await this.prisma.roomMember.create({ data: { roomId: room.id, userId: targetId, role: 'MEMBER', leftAt: new Date() } });
    }
    this.lobby.decide(room.code, targetId, 'admitted');
  }

  async updatePermissions(code: string, userId: string, input: UpdatePermissionsInput): Promise<RoomPermissions> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, userId);

    const updated = await this.prisma.room.update({ where: { id: room.id }, data: input });
    const speakers = await this.prisma.roomMember.findMany({
      where: { roomId: room.id, canSpeak: true, removedAt: null },
      select: { userId: true },
    });
    await this.livekit.applyPermissions(room.code, await this.metadataOf(updated), new Set(speakers.map((s) => s.userId)));
    return permissionsOf(updated);
  }

  async setLocked(code: string, userId: string, locked: boolean): Promise<{ locked: boolean }> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, userId);
    const updated = await this.prisma.room.update({ where: { id: room.id }, data: { locked } });
    await this.livekit.updateRoomMetadata(room.code, await this.metadataOf(updated));
    return { locked: updated.locked };
  }

  /**
   * Bật / tắt / đổi cấu hình AI phiên dịch.
   * Mỗi lần bật hoặc đổi cặp ngôn ngữ là một phiên mới.
   */
  async setTranslation(code: string, userId: string, input: UpdateTranslationData): Promise<TranslationConfig | null> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, userId);
    // Thời gian tính cho chủ phòng, kể cả khi đồng chủ phòng là người bật
    if (input.enabled && isQuotaExhausted(room.host)) {
      throw new HttpException(
        'Chủ phòng đã dùng hết thời gian AI phiên dịch. Gửi yêu cầu nâng cấp để dùng tiếp',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    await this.endTranslationSessions(room.id);
    const session = input.enabled
      ? await this.prisma.translationSession.create({
          data: {
            roomId: room.id,
            billedUserId: room.hostId,
            languageA: input.languageA,
            languageB: input.languageB,
            voiceEnabled: input.voice,
            keywords: [...new Set(input.keywords)],
          },
        })
      : null;

    const metadata = await this.metadataOf(room);
    if (session) {
      // Tạo phòng (kèm metadata) TRƯỚC khi gọi agent – nếu không, lệnh gọi agent sẽ tự tạo
      // phòng với metadata rỗng và agent tưởng phiên dịch đang tắt
      await this.livekit.ensureRoom(room.code, metadata);
      await this.livekit.ensureInterpreter(room.code);
    } else {
      await this.livekit.updateRoomMetadata(room.code, metadata);
      await this.livekit.removeInterpreter(room.code);
    }
    return toTranslationConfig(session);
  }

  /** Bật / tắt / đổi cặp ngôn ngữ dịch tin nhắn chat */
  async setChatTranslation(code: string, userId: string, input: UpdateChatTranslationData): Promise<ChatTranslationConfig | null> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, userId);
    if (input.enabled && !this.config.deepinfra) {
      throw new BadRequestException('Máy chủ chưa cấu hình DEEPINFRA_API_KEY nên chưa dịch chat được');
    }
    const updated = await this.prisma.room.update({
      where: { id: room.id },
      data: input.enabled
        ? { chatTranslation: true, chatLanguageA: input.languageA, chatLanguageB: input.languageB }
        : { chatTranslation: false },
    });
    await this.livekit.updateRoomMetadata(room.code, await this.metadataOf(updated));
    return chatTranslationOf(updated);
  }


  private async metadataOf(room: Room): Promise<RoomMetadata> {
    const session = await this.prisma.translationSession.findFirst({
      where: { roomId: room.id, endedAt: null, enabled: true },
      orderBy: { startedAt: 'desc' },
    });
    // Phòng từng bật phiên dịch mà chủ phòng hết thời gian thì báo cho mọi người là đang tạm dừng
    let translationPaused = false;
    if (!session && (await this.prisma.translationSession.count({ where: { roomId: room.id } }))) {
      const host = await this.prisma.user.findUnique({
        where: { id: room.hostId },
        select: { translationLimitSec: true, translationUsedSec: true },
      });
      translationPaused = !!host && isQuotaExhausted(host);
    }
    return {
      permissions: permissionsOf(room),
      locked: room.locked,
      translation: toTranslationConfig(session),
      chatTranslation: chatTranslationOf(room),
      translationPaused,
    };
  }

  async muteAll(code: string, userId: string): Promise<{ muted: number }> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, userId);
    return { muted: await this.livekit.muteAllMics(room.code) };
  }

  /** Thành viên tự giơ tay / hạ tay */
  async raiseHand(code: string, userId: string, raised: boolean): Promise<{ raised: boolean }> {
    const room = await this.findByCode(code);
    await this.roleOf(room.id, userId);
    await this.livekit.setHand(room.code, userId, raised);
    return { raised };
  }

  /** Xin / trả lượt chia sẻ màn hình. Mỗi lúc chỉ một người chia sẻ, người sau bị chặn */
  async setScreenShare(code: string, userId: string, active: boolean): Promise<{ active: boolean }> {
    const room = await this.findByCode(code);
    const role = await this.roleOf(room.id, userId);
    if (!active) {
      await this.livekit.releaseScreenShare(room.code, userId, permissionsOf(room));
      return { active: false };
    }
    if (!isPrivileged(role) && !room.allowScreenShare) {
      throw new ForbiddenException('Chủ phòng chưa cho phép chia sẻ màn hình');
    }
    const claim = await this.livekit.claimScreenShare(room.code, userId, permissionsOf(room));
    if (!claim.ok) {
      throw new ConflictException(
        claim.sharerName ? `${claim.sharerName} đang chia sẻ màn hình` : 'Bạn chưa kết nối vào cuộc họp',
      );
    }
    return { active: true };
  }

  /** Chủ phòng / đồng chủ phòng cho phát biểu hoặc thu lại quyền nói */
  async allowSpeak(code: string, actorId: string, targetId: string, allowed: boolean): Promise<{ canSpeak: boolean }> {
    const room = await this.findByCode(code);
    await this.assertPrivileged(room.id, actorId);
    const target = await this.activeMember(room.id, targetId);

    const updated = await this.prisma.roomMember.update({ where: { id: target.id }, data: { canSpeak: allowed } });
    await this.livekit.setParticipantAccess(
      room.code,
      targetId,
      { role: updated.role, canSpeak: updated.canSpeak },
      permissionsOf(room),
    );
    return { canSpeak: updated.canSpeak };
  }

  /** Chỉ chủ phòng được đặt / bỏ đồng chủ phòng */
  async setRole(code: string, actorId: string, targetId: string, role: 'CO_HOST' | 'MEMBER'): Promise<{ role: MemberRole }> {
    const room = await this.findByCode(code);
    if (room.hostId !== actorId) throw new ForbiddenException('Chỉ chủ phòng mới đặt được đồng chủ phòng');
    if (room.hostId === targetId) throw new BadRequestException('Không đổi được vai trò của chủ phòng');
    const target = await this.activeMember(room.id, targetId);

    const updated = await this.prisma.roomMember.update({ where: { id: target.id }, data: { role } });
    await this.livekit.setParticipantAccess(
      room.code,
      targetId,
      { role: updated.role, canSpeak: updated.canSpeak },
      permissionsOf(room),
    );
    return { role: updated.role };
  }

  /** Mời ra khỏi phòng. Người bị mời ra không vào lại được */
  async removeMember(code: string, actorId: string, targetId: string): Promise<{ removed: true }> {
    const room = await this.findByCode(code);
    const actorRole = await this.assertPrivileged(room.id, actorId);
    if (targetId === actorId) throw new BadRequestException('Không thể tự mời mình ra');
    if (room.hostId === targetId) throw new ForbiddenException('Không thể mời chủ phòng ra');

    const target = await this.activeMember(room.id, targetId);
    if (actorRole === 'CO_HOST' && target.role === 'CO_HOST') {
      throw new ForbiddenException('Đồng chủ phòng không mời được đồng chủ phòng khác');
    }

    await this.prisma.roomMember.update({
      where: { id: target.id },
      data: { removedAt: new Date(), leftAt: new Date(), canSpeak: false },
    });
    await this.livekit.removeParticipant(room.code, targetId);
    return { removed: true };
  }

  /**
   * Chỉ chủ phòng được kết thúc cuộc họp. Mọi người bị ngắt kết nối, rồi XOÁ HẾT dữ liệu của cuộc họp:
   * phòng, thành viên, tin nhắn chat, cấu hình phiên dịch (database tự xoá theo phòng – onDelete: Cascade).
   * Mã phòng không dùng lại được nữa.
   */
  async endMeeting(code: string, userId: string): Promise<{ ended: true }> {
    const room = await this.findByCode(code);
    if (room.hostId !== userId) throw new ForbiddenException('Chỉ chủ phòng mới kết thúc được cuộc họp');
    return this.terminate(room);
  }

  /** Kết thúc và xoá cuộc họp, không kiểm tra quyền (dùng cho chủ phòng và trang quản trị) */
  async terminate(room: Room): Promise<{ ended: true }> {
    // Đánh dấu kết thúc trước để không ai vào lại hay gửi tin trong lúc đang ngắt kết nối
    await this.prisma.room.update({ where: { id: room.id }, data: { status: 'ENDED', endedAt: new Date() } });
    this.lobby.endRoom(room.code);
    // Trừ nốt thời gian phiên dịch trước khi xoá dữ liệu phòng
    await this.endTranslationSessions(room.id);
    await this.livekit.removeInterpreter(room.code);
    await this.livekit.deleteRoom(room.code);
    await this.prisma.room.delete({ where: { id: room.id } });
    return { ended: true };
  }

  async findByCode(code: string) {
    const room = await this.prisma.room.findUnique({ where: { code }, include: { host: true } });
    if (!room) throw new NotFoundException('Không tìm thấy cuộc họp với mã này');
    return room;
  }

  /** Trả về vai trò, báo lỗi nếu người dùng chưa vào phòng hoặc đã bị mời ra */
  async roleOf(roomId: string, userId: string): Promise<MemberRole> {
    const member = await this.prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId } } });
    if (!member) throw new ForbiddenException('Bạn chưa tham gia cuộc họp này');
    if (member.removedAt) throw new ForbiddenException('Bạn đã bị mời ra khỏi cuộc họp này');
    return member.role;
  }

  /** Người được thao tác (cho phát biểu, đổi vai trò, mời ra) phải đang là thành viên */
  private async activeMember(roomId: string, userId: string): Promise<RoomMember> {
    const member = await this.prisma.roomMember.findUnique({ where: { roomId_userId: { roomId, userId } } });
    if (!member || member.removedAt) throw new ForbiddenException('Người này không có trong cuộc họp');
    return member;
  }

  private async assertPrivileged(roomId: string, userId: string): Promise<MemberRole> {
    const role = await this.roleOf(roomId, userId);
    if (!isPrivileged(role)) {
      throw new ForbiddenException('Chỉ chủ phòng hoặc đồng chủ phòng mới làm được việc này');
    }
    return role;
  }
}
