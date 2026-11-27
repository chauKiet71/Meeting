import { Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../config';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const TIMEOUT_MS = 10_000;

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

/** Luồng OAuth "authorization code" của Google, gọi thẳng HTTP (không cần thư viện) */
@Injectable()
export class GoogleOAuthService {
  private readonly logger = new Logger(GoogleOAuthService.name);

  constructor(private readonly config: AppConfig) {}

  get enabled(): boolean {
    return !!this.config.google;
  }

  authUrl(state: string): string {
    const g = this.require();
    const params = new URLSearchParams({
      client_id: g.clientId,
      redirect_uri: g.redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    return `${AUTH_URL}?${params}`;
  }

  /** Đổi code lấy access token rồi đọc hồ sơ. Token lấy trực tiếp từ Google qua HTTPS nên tin được */
  async profileFromCode(code: string): Promise<GoogleProfile> {
    const g = this.require();
    const tokenRes = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: g.clientId,
        client_secret: g.clientSecret,
        redirect_uri: g.redirectUri,
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!tokenRes.ok) {
      this.logger.warn(`Google token lỗi ${tokenRes.status}: ${await tokenRes.text()}`);
      throw new Error('google_token');
    }
    const { access_token } = (await tokenRes.json()) as { access_token?: string };
    if (!access_token) throw new Error('google_token');

    const infoRes = await fetch(USERINFO_URL, {
      headers: { authorization: `Bearer ${access_token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!infoRes.ok) throw new Error('google_userinfo');
    const info = (await infoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    if (!info.sub || !info.email) throw new Error('google_userinfo');
    return {
      sub: info.sub,
      email: info.email.toLowerCase(),
      emailVerified: info.email_verified === true,
      name: info.name,
      picture: info.picture,
    };
  }

  private require() {
    const g = this.config.google;
    if (!g) throw new Error('google_disabled');
    return g;
  }
}
