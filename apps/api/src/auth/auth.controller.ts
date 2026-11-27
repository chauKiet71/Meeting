import { Body, Controller, Get, HttpCode, Logger, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AUTH_COOKIE,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyResetCodeSchema,
  type ForgotPasswordInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyResetCodeInput,
} from '@gg-meet/shared';
import type { Request, Response } from 'express';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { AppConfig } from '../config';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AuthService } from './auth.service';
import { GoogleOAuthService } from './google-oauth.service';
import { JwtAuthGuard } from './jwt-auth.guard';

const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
/** Cookie tạm giữ state + trang cần quay về trong lúc người dùng ở trang Google */
const GOOGLE_STATE_COOKIE = 'gm_google_oauth';
const GOOGLE_STATE_PATH = '/api/auth/google';
const TEN_MINUTES = 10 * 60 * 1000;

/** Chỉ cho quay về đường dẫn nội bộ, chặn chuyển hướng ra domain lạ */
const safeNext = (next: unknown): string =>
  typeof next === 'string' && /^\/(?![/\\])/.test(next) ? next : '/';

const sameState = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly google: GoogleOAuthService,
    private readonly config: AppConfig,
  ) {}

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, token } = await this.auth.register(body);
    this.setSession(res, token);
    return user;
  }

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput, @Res({ passthrough: true }) res: Response) {
    const { user, token } = await this.auth.login(body);
    this.setSession(res, token);
    return user;
  }

  /** Quên mật khẩu – bước 1: gửi mã tới email (luôn trả 204, kể cả email chưa đăng ký) */
  @Post('forgot-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async forgotPassword(@Body(new ZodValidationPipe(forgotPasswordSchema)) body: ForgotPasswordInput) {
    await this.auth.forgotPassword(body);
  }

  /** Quên mật khẩu – bước 2: kiểm tra mã, đúng thì trả resetToken */
  @Post('verify-reset-code')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verifyResetCode(@Body(new ZodValidationPipe(verifyResetCodeSchema)) body: VerifyResetCodeInput) {
    return this.auth.verifyResetCode(body);
  }

  /** Quên mật khẩu – bước 3: đặt mật khẩu mới và đăng nhập luôn */
  @Post('reset-password')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async resetPassword(
    @Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, token } = await this.auth.resetPassword(body);
    this.setSession(res, token);
    return user;
  }

  /** Đăng nhập Google – bước 1: chuyển sang trang chọn tài khoản của Google */
  @Get('google')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  googleStart(@Query('next') next: string | undefined, @Res() res: Response) {
    const back = safeNext(next);
    if (!this.google.enabled) return res.redirect(loginErrorUrl('google_disabled', back));
    const state = randomBytes(24).toString('base64url');
    res.cookie(GOOGLE_STATE_COOKIE, JSON.stringify({ state, next: back }), {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure,
      maxAge: TEN_MINUTES,
      path: GOOGLE_STATE_PATH,
    });
    res.redirect(this.google.authUrl(state));
  }

  /** Đăng nhập Google – bước 2: Google trả về đây kèm code, đổi code lấy hồ sơ rồi tạo phiên */
  @Get('google/callback')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async googleCallback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const saved = parseStateCookie(req.cookies?.[GOOGLE_STATE_COOKIE]);
    res.clearCookie(GOOGLE_STATE_COOKIE, { path: GOOGLE_STATE_PATH });
    const back = saved?.next ?? '/';
    // Người dùng bấm Hủy ở Google, hoặc state không khớp (có thể là request giả mạo)
    if (!code || !state || !saved || !sameState(state, saved.state)) {
      return res.redirect(loginErrorUrl('google', back));
    }
    try {
      const profile = await this.google.profileFromCode(code);
      const { token } = await this.auth.loginWithGoogle(profile);
      this.setSession(res, token);
      res.redirect(back);
    } catch (err) {
      this.logger.warn(`Đăng nhập Google thất bại: ${String(err)}`);
      res.redirect(loginErrorUrl('google', back));
    }
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(AUTH_COOKIE, { path: '/' });
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  private setSession(res: Response, token: string) {
    res.cookie(AUTH_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure,
      maxAge: SEVEN_DAYS,
      path: '/',
    });
  }
}

function loginErrorUrl(error: string, next: string): string {
  const params = new URLSearchParams({ error });
  if (next !== '/') params.set('next', next);
  return `/login?${params}`;
}

function parseStateCookie(raw: unknown): { state: string; next: string } | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const v = JSON.parse(raw) as { state?: unknown; next?: unknown };
    return typeof v.state === 'string' ? { state: v.state, next: safeNext(v.next) } : undefined;
  } catch {
    return undefined;
  }
}
