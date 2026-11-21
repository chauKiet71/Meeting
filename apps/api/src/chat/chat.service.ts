import { ForbiddenException, Injectable } from '@nestjs/common';
import { detectPairLanguage, isPrivileged, type ChatMessageDto, type LanguageCode } from '@gg-meet/shared';
import type { ChatMessage, User } from '../generated/prisma/client';
import { LivekitService } from '../livekit/livekit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RoomsService } from '../rooms/rooms.service';
import { ChatTranslationService } from './chat-translation.service';

const HISTORY_LIMIT = 100;

const toDto = (roomCode: string, m: ChatMessage & { user: User }): ChatMessageDto => ({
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
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rooms: RoomsService,
    private readonly livekit: LivekitService,
    private readonly translator: ChatTranslationService,
  ) {}

  async list(code: string, userId: string): Promise<ChatMessageDto[]> {
    const room = await this.rooms.findByCode(code);
    await this.rooms.roleOf(room.id, userId);

    const messages = await this.prisma.chatMessage.findMany({
      where: { roomId: room.id },
      include: { user: true },
      orderBy: { createdAt: 'desc' },
      take: HISTORY_LIMIT,
    });
    return messages.reverse().map((m) => toDto(code, m));
  }

  /** Server kiểm tra quyền chat, lưu tin nhắn rồi phát cho cả phòng */
  async send(code: string, userId: string, content: string): Promise<ChatMessageDto> {
    const room = await this.rooms.findByCode(code);
    const role = await this.rooms.roleOf(room.id, userId);
    if (!room.allowChat && !isPrivileged(role)) throw new ForbiddenException('Chủ phòng đã tắt chat');

    const message = await this.prisma.chatMessage.create({
      data: { roomId: room.id, userId, content },
      include: { user: true },
    });
    const dto = toDto(code, message);

    // Phòng bật dịch chat: phát tin gốc ngay, dịch ở nền rồi phát bản dịch sau
    const languageA = room.chatLanguageA as LanguageCode;
    const languageB = room.chatLanguageB as LanguageCode;
    const sourceLang = room.chatTranslation && this.translator.available ? detectPairLanguage(content, languageA, languageB) : null;
    if (sourceLang) {
      dto.translating = true;
      void this.translateInBackground(room.code, message.id, content, sourceLang, sourceLang === languageA ? languageB : languageA);
    }

    await this.livekit.broadcastChat(room.code, dto);
    return dto;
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
      await this.prisma.chatMessage
        .update({ where: { id: messageId }, data: { sourceLang, targetLang, translatedText: text } })
        .catch(() => undefined); // tin có thể đã bị xoá cùng phòng
    }
    await this.livekit.broadcastChatTranslation(roomCode, {
      messageId,
      translation: text ? { sourceLang, targetLang, text } : null,
    });
  }
}
