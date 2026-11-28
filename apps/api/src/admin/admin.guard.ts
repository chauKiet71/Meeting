import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { AuthedRequest } from '../common/current-user';

/** Chỉ quản trị viên. Dùng sau JwtAuthGuard (guard đó đã đọc role mới nhất từ database) */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    if (req.user?.role !== 'ADMIN') throw new ForbiddenException('Chỉ quản trị viên mới vào được trang này');
    return true;
  }
}
