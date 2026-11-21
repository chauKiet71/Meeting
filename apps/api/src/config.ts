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
  /** Khóa để agent phiên dịch gọi api nội bộ. Không đặt thì endpoint nội bộ bị tắt */
  get internalApiKey(): string | undefined {
    const key = this.config.get<string>('INTERNAL_API_KEY');
    return key && key.length >= 24 ? key : undefined;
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
  get livekit() {
    return {
      url: this.config.getOrThrow<string>('LIVEKIT_URL'),
      apiKey: this.config.getOrThrow<string>('LIVEKIT_API_KEY'),
      apiSecret: this.config.getOrThrow<string>('LIVEKIT_API_SECRET'),
    };
  }
}
