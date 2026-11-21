import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/**
 * Xác thực Google Cloud bằng service account (file JSON tải từ Google Cloud Console).
 * Ký JWT bằng private key → đổi lấy access token (hiệu lực 1 giờ) → tự làm mới khi sắp hết hạn.
 * Không cần thư viện ngoài.
 */

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
const REFRESH_BEFORE_MS = 5 * 60_000;

let account: ServiceAccount | null = null;
let cached: { token: string; expiresAt: number } | null = null;
let pending: Promise<string> | null = null;

async function loadAccount(path: string): Promise<ServiceAccount> {
  if (account) return account;
  const json = JSON.parse(await readFile(path, 'utf8')) as Partial<ServiceAccount> & { type?: string };
  if (json.type !== 'service_account' || !json.client_email || !json.private_key) {
    throw new Error(`File ${path} không phải service account key của Google Cloud`);
  }
  account = { client_email: json.client_email, private_key: json.private_key, token_uri: json.token_uri };
  return account;
}

const base64url = (input: string | Buffer) => Buffer.from(input).toString('base64url');

async function fetchToken(path: string): Promise<string> {
  const sa = await loadAccount(path);
  const tokenUri = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);

  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: tokenUri, iat: now, exp: now + 3600 }),
  );
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(sa.private_key);
  const assertion = `${header}.${claims}.${base64url(signature)}`;

  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`Google từ chối service account (${res.status}): ${(await res.text()).slice(0, 300)}`);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

/** Access token còn hạn (dùng lại nếu còn trên 5 phút, gộp các lần gọi đồng thời) */
export async function getGoogleAccessToken(credentialsPath: string): Promise<string> {
  if (cached && cached.expiresAt - Date.now() > REFRESH_BEFORE_MS) return cached.token;
  pending ??= fetchToken(credentialsPath).finally(() => {
    pending = null;
  });
  return pending;
}
