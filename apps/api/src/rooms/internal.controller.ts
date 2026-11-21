import { Body, CanActivate, Controller, ExecutionContext, Injectable, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { createTranscriptSchema, INTERNAL_KEY_HEADER, type CreateTranscriptInput } from '@gg-meet/shared';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../config';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RoomsService } from './rooms.service';

/** Chỉ cho agent phiên dịch (biết INTERNAL_API_KEY) gọi */
@Injectable()
export class InternalKeyGuard implements CanActivate {
  constructor(private readonly config: AppConfig) {}

  canActivate(ctx: ExecutionContext): boolean {
    const expected = this.config.internalApiKey;
    const given = ctx.switchToHttp().getRequest<Request>().header(INTERNAL_KEY_HEADER) ?? '';
    const ok =
      !!expected &&
      given.length === expected.length &&
      timingSafeEqual(Buffer.from(given), Buffer.from(expected));
    if (!ok) throw new UnauthorizedException('Khóa nội bộ không hợp lệ');
    return true;
  }
}

@Controller('internal')
@UseGuards(InternalKeyGuard)
@SkipThrottle()
export class InternalController {
  constructor(private readonly rooms: RoomsService) {}

  @Post('transcripts')
  saveTranscript(@Body(new ZodValidationPipe(createTranscriptSchema)) body: CreateTranscriptInput) {
    return this.rooms.saveTranscript(body);
  }
}
