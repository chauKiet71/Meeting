import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { LoginInput, RegisterInput, UserDto } from '@gg-meet/shared';
import bcrypt from 'bcryptjs';
import type { User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const BCRYPT_ROUNDS = 10;

export const toUserDto = (u: User): UserDto => ({
  id: u.id,
  email: u.email,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
});

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register(input: RegisterInput): Promise<{ user: UserDto; token: string }> {
    const exists = await this.prisma.user.findUnique({ where: { email: input.email } });
    if (exists) throw new ConflictException('Email này đã được đăng ký');

    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        displayName: input.displayName,
        passwordHash: await bcrypt.hash(input.password, BCRYPT_ROUNDS),
      },
    });
    return { user: toUserDto(user), token: await this.sign(user.id) };
  }

  async login(input: LoginInput): Promise<{ user: UserDto; token: string }> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const ok = user && (await bcrypt.compare(input.password, user.passwordHash));
    if (!user || !ok) throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    return { user: toUserDto(user), token: await this.sign(user.id) };
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Tài khoản không còn tồn tại');
    return toUserDto(user);
  }

  private sign(userId: string): Promise<string> {
    return this.jwt.signAsync({ sub: userId });
  }
}
