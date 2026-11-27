import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { AppConfig } from '../config';

/** Gửi email qua SMTP. Chưa cấu hình SMTP thì chỉ in nội dung ra log (tiện khi chạy local) */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | undefined;
  private readonly from: string;

  constructor(config: AppConfig) {
    const smtp = config.smtp;
    this.from = smtp?.from ?? 'Go Meet <no-reply@localhost>';
    this.transporter = smtp
      ? nodemailer.createTransport({
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
        })
      : undefined;
  }

  async sendPasswordResetCode(to: string, code: string, ttlMinutes: number): Promise<void> {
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
}
