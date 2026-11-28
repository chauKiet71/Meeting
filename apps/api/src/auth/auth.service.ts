import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type {
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
  UserDto,
  VerifyResetCodeInput,
} from '@gg-meet/shared';
import bcrypt from 'bcryptjs';
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../config';
import type { User } from '../generated/prisma/client';
import { TelegramService } from '../notify/telegram.service';
import { PrismaService } from '../prisma/prisma.service';
import type { GoogleProfile } from './google-oauth.service';
import { ACCOUNT_DISABLED } from './jwt-auth.guard';
import { MailService } from './mail.service';

const BCRYPT_ROUNDS = 10;

/** Mã quên mật khẩu có hiệu lực 10 phút, sai 5 lần là phải gửi mã mới */
const RESET_CODE_TTL_MIN = 10;
const RESET_MAX_ATTEMPTS = 5;
/** Sau khi nhập đúng mã, có 15 phút để đặt mật khẩu mới */
const RESET_TOKEN_TTL_MIN = 15;
/** Không gửi mã mới cho cùng một tài khoản quá 1 lần / 60 giây */
const RESET_RESEND_COOLDOWN_MS = 60_000;

const INVALID_CODE = 'Mã không đúng hoặc đã hết hạn';
const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000);
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Tên hiển thị 2–60 ký tự như lúc đăng ký; Google không có tên thì lấy phần trước @ của email */
function googleDisplayName({ name, email }: GoogleProfile): string {
  const n = (name?.trim() || email.split('@')[0] || 'Người dùng Google').slice(0, 60);
  return n.length >= 2 ? n : `${n} Go Meet`;
}

export const toUserDto = (u: User): UserDto => ({
  id: u.id,
  email: u.email,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  role: u.role,
});

/** Tài khoản bị quản trị viên khoá thì không tạo phiên đăng nhập mới */
function assertActive(u: User): void {
  if (u.disabledAt) throw new UnauthorizedException(ACCOUNT_DISABLED);
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
    private readonly config: AppConfig,
    private readonly telegram: TelegramService,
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
    this.telegram.notifySignup(user, 'email');
    return { user: toUserDto(user), token: await this.sign(user.id) };
  }

  async login(input: LoginInput): Promise<{ user: UserDto; token: string }> {
    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    // Tài khoản chỉ dùng Google chưa có mật khẩu: báo chung một lỗi, không lộ cách tài khoản đăng ký
    const ok = user?.passwordHash && (await bcrypt.compare(input.password, user.passwordHash));
    if (!user || !ok) throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    assertActive(user);
    return { user: toUserDto(user), token: await this.sign(user.id) };
  }

  /**
   * Đăng nhập bằng Google: tìm theo googleId, chưa có thì liên kết với tài khoản cùng email
   * (chỉ khi Google xác nhận email đã xác minh), không có nữa thì tạo tài khoản mới
   */
  async loginWithGoogle(profile: GoogleProfile): Promise<{ user: UserDto; token: string }> {
    if (!profile.emailVerified) throw new UnauthorizedException('Email Google chưa được xác minh');

    let user = await this.prisma.user.findUnique({ where: { googleId: profile.sub } });
    if (!user) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: profile.email } });
      if (byEmail) {
        // Chỉ liên kết Google với tài khoản đã có: không tính là đăng ký mới
        user = await this.prisma.user.update({
          where: { id: byEmail.id },
          data: { googleId: profile.sub, avatarUrl: byEmail.avatarUrl ?? profile.picture ?? null },
        });
      } else {
        user = await this.prisma.user.create({
          data: {
            email: profile.email,
            googleId: profile.sub,
            displayName: googleDisplayName(profile),
            avatarUrl: profile.picture ?? null,
          },
        });
        this.telegram.notifySignup(user, 'google');
      }
    }
    assertActive(user);
    return { user: toUserDto(user), token: await this.sign(user.id) };
  }

  async me(userId: string): Promise<UserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Tài khoản không còn tồn tại');
    assertActive(user);
    return toUserDto(user);
  }

  /**
   * Bước 1: gửi mã 6 số tới email. Email không tồn tại vẫn trả về bình thường
   * để không lộ email nào đã đăng ký.
   */
  async forgotPassword({ email }: ForgotPasswordInput): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.disabledAt) return;

    const last = await this.prisma.passwordReset.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
    });
    if (last && !last.usedAt && Date.now() - last.createdAt.getTime() < RESET_RESEND_COOLDOWN_MS) return;

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    // Mỗi lần gửi mã mới thì mã cũ hết hiệu lực
    await this.prisma.passwordReset.deleteMany({ where: { userId: user.id, usedAt: null } });
    const reset = await this.prisma.passwordReset.create({
      data: { userId: user.id, codeHash: this.hashCode(code), expiresAt: minutesFromNow(RESET_CODE_TTL_MIN) },
    });

    try {
      await this.mail.sendPasswordResetCode(user.email, code, RESET_CODE_TTL_MIN);
    } catch (err) {
      this.logger.error(`Gửi mã đặt lại mật khẩu thất bại: ${String(err)}`);
      await this.prisma.passwordReset.delete({ where: { id: reset.id } }).catch(() => undefined);
      throw new ServiceUnavailableException('Không gửi được email, thử lại sau');
    }
  }

  /** Bước 2: kiểm tra mã. Đúng thì trả về resetToken dùng một lần để đặt mật khẩu mới */
  async verifyResetCode({ email, code }: VerifyResetCodeInput): Promise<{ resetToken: string }> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user) throw new BadRequestException(INVALID_CODE);

    const reset = await this.prisma.passwordReset.findFirst({
      where: { userId: user.id, usedAt: null, verifiedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!reset || reset.expiresAt < new Date()) throw new BadRequestException(INVALID_CODE);

    // Tăng số lần thử trước khi so mã (atomic), tránh đoán mã song song
    const counted = await this.prisma.passwordReset.updateMany({
      where: { id: reset.id, attempts: { lt: RESET_MAX_ATTEMPTS } },
      data: { attempts: { increment: 1 } },
    });
    if (counted.count === 0) {
      throw new BadRequestException('Bạn đã nhập sai quá nhiều lần, hãy gửi lại mã mới');
    }

    const expected = Buffer.from(reset.codeHash, 'hex');
    const actual = Buffer.from(this.hashCode(code), 'hex');
    if (!timingSafeEqual(expected, actual)) {
      const left = RESET_MAX_ATTEMPTS - reset.attempts - 1;
      throw new BadRequestException(
        left > 0 ? `Mã không đúng, bạn còn ${left} lần thử` : 'Bạn đã nhập sai quá nhiều lần, hãy gửi lại mã mới',
      );
    }

    const resetToken = randomBytes(32).toString('base64url');
    await this.prisma.passwordReset.update({
      where: { id: reset.id },
      data: { tokenHash: sha256(resetToken), verifiedAt: new Date(), expiresAt: minutesFromNow(RESET_TOKEN_TTL_MIN) },
    });
    return { resetToken };
  }

  /** Bước 3: đặt mật khẩu mới rồi đăng nhập luôn */
  async resetPassword({ resetToken, password }: ResetPasswordInput): Promise<{ user: UserDto; token: string }> {
    const reset = await this.prisma.passwordReset.findUnique({ where: { tokenHash: sha256(resetToken) } });
    if (!reset || !reset.verifiedAt || reset.usedAt || reset.expiresAt < new Date()) {
      throw new BadRequestException('Phiên đặt lại mật khẩu đã hết hạn, hãy làm lại từ đầu');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await this.prisma.$transaction(async (tx) => {
      // Đánh dấu đã dùng (atomic): token chỉ dùng được một lần
      const claimed = await tx.passwordReset.updateMany({
        where: { id: reset.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count === 0) throw new BadRequestException('Phiên đặt lại mật khẩu đã được sử dụng');
      await tx.passwordReset.deleteMany({ where: { userId: reset.userId, id: { not: reset.id } } });
      return tx.user.update({ where: { id: reset.userId }, data: { passwordHash } });
    });
    // Đặt lại mật khẩu vẫn không mở khoá được tài khoản bị khoá
    assertActive(user);
    return { user: toUserDto(user), token: await this.sign(user.id) };
  }

  /** HMAC thay vì sha256 thuần: lộ database cũng không dò ngược được mã 6 số */
  private hashCode(code: string): string {
    return createHmac('sha256', this.config.jwtSecret).update(code).digest('hex');
  }

  private sign(userId: string): Promise<string> {
    return this.jwt.signAsync({ sub: userId });
  }
}
