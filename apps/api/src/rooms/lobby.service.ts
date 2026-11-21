import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { LobbyRequestDto, LobbyStatus } from '@gg-meet/shared';
import { LivekitService } from '../livekit/livekit.service';

/** Người chờ không hỏi trạng thái quá lâu (đã đóng tab) thì tự rời phòng chờ */
const WAITING_EXPIRE_MS = 45_000;
/** Bị từ chối thì phải đợi một lúc mới xin vào lại được (chống làm phiền chủ phòng) */
const DENY_COOLDOWN_MS = 30_000;
/** Giữ kết quả duyệt / từ chối / kết thúc để người chờ kịp đọc */
const DECIDED_KEEP_MS = 5 * 60_000;
const SWEEP_EVERY_MS = 10_000;
/** Mỗi phòng tối đa bấy nhiêu người chờ cùng lúc */
const MAX_WAITING_PER_ROOM = 500;

type EntryStatus = Exclude<LobbyStatus, 'none'>;

interface Entry {
  userId: string;
  displayName: string;
  requestedAt: number;
  status: EntryStatus;
  decidedAt: number;
  lastSeen: number;
  /** Số request long-poll đang mở: còn mở nghĩa là người này vẫn đang chờ */
  activePolls: number;
}

export type KnockResult = { status: 'waiting'; isNew: boolean } | { status: 'denied' } | { status: 'full' };

/**
 * Phòng chờ: người chưa từng vào phòng phải chờ chủ phòng / đồng chủ phòng duyệt.
 *
 * Trạng thái chờ là trạng thái "đang có mặt" nên lưu trong bộ nhớ (giống lượt chia sẻ màn hình).
 * Duyệt xong thì người đó thành RoomMember trong DB, nên lần sau vào thẳng.
 * Chạy nhiều bản api thì cần chuyển sang Redis (cả danh sách chờ lẫn cơ chế đánh thức long-poll).
 */
@Injectable()
export class LobbyService implements OnModuleDestroy {
  private readonly logger = new Logger(LobbyService.name);
  private readonly rooms = new Map<string, Map<string, Entry>>();
  /** Hàm đánh thức các request long-poll đang chờ, theo `${room}:${user}` */
  private readonly wakers = new Map<string, Set<() => void>>();
  private readonly sweeper: ReturnType<typeof setInterval>;

  constructor(private readonly livekit: LivekitService) {
    this.sweeper = setInterval(() => this.sweep(), SWEEP_EVERY_MS);
    this.sweeper.unref?.();
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
  }

  /** Xin vào phòng. Gọi nhiều lần vẫn chỉ có một yêu cầu */
  knock(roomCode: string, user: { id: string; displayName: string }): KnockResult {
    const now = Date.now();
    let room = this.rooms.get(roomCode);
    if (!room) {
      room = new Map();
      this.rooms.set(roomCode, room);
    }
    const entry = room.get(user.id);

    if (entry?.status === 'waiting') {
      entry.lastSeen = now;
      return { status: 'waiting', isNew: false };
    }
    if (entry?.status === 'denied' && now - entry.decidedAt < DENY_COOLDOWN_MS) return { status: 'denied' };
    if (this.waitingIn(room).length >= MAX_WAITING_PER_ROOM) return { status: 'full' };

    room.set(user.id, {
      userId: user.id,
      displayName: user.displayName,
      requestedAt: now,
      status: 'waiting',
      decidedAt: 0,
      lastSeen: now,
      activePolls: 0,
    });
    this.wake(roomCode, user.id);
    return { status: 'waiting', isNew: true };
  }

  status(roomCode: string, userId: string): LobbyStatus {
    const entry = this.rooms.get(roomCode)?.get(userId);
    if (!entry) return 'none';
    entry.lastSeen = Date.now();
    return entry.status;
  }

  /**
   * Long-poll: trả về ngay nếu đã có kết quả, nếu không thì giữ request tới khi có thay đổi,
   * hết `timeoutMs`, hoặc client ngắt kết nối (`closed`).
   */
  async waitForChange(roomCode: string, userId: string, timeoutMs: number, closed: Promise<void>): Promise<LobbyStatus> {
    const entry = this.rooms.get(roomCode)?.get(userId);
    if (!entry || entry.status !== 'waiting') return this.status(roomCode, userId);

    entry.activePolls++;
    entry.lastSeen = Date.now();
    const key = this.key(roomCode, userId);
    let wake!: () => void;
    const woken = new Promise<void>((resolve) => (wake = resolve));
    const set = this.wakers.get(key) ?? new Set();
    set.add(wake);
    this.wakers.set(key, set);

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([woken, closed, new Promise<void>((r) => (timer = setTimeout(r, timeoutMs)))]);
    } finally {
      clearTimeout(timer);
      set.delete(wake);
      if (set.size === 0) this.wakers.delete(key);
      entry.activePolls--;
    }
    return this.status(roomCode, userId);
  }

  /** Danh sách đang chờ, ai xin trước đứng trước */
  list(roomCode: string): LobbyRequestDto[] {
    const room = this.rooms.get(roomCode);
    if (!room) return [];
    return this.waitingIn(room)
      .sort((a, b) => a.requestedAt - b.requestedAt)
      .map((e) => ({ userId: e.userId, displayName: e.displayName, requestedAt: new Date(e.requestedAt).toISOString() }));
  }

  isWaiting(roomCode: string, userId: string): boolean {
    return this.rooms.get(roomCode)?.get(userId)?.status === 'waiting';
  }

  /** Ghi kết quả duyệt / từ chối. Trả false nếu người này không còn chờ */
  decide(roomCode: string, userId: string, status: 'admitted' | 'denied'): boolean {
    const entry = this.rooms.get(roomCode)?.get(userId);
    if (!entry || entry.status !== 'waiting') return false;
    entry.status = status;
    entry.decidedAt = Date.now();
    this.wake(roomCode, userId);
    return true;
  }

  /** Người chờ tự huỷ, hoặc đã vào phòng xong. Trả true nếu người này đang chờ */
  remove(roomCode: string, userId: string): boolean {
    const room = this.rooms.get(roomCode);
    const wasWaiting = room?.get(userId)?.status === 'waiting';
    room?.delete(userId);
    if (room && room.size === 0) this.rooms.delete(roomCode);
    this.wake(roomCode, userId);
    return wasWaiting;
  }

  /** Cuộc họp kết thúc: báo cho mọi người đang chờ */
  endRoom(roomCode: string): void {
    const room = this.rooms.get(roomCode);
    if (!room) return;
    const now = Date.now();
    for (const entry of room.values()) {
      if (entry.status !== 'waiting') continue;
      entry.status = 'ended';
      entry.decidedAt = now;
      this.wake(roomCode, entry.userId);
    }
  }

  private sweep() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      let lobbyChanged = false;
      for (const [userId, e] of room) {
        const goneWhileWaiting = e.status === 'waiting' && e.activePolls === 0 && now - e.lastSeen > WAITING_EXPIRE_MS;
        const staleDecision = e.status !== 'waiting' && now - e.decidedAt > DECIDED_KEEP_MS;
        if (goneWhileWaiting || staleDecision) {
          room.delete(userId);
          lobbyChanged ||= goneWhileWaiting;
        }
      }
      if (room.size === 0) this.rooms.delete(code);
      if (lobbyChanged) {
        this.livekit.notifyLobby(code).catch((err: unknown) => this.logger.warn(String(err)));
      }
    }
  }

  private waitingIn(room: Map<string, Entry>): Entry[] {
    return [...room.values()].filter((e) => e.status === 'waiting');
  }

  private key(roomCode: string, userId: string) {
    return `${roomCode}:${userId}`;
  }

  private wake(roomCode: string, userId: string) {
    this.wakers.get(this.key(roomCode, userId))?.forEach((fn) => fn());
  }
}
