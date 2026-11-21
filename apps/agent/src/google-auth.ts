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

/**
 * `credentials` là đường dẫn tới file JSON (chạy local) HOẶC chính nội dung JSON
 * (dán thẳng vào biến môi trường, dùng trên Railway/hosting không có file).
 */
async function loadAccount(credentials: string): Promise<ServiceAccount> {
  if (account) return account;
  const inline = credentials.trimStart().startsWith('{');
  const source = inline ? 'Nội dung GOOGLE_APPLICATION_CREDENTIALS' : `File ${credentials}`;

  let json: Partial<ServiceAccount> & { type?: string };
  try {
    json = JSON.parse(inline ? credentials : await readFile(credentials, 'utf8')) as typeof json;
  } catch (e) {
    // Không đưa nội dung vào thông báo lỗi vì có chứa private key
    throw new Error(`${source} không đọc được JSON (${e instanceof SyntaxError ? 'sai cú pháp' : String(e)})`);
  }
  if (json.type !== 'service_account' || !json.client_email || !json.private_key) {
    throw new Error(`${source} không phải service account key của Google Cloud`);
  }
  account = {
    client_email: json.client_email,
    // Một số nơi lưu biến môi trường làm ký tự xuống dòng trong private key thành chuỗi "\n"
    private_key: json.private_key.replace(/\\n/g, '\n'),
    token_uri: json.token_uri,
  };
  return account;
}

const base64url = (input: string | Buffer) => Buffer.from(input).toString('base64url');

async function fetchToken(credentials: string): Promise<string> {
  const sa = await loadAccount(credentials);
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
export async function getGoogleAccessToken(credentials: string): Promise<string> {
  if (cached && cached.expiresAt - Date.now() > REFRESH_BEFORE_MS) return cached.token;
  pending ??= fetchToken(credentials).finally(() => {
    pending = null;
  });
  return pending;
}
