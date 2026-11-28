import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { UserRole } from '@gg-meet/shared';
import type { Request } from 'express';

export interface AuthUser {
  id: string;
  role: UserRole;
}

export type AuthedRequest = Request & { user?: AuthUser };

/** Lấy người dùng đã đăng nhập (do JwtAuthGuard gắn vào request) */
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.user) throw new Error('CurrentUser cần dùng cùng JwtAuthGuard');
  return req.user;
});
