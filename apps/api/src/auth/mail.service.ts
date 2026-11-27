import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { AppConfig } from '../config';

const MAIL_SERVER_TIMEOUT_MS = 15_000;

/**
 * Gửi email, theo thứ tự ưu tiên:
 * 1. Mail server riêng trên Netlify (MAIL_SERVER_URL + MAIL_SERVER_KEY)
 * 2. SMTP trực tiếp (SMTP_HOST…)
 * 3. Không cấu hình gì: chỉ in mã ra log (tiện khi chạy local)
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | undefined;
  private readonly from: string;
  private readonly mailServer: { url: string; key: string } | undefined;

  constructor(config: AppConfig) {
    this.mailServer = config.mailServer;
    const smtp = config.smtp;
    this.from = smtp?.from ?? 'Go Meet <no-reply@localhost>';
    this.transporter = smtp
      ? nodemailer.createTransport({
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
          // Mặc định nodemailer chờ tới 2 phút. Bị chặn SMTP (vd. Railway gói Trial) thì báo lỗi sớm
          // để người dùng thấy "Không gửi được email" thay vì web hết thời gian chờ và trả 500
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 15_000,
        })
      : undefined;
  }

  async sendPasswordResetCode(to: string, code: string, ttlMinutes: number): Promise<void> {
    if (this.mailServer) return this.sendViaMailServer(to, code, ttlMinutes);

    const subject = `Mã đặt lại mật khẩu Go Meet: ${code}`;
    const text = [
      'Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu tài khoản Go Meet.',
      '',
      `Mã xác nhận của bạn: ${code}`,
      `Mã có hiệu lực trong ${ttlMinutes} phút.`,
      '',
      'Nếu không phải bạn yêu cầu, hãy bỏ qua email này. Mật khẩu của bạn sẽ không thay đổi.',
    ].join('\n');
    const html = `
      <div style="font-family:Arial,sans-serif;font-size:15px;color:#0f2a27;line-height:1.5">
        <p>Bạn (hoặc ai đó) vừa yêu cầu đặt lại mật khẩu tài khoản <b>Go Meet</b>.</p>
        <p>Mã xác nhận của bạn:</p>
        <p style="font-size:30px;font-weight:700;letter-spacing:8px;margin:12px 0">${code}</p>
        <p>Mã có hiệu lực trong ${ttlMinutes} phút.</p>
        <p style="color:#5b726e">Nếu không phải bạn yêu cầu, hãy bỏ qua email này. Mật khẩu của bạn sẽ không thay đổi.</p>
      </div>`;

    if (!this.transporter) {
      this.logger.warn(`Chưa cấu hình SMTP – mã đặt lại mật khẩu cho ${to}: ${code}`);
      return;
    }
    await this.transporter.sendMail({ from: this.from, to, subject, text, html });
  }

  /** Gọi mail server Netlify. Lỗi thì ném ra để AuthService báo "Không gửi được email" */
  private async sendViaMailServer(to: string, code: string, ttlMinutes: number): Promise<void> {
    const { url, key } = this.mailServer!;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ to, code, ttlMinutes }),
      signal: AbortSignal.timeout(MAIL_SERVER_TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Mail server trả về ${res.status}: ${detail.slice(0, 200)}`);
    }
  }
}
