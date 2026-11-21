import { ForbiddenException, Injectable, Logger, NotFoundException, type OnApplicationShutdown } from '@nestjs/common';
import { detectPairLanguage, isPrivileged, type ChatMessageDto, type LanguageCode } from '@gg-meet/shared';
import { randomUUID } from 'node:crypto';
import type { ChatMessage, User } from '../generated/prisma/client';
import { LivekitService } from '../livekit/livekit.service';
import { PrismaService } from '../prisma/prisma.service';
import { ChatTranslationService } from './chat-translation.service';

const HISTORY_LIMIT = 100;
/** Tin nhắn hiện ngay cho cả phòng, sau chừng này mới ghi xuống database */
const SAVE_DELAY_MS = 3000;

type Row = Pick<ChatMessage, 'id' | 'roomId' | 'userId' | 'content' | 'createdAt'> &
  Partial<Pick<ChatMessage, 'sourceLang' | 'targetLang' | 'translatedText'>>;

/** Tin đã phát cho cả phòng nhưng chưa ghi xuống database */
interface PendingMessage {
  row: Row;
  dto: ChatMessageDto;
  dueAt: number;
}

const toDto = (roomCode: string, m: Row & { user: Pick<User, 'displayName'> }): ChatMessageDto => ({
  id: m.id,
  roomCode,
  userId: m.userId,
  displayName: m.user.displayName,
  content: m.content,
  createdAt: m.createdAt.toISOString(),
  translation:
    m.translatedText && m.sourceLang && m.targetLang
      ? { sourceLang: m.sourceLang as LanguageCode, targetLang: m.targetLang as LanguageCode, text: m.translatedText }
      : null,
});

@Injectable()
export class ChatService implements OnApplicationShutdown {
  private readonly logger = new Logger(ChatService.name);
  /** id tin → tin chờ ghi. Một tiến trình api giữ một hàng đợi riêng */
  private readonly pending = new Map<string, PendingMessage>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
    private readonly translator: ChatTranslationService,
  ) {}

  async list(code: string, userId: string): Promise<ChatMessageDto[]> {
    const { room } = await this.access(code, userId);
    const saved = await this.prisma.chatMessage.findMany({
      where: { roomId: room.id },
      include: { user: true },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_LIMIT,
    });
    // Gộp thêm các tin vừa gửi, chưa kịp ghi xuống database
    const messages = new Map(saved.map((m) => [m.id, toDto(code, m)]));
    for (const p of this.pending.values()) {
      if (p.row.roomId === room.id) messages.set(p.dto.id, { ...p.dto, clientId: undefined });
    }
    return [...messages.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(-HISTORY_LIMIT);
  }

  /**
   * Kiểm tra quyền chat rồi phát tin cho cả phòng NGAY. Ghi xuống database sau SAVE_DELAY_MS
   * (gộp nhiều tin một lần ghi), để gửi tin không phải chờ database.
   */
  async send(code: string, userId: string, content: string, clientId?: string): Promise<ChatMessageDto> {
    const { room, role, displayName } = await this.access(code, userId);
    if (room.status === 'ENDED') throw new ForbiddenException('Cuộc họp đã kết thúc');
    if (!room.allowChat && !isPrivileged(role)) throw new ForbiddenException('Chủ phòng đã tắt chat');

    const row: Row = { id: randomUUID(), roomId: room.id, userId, content, createdAt: new Date() };
    const dto: ChatMessageDto = { ...toDto(code, { ...row, user: { displayName } }), clientId };

    // Phòng bật dịch chat: phát tin gốc ngay, dịch ở nền rồi phát bản dịch sau
    const languageA = room.chatLanguageA as LanguageCode;
    const languageB = room.chatLanguageB as LanguageCode;
    const sourceLang = room.chatTranslation && this.translator.available ? detectPairLanguage(content, languageA, languageB) : null;
    if (sourceLang) dto.translating = true;

    this.pending.set(row.id, { row, dto, dueAt: Date.now() + SAVE_DELAY_MS });
    this.scheduleFlush();
    await this.livekit.broadcastChat(room.code, dto);
    if (sourceLang) {
      void this.translateInBackground(room.code, row.id, content, sourceLang, sourceLang === languageA ? languageB : languageA);
    }
    return dto;
  }

  /** Ghi nốt các tin chưa ghi khi api tắt (deploy, khởi động lại) */
  async onApplicationShutdown(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    await this.flush(Infinity);
  }

  /** Phòng + vai trò + tên người gửi trong MỘT truy vấn (thay vì 3), để tin hiện nhanh */
  private async access(code: string, userId: string) {
    const member = await this.prisma.roomMember.findFirst({
      where: { userId, room: { code } },
      include: { room: true, user: { select: { displayName: true } } },
    });
    if (!member) {
      const exists = await this.prisma.room.count({ where: { code } });
      if (!exists) throw new NotFoundException('Không tìm thấy cuộc họp với mã này');
      throw new ForbiddenException('Bạn chưa tham gia cuộc họp này');
    }
    if (member.removedAt) throw new ForbiddenException('Bạn đã bị mời ra khỏi cuộc họp này');
    return { room: member.room, role: member.role, displayName: member.user.displayName };
  }

  private scheduleFlush(): void {
    if (this.timer) return;
    const next = Math.min(...[...this.pending.values()].map((p) => p.dueAt));
    this.timer = setTimeout(
      () => {
        this.timer = null;
        void this.flush(Date.now()).finally(() => {
          if (this.pending.size) this.scheduleFlush();
        });
      },
      Math.max(0, next - Date.now()),
    );
  }

  /** Ghi các tin đã đến hạn, mỗi phòng một lệnh */
  private async flush(until: number): Promise<void> {
    const due = [...this.pending.values()].filter((p) => p.dueAt <= until);
    if (!due.length) return;
    due.forEach((p) => this.pending.delete(p.row.id));

    const byRoom = new Map<string, Row[]>();
    for (const p of due) byRoom.set(p.row.roomId, [...(byRoom.get(p.row.roomId) ?? []), p.row]);
    await Promise.all(
      [...byRoom.values()].map((rows) =>
        this.prisma.chatMessage.createMany({ data: rows, skipDuplicates: true }).catch((e: unknown) => {
          // Phòng đã bị xoá (chủ phòng kết thúc cuộc họp) thì bỏ luôn các tin này
          this.logger.warn(`Không ghi được ${rows.length} tin nhắn: ${String(e).slice(0, 200)}`);
        }),
      ),
    );
  }

  private async translateInBackground(
    roomCode: string,
    messageId: string,
    content: string,
    sourceLang: LanguageCode,
    targetLang: LanguageCode,
  ): Promise<void> {
    const text = await this.translator.translate(content, sourceLang, targetLang);
    if (text) {
      const waiting = this.pending.get(messageId);
      if (waiting) {
        // Chưa ghi xuống database: ghi kèm bản dịch khi tới hạn
        Object.assign(waiting.row, { sourceLang, targetLang, translatedText: text });
        waiting.dto.translation = { sourceLang, targetLang, text };
        waiting.dto.translating = false;
      } else {
        await this.prisma.chatMessage
          .update({ where: { id: messageId }, data: { sourceLang, targetLang, translatedText: text } })
          .catch(() => undefined); // tin có thể đã bị xoá cùng phòng
      }
    }
    await this.livekit.broadcastChatTranslation(roomCode, {
      messageId,
      translation: text ? { sourceLang, targetLang, text } : null,
    });
  }
}
