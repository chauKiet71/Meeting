import { Agent, setGlobalDispatcher } from 'undici';
import { loadConfig } from './config.js';
import { getGoogleAccessToken } from './google-auth.js';

/**
 * Máy chủ DeepInfra ở xa (một vòng gửi–nhận ~0,5 giây). Node mặc định đóng kết nối rảnh sau 4 giây,
 * nên giữa hai câu nói mỗi lần gọi lại phải bắt tay TLS lại, tốn thêm ~1 giây.
 * Giữ kết nối lâu hơn và "làm nóng" định kỳ để mỗi lần gọi đều dùng kết nối có sẵn.
 */
export function keepConnectionsAlive(): void {
  setGlobalDispatcher(new Agent({ keepAliveTimeout: 120_000, keepAliveMaxTimeout: 600_000, connections: 16 }));
}

const WARM_EVERY_MS = 20_000;

async function warmOnce(): Promise<void> {
  const cfg = loadConfig();
  await Promise.allSettled([
    fetch(`${cfg.DEEPINFRA_BASE_URL}/models`, { headers: { Authorization: `Bearer ${cfg.DEEPINFRA_API_KEY}` } }).then((r) =>
      r.arrayBuffer(),
    ),
    // Lấy sẵn access token Google (nếu dùng service account) và mở kết nối tới Text-to-Speech
    cfg.GOOGLE_APPLICATION_CREDENTIALS ? getGoogleAccessToken(cfg.GOOGLE_APPLICATION_CREDENTIALS) : Promise.resolve(),
    fetch('https://texttospeech.googleapis.com/', { method: 'HEAD' }).catch(() => undefined),
  ]);
}

/** Làm nóng ngay, rồi lặp lại định kỳ. Trả về hàm dừng */
export function startWarmup(): () => void {
  void warmOnce();
  const timer = setInterval(() => void warmOnce(), WARM_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
