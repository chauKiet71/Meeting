import { timingSafeEqual } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';

/**
 * POST /api/send-reset-code
 * Header: Authorization: Bearer <MAIL_API_KEY>
 * Body:   { "to": "ban@congty.vn", "code": "123456", "ttlMinutes": 10 }
 *
 * Chỉ gửi đúng một loại email (mã đặt lại mật khẩu) để không ai lợi dụng làm máy gửi spam.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^\d{6}$/;

let transporter: Transporter | undefined;

function getTransporter(): Transporter {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT ?? 465);
  const user = process.env.SMTP_USER;
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: user ? { user, pass: process.env.SMTP_PASS } : undefined,
  });
  return transporter;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** So khoá bằng timingSafeEqual để không đoán được khoá qua thời gian phản hồi */
function authorized(req: Request): boolean {
  const expected = process.env.MAIL_API_KEY;
  if (!expected) return false;
  const header = req.headers.get('authorization') ?? '';
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function renderEmail(code: string, ttlMinutes: number) {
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
  return { subject, text, html };
}

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return json(405, { message: 'Chỉ hỗ trợ POST' });
  if (!authorized(req)) return json(401, { message: 'Sai hoặc thiếu MAIL_API_KEY' });
  if (!process.env.SMTP_HOST) return json(500, { message: 'Mail server chưa cấu hình SMTP_HOST' });

  const body = (await req.json().catch(() => null)) as { to?: unknown; code?: unknown; ttlMinutes?: unknown } | null;
  const to = typeof body?.to === 'string' ? body.to.trim() : '';
  const code = typeof body?.code === 'string' ? body.code : '';
  const ttl = Number(body?.ttlMinutes ?? 10);
  if (!EMAIL_RE.test(to) || to.length > 254) return json(400, { message: 'Email người nhận không hợp lệ' });
  if (!CODE_RE.test(code)) return json(400, { message: 'Mã phải gồm 6 chữ số' });
  if (!Number.isInteger(ttl) || ttl < 1 || ttl > 60) return json(400, { message: 'ttlMinutes phải từ 1 đến 60' });

  const user = process.env.SMTP_USER;
  const from = process.env.MAIL_FROM || (user ? `Go Meet <${user}>` : 'Go Meet <no-reply@localhost>');

  try {
    await getTransporter().sendMail({ from, to, ...renderEmail(code, ttl) });
    return json(200, { sent: true });
  } catch (err) {
    console.error('Gửi mail thất bại:', err);
    return json(502, { message: 'Không gửi được email qua SMTP' });
  }
};

export const config = { path: '/api/send-reset-code' };
