import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';

const TELEGRAM_TIMEOUT_MS = 5_000;

export type SignupMethod = 'email' | 'google';

/** Escape ký tự đặc biệt khi gửi với parse_mode HTML */
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Bot Telegram báo cho chủ dự án khi có tài khoản mới.
 * Không đặt TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID thì tự tắt.
 * Mọi lỗi chỉ ghi log, không bao giờ làm hỏng việc đăng ký
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  private readonly telegram: { botToken: string; chatId: string } | undefined;

  constructor(
    config: AppConfig,
    private readonly prisma: PrismaService,
  ) {
    this.telegram = config.telegram;
  }

  /** Gửi thông báo đăng ký mới, không chờ (fire-and-forget) */
  notifySignup(user: { email: string; displayName: string }, method: SignupMethod): void {
    if (!this.telegram) return;
    void this.sendSignup(user, method).catch((err: unknown) => {
      this.logger.warn(`Không gửi được thông báo Telegram: ${err instanceof Error ? err.message : String(err)}`);
    });
  }

  private async sendSignup(user: { email: string; displayName: string }, method: SignupMethod): Promise<void> {
    const total = await this.prisma.user.count();
    const time = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    const text = [
      '🎉 <b>Go Meet có người dùng mới</b>',
      '',
      `👤 Tên: ${escapeHtml(user.displayName)}`,
      `📧 Email: ${escapeHtml(user.email)}`,
      `🔑 Đăng ký bằng: ${method === 'google' ? 'Google' : 'Email'}`,
      `🕒 Thời gian: ${escapeHtml(time)}`,
      `📊 Tổng số người dùng: ${total}`,
    ].join('\n');
    await this.sendMessage(text);
  }

  private async sendMessage(text: string): Promise<void> {
    const { botToken, chatId } = this.telegram!;
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Telegram trả về ${res.status}: ${detail.slice(0, 200)}`);
    }
  }
}
