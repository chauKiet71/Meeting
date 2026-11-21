import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { sendMessageSchema, type SendMessageInput } from '@gg-meet/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RoomCode } from '../rooms/rooms.controller';
import { ChatService } from './chat.service';

@Controller('rooms/:code/messages')
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  list(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.chat.list(code, user.id);
  }

  @Post()
  // Chống spam: tối đa 20 tin / 10 giây / người
  @Throttle({ default: { limit: 20, ttl: 10_000 } })
  send(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(sendMessageSchema)) body: SendMessageInput,
  ) {
    return this.chat.send(code, user.id, body.content, body.clientId);
  }
}
