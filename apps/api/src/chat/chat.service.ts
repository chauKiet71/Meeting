import { ForbiddenException, Injectable } from '@nestjs/common';
import { isPrivileged, type ChatMessageDto } from '@gg-meet/shared';
import type { ChatMessage, User } from '../generated/prisma/client';
import { LivekitService } from '../livekit/livekit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RoomsService } from '../rooms/rooms.service';

const HISTORY_LIMIT = 100;

const toDto = (roomCode: string, m: ChatMessage & { user: User }): ChatMessageDto => ({
  id: m.id,
  roomCode,
  userId: m.userId,
  displayName: m.user.displayName,
  content: m.content,
  createdAt: m.createdAt.toISOString(),
});

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rooms: RoomsService,
    private readonly livekit: LivekitService,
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
    await this.livekit.broadcastChat(room.code, dto);
    return dto;
  }
}
