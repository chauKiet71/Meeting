import type { CreateTranscriptInput, LanguageCode } from '@gg-meet/shared';
import { INTERNAL_KEY_HEADER } from '@gg-meet/shared';
import { OUTPUT_SAMPLE_RATE, parseWav, resample, WavStreamDecoder } from './audio.js';
import { loadConfig } from './config.js';
import { getGoogleAccessToken } from './google-auth.js';
import { LANGUAGE_NAME } from './languages.js';

const TIMEOUT_MS = 20_000;

async function fail(service: string, res: Response): Promise<never> {
  const body = (await res.text().catch(() => '')).slice(0, 300);
  throw new Error(`${service} trả lỗi ${res.status}: ${body}`);
}

// ---------- DeepInfra: nhận giọng nói (Whisper, tự nhận diện ngôn ngữ) ----------

export interface Transcription {
  text: string;
  language?: string;
  /** Độ tự tin trung bình (log xác suất, càng gần 0 càng chắc chắn) */
  avgLogprob: number;
}

/**
 * `audio` là MP3 (hoặc WAV nếu bắt đầu bằng "RIFF").
 * `language` bỏ trống thì Whisper tự nhận diện; truyền vào thì ép chép theo ngôn ngữ đó.
 */
export async function transcribe(
  audio: Buffer,
  language?: LanguageCode,
  opts: { model?: string; signal?: AbortSignal } = {},
): Promise<Transcription> {
  const cfg = loadConfig();
  const isWav = audio.toString('ascii', 0, 4) === 'RIFF';
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(audio)], { type: isWav ? 'audio/wav' : 'audio/mpeg' }),
    isWav ? 'speech.wav' : 'speech.mp3',
  );
  form.append('model', opts.model ?? cfg.DEEPINFRA_STT_MODEL);
  form.append('response_format', 'verbose_json');
  if (language) form.append('language', language);

  const res = await fetch(`${cfg.DEEPINFRA_BASE_URL}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.DEEPINFRA_API_KEY}` },
    body: form,
    signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) await fail('DeepInfra STT', res);
  const data = (await res.json()) as { text?: string; language?: string; segments?: { avg_logprob?: number }[] };
  const probs = (data.segments ?? []).map((s) => s.avg_logprob).filter((p): p is number => typeof p === 'number');
  return {
    text: (data.text ?? '').trim(),
    language: language ?? data.language,
    avgLogprob: probs.length ? probs.reduce((a, b) => a + b, 0) / probs.length : -Infinity,
  };
}

/**
 * Chép lời có "yêu cầu dự phòng": nếu sau `hedgeAfterMs` chưa có kết quả (hoặc lần đầu lỗi)
 * thì gửi thêm một yêu cầu y hệt, lấy cái nào xong trước và huỷ cái còn lại.
 * Thời gian DeepInfra dao động 1–4,7 giây cho cùng một file; cách này cắt bớt các lần chậm đột biến
 * mà chỉ tốn thêm lượt gọi ở những lần chậm.
 */
export async function transcribeHedged(
  audio: Buffer,
  language: LanguageCode | undefined,
  hedgeAfterMs: number,
): Promise<Transcription> {
  const controllers: AbortController[] = [];
  const attempt = () => {
    const c = new AbortController();
    controllers.push(c);
    return transcribe(audio, language, { signal: c.signal });
  };

  return new Promise<Transcription>((resolve, reject) => {
    let settled = false;
    let failures = 0;
    let launched = 0;
    let timer: NodeJS.Timeout | undefined;

    const launch = () => {
      if (settled || launched >= 2) return;
      launched++;
      attempt().then(
        (r) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          controllers.forEach((c) => c.abort()); // huỷ yêu cầu còn lại
          resolve(r);
        },
        (e: unknown) => {
          if (settled) return;
          failures++;
          if (launched < 2) {
            clearTimeout(timer);
            launch(); // lần đầu lỗi: thử lại ngay
          } else if (failures >= launched) {
            settled = true;
            reject(e);
          }
        },
      );
    };

    launch();
    timer = setTimeout(launch, hedgeAfterMs);
  });
}

// ---------- DeepInfra: dịch bằng LLM (stream từng đoạn) ----------

/** Bỏ phần <think>…</think> (kể cả khi chưa đóng) mà một số mô hình trả về trước câu trả lời */
const stripThinking = (s: string) => s.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trimStart();

/**
 * Dịch và gọi `onPartial` mỗi khi có thêm chữ, để phụ đề hiện dần thay vì chờ dịch xong cả câu.
 * Trả về bản dịch hoàn chỉnh.
 */
export async function translate(
  text: string,
  from: LanguageCode,
  to: LanguageCode,
  onPartial?: (partial: string) => void,
): Promise<string> {
  const cfg = loadConfig();
  const system =
    `You are a professional interpreter in a business meeting. Translate the user's message from ${LANGUAGE_NAME[from]} ` +
    `to ${LANGUAGE_NAME[to]}. Keep names, numbers, dates and product codes accurate. Use a natural spoken style. ` +
    `Output only the translation: no quotes, no notes, no explanations.`;

  const res = await fetch(`${cfg.DEEPINFRA_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.DEEPINFRA_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: cfg.DEEPINFRA_LLM_MODEL,
      temperature: 0.2,
      max_tokens: 600,
      stream: true,
      // Tắt suy nghĩ trước khi trả lời: dịch không cần, và giảm độ trễ
      ...(cfg.DEEPINFRA_LLM_REASONING ? { reasoning_effort: cfg.DEEPINFRA_LLM_REASONING } : {}),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: text },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok || !res.body) await fail('DeepInfra LLM', res);

  // Đọc Server-Sent Events: mỗi dòng "data: {...}" chứa một đoạn chữ
  let raw = '';
  let buffer = '';
  const decoder = new TextDecoder();
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const data = line.trim();
      if (!data.startsWith('data:')) continue;
      const payload = data.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const delta = (JSON.parse(payload) as { choices?: { delta?: { content?: string } }[] }).choices?.[0]?.delta
          ?.content;
        if (!delta) continue;
        raw += delta;
        const visible = stripThinking(raw);
        if (visible) onPartial?.(visible);
      } catch {
        // dòng không phải JSON hoàn chỉnh – bỏ qua
      }
    }
  }
  return stripThinking(raw).trim();
}

// ---------- Giọng đọc: tiếng Việt dùng Google, ngôn ngữ khác dùng DeepInfra ----------

/**
 * Tạo giọng đọc theo luồng: trả về từng mảnh âm thanh (24 kHz mono) ngay khi có.
 * DeepInfra/Inworld stream thật (mảnh đầu ~0,5 giây). Google trả một lần cho cả cụm.
 */
export async function* synthesizeStream(text: string, lang: LanguageCode): AsyncGenerator<Int16Array> {
  if (lang === 'vi') {
    yield await googleTts(text);
    return;
  }
  yield* deepinfraTtsStream(text);
}

/** Tạo giọng đọc trọn vẹn (dùng cho công cụ giả lập) */
export async function synthesize(text: string, lang: LanguageCode): Promise<Int16Array> {
  const parts: Int16Array[] = [];
  for await (const part of synthesizeStream(text, lang)) parts.push(part);
  const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

async function* deepinfraTtsStream(text: string): AsyncGenerator<Int16Array> {
  const cfg = loadConfig();
  const res = await fetch(`${cfg.DEEPINFRA_BASE_URL}/audio/speech`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.DEEPINFRA_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: cfg.DEEPINFRA_TTS_MODEL,
      input: text,
      ...(cfg.DEEPINFRA_TTS_VOICE ? { voice: cfg.DEEPINFRA_TTS_VOICE } : {}),
      response_format: 'pcm',
      stream: true,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok || !res.body) await fail('DeepInfra TTS', res);
  const decoder = new WavStreamDecoder();
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    for (const pcm of decoder.push(chunk, OUTPUT_SAMPLE_RATE)) {
      if (pcm.length) yield pcm;
    }
  }
}

/** Service account (ưu tiên) hoặc API key */
async function googleAuthHeader(): Promise<Record<string, string>> {
  const cfg = loadConfig();
  if (cfg.GOOGLE_APPLICATION_CREDENTIALS) {
    return { Authorization: `Bearer ${await getGoogleAccessToken(cfg.GOOGLE_APPLICATION_CREDENTIALS)}` };
  }
  return { 'X-Goog-Api-Key': cfg.GOOGLE_TTS_API_KEY! };
}

/** `languageCode`/`voiceName` để công cụ thử tạo giọng bản xứ cho ngôn ngữ khác */
export async function googleTts(
  text: string,
  languageCode = 'vi-VN',
  voiceName: string = loadConfig().GOOGLE_TTS_VOICE_VI,
): Promise<Int16Array> {
  const cfg = loadConfig();
  const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { ...(await googleAuthHeader()), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode, name: voiceName },
      audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: OUTPUT_SAMPLE_RATE },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) await fail('Google TTS', res);
  const { audioContent } = (await res.json()) as { audioContent?: string };
  if (!audioContent) throw new Error('Google TTS không trả về âm thanh');
  return resample(parseWav(Buffer.from(audioContent, 'base64')), OUTPUT_SAMPLE_RATE);
}

// ---------- Lưu biên bản qua api nội bộ ----------

export async function saveTranscript(input: CreateTranscriptInput): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.INTERNAL_API_KEY) return; // chưa cấu hình thì bỏ qua lưu
  const res = await fetch(`${cfg.API_URL}/internal/transcripts`, {
    method: 'POST',
    headers: { [INTERNAL_KEY_HEADER]: cfg.INTERNAL_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) await fail('API lưu biên bản', res);
}
