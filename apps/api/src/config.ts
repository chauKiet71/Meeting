import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const REQUIRED = ['DATABASE_URL', 'JWT_SECRET', 'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const;

/** Kiểm tra biến môi trường ngay lúc khởi động, thiếu là báo lỗi rõ ràng */
export function validateEnv(env: Record<string, unknown>): Record<string, unknown> {
  const missing = REQUIRED.filter((key) => !env[key]);
  if (missing.length) {
    throw new Error(`Thiếu biến môi trường: ${missing.join(', ')}. Xem apps/api/.env.example`);
  }
  if (String(env.JWT_SECRET).length < 32) {
    throw new Error('JWT_SECRET cần ít nhất 32 ký tự');
  }
  return env;
}

/** Cấu hình đã được kiểm tra, có kiểu rõ ràng */
@Injectable()
export class AppConfig {
  constructor(private readonly config: ConfigService) {}

  get port(): number {
    return Number(this.config.get('PORT') ?? 4000);
  }
  get webOrigins(): string[] {
    return String(this.config.get('WEB_ORIGIN') ?? 'http://localhost:3000')
      .split(',')
      .map((s) => s.trim());
  }
  get cookieSecure(): boolean {
    return this.config.get('COOKIE_SECURE') === 'true';
  }
  get databaseUrl(): string {
    return this.config.getOrThrow('DATABASE_URL');
  }
  get jwtSecret(): string {
    return this.config.getOrThrow('JWT_SECRET');
  }
  /** DeepInfra LLM để dịch tin nhắn chat. Không đặt khóa thì tính năng dịch chat bị tắt */
  get deepinfra(): { apiKey: string; baseUrl: string; model: string; reasoning: string } | undefined {
    const apiKey = this.config.get<string>('DEEPINFRA_API_KEY');
    if (!apiKey) return undefined;
    return {
      apiKey,
      baseUrl: this.config.get<string>('DEEPINFRA_BASE_URL') || 'https://api.deepinfra.com/v1/openai',
      model: this.config.get<string>('DEEPINFRA_LLM_MODEL') || 'deepseek-ai/DeepSeek-V4-Flash',
      reasoning: this.config.get<string>('DEEPINFRA_LLM_REASONING') ?? 'none',
    };
  }
  /** Bot Telegram báo có người đăng ký mới. Thiếu một trong hai biến thì tính năng tắt */
  get telegram(): { botToken: string; chatId: string } | undefined {
    const botToken = this.config.get<string>('TELEGRAM_BOT_TOKEN');
    const chatId = this.config.get<string>('TELEGRAM_CHAT_ID');
    return botToken && chatId ? { botToken, chatId } : undefined;
  }
  /** Mail server riêng (Netlify, nhánh mail-server). Có cấu hình thì ưu tiên dùng thay cho SMTP */
  get mailServer(): { url: string; key: string } | undefined {
    const url = this.config.get<string>('MAIL_SERVER_URL');
    const key = this.config.get<string>('MAIL_SERVER_KEY');
    return url && key ? { url, key } : undefined;
  }
  /** SMTP để gửi email (mã quên mật khẩu). Không đặt SMTP_HOST thì mã chỉ được in ra log của api */
  get smtp(): { host: string; port: number; secure: boolean; user?: string; pass?: string; from: string } | undefined {
    const host = this.config.get<string>('SMTP_HOST');
    if (!host) return undefined;
    const port = Number(this.config.get('SMTP_PORT') ?? 587);
    const user = this.config.get<string>('SMTP_USER') || undefined;
    return {
      host,
      port,
      secure: this.config.get('SMTP_SECURE') ? this.config.get('SMTP_SECURE') === 'true' : port === 465,
      user,
      pass: this.config.get<string>('SMTP_PASS') || undefined,
      from: this.config.get<string>('MAIL_FROM') || (user ? `Go Meet <${user}>` : 'Go Meet <no-reply@localhost>'),
    };
  }
  /**
   * Đăng nhập bằng Google (OAuth). Thiếu CLIENT_ID/SECRET thì nút Google báo "chưa bật".
   * redirectUri phải trùng đúng với "Authorized redirect URIs" trong Google Cloud Console
   */
  get google(): { clientId: string; clientSecret: string; redirectUri: string } | undefined {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
    if (!clientId || !clientSecret) return undefined;
    const redirectUri =
      this.config.get<string>('GOOGLE_REDIRECT_URI') ||
      `${this.webOrigins[0]!.replace(/\/+$/, '')}/api/auth/google/callback`;
    return { clientId, clientSecret, redirectUri };
  }
  get livekit() {
    return {
      url: this.config.getOrThrow<string>('LIVEKIT_URL'),
      apiKey: this.config.getOrThrow<string>('LIVEKIT_API_KEY'),
      apiSecret: this.config.getOrThrow<string>('LIVEKIT_API_SECRET'),
    };
  }
}
