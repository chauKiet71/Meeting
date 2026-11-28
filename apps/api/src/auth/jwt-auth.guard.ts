import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AUTH_COOKIE } from '@gg-meet/shared';
import type { AuthedRequest } from '../common/current-user';
import { PrismaService } from '../prisma/prisma.service';

export const ACCOUNT_DISABLED = 'Tài khoản đã bị khoá. Liên hệ quản trị viên để biết thêm';

/**
 * Đọc phiên đăng nhập từ cookie httpOnly và gắn user vào request.
 * Kiểm tra cả trong database: tài khoản bị xoá hoặc bị khoá thì phiên cũ hết hiệu lực ngay.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = (req.cookies as Record<string, string> | undefined)?.[AUTH_COOKIE];
    if (!token) throw new UnauthorizedException('Bạn cần đăng nhập');

    let userId: string;
    try {
      userId = (await this.jwt.verifyAsync<{ sub: string }>(token)).sub;
    } catch {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hạn, hãy đăng nhập lại');
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true, disabledAt: true } });
    if (!user) throw new UnauthorizedException('Tài khoản không còn tồn tại');
    if (user.disabledAt) throw new UnauthorizedException(ACCOUNT_DISABLED);
    req.user = { id: userId, role: user.role };
    return true;
  }
}
