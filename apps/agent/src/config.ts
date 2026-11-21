import { z } from 'zod';

const schema = z.object({
  LIVEKIT_URL: z.string().min(1),
  LIVEKIT_API_KEY: z.string().min(1),
  LIVEKIT_API_SECRET: z.string().min(1),

  DEEPINFRA_API_KEY: z.string().min(1, 'Thiếu DEEPINFRA_API_KEY'),
  DEEPINFRA_BASE_URL: z.string().default('https://api.deepinfra.com/v1/openai'),
  DEEPINFRA_STT_MODEL: z.string().default('openai/whisper-large-v3'),
  DEEPINFRA_LLM_MODEL: z.string().default('deepseek-ai/DeepSeek-V4-Flash'),
  /** "none" để tắt suy nghĩ; để trống nếu mô hình không hỗ trợ tham số reasoning_effort */
  DEEPINFRA_LLM_REASONING: z.string().default('none'),
  DEEPINFRA_TTS_MODEL: z.string().default('inworld-ai/realtime-tts-1.5-mini'),
  DEEPINFRA_TTS_VOICE: z.string().optional(),

  // Google TTS: dùng service account (đường dẫn file JSON, hoặc dán thẳng nội dung JSON) HOẶC API key
  GOOGLE_APPLICATION_CREDENTIALS: z.string().optional(),
  GOOGLE_TTS_API_KEY: z.string().optional(),
  GOOGLE_TTS_VOICE_VI: z.string().default('vi-VN-Neural2-A'),

  API_URL: z.string().default('http://localhost:4000/api'),
  INTERNAL_API_KEY: z.string().optional(),
})
  // Biến để trống ("") coi như chưa đặt
  .transform((env) => ({
    ...env,
    GOOGLE_APPLICATION_CREDENTIALS: env.GOOGLE_APPLICATION_CREDENTIALS || undefined,
    GOOGLE_TTS_API_KEY: env.GOOGLE_TTS_API_KEY || undefined,
  }))
  .refine((env) => env.GOOGLE_APPLICATION_CREDENTIALS || env.GOOGLE_TTS_API_KEY, {
    path: ['GOOGLE_APPLICATION_CREDENTIALS'],
    message: 'Cần GOOGLE_APPLICATION_CREDENTIALS (đường dẫn file service account) hoặc GOOGLE_TTS_API_KEY',
  });

export type AgentConfig = z.infer<typeof schema>;

let cached: AgentConfig | null = null;

/** Đọc biến môi trường. Thiếu key thì báo rõ tên biến */
export function loadConfig(): AgentConfig {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n  ');
    throw new Error(`Cấu hình agent chưa đủ (xem apps/agent/.env.example):\n  ${problems}`);
  }
  cached = parsed.data;
  return cached;
}
