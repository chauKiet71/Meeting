/**
 * Nhận giọng nói cho một câu nói. Hai cách, cùng một giao diện:
 *
 * - GoogleRecognizer (mặc định): mở luồng gRPC tới Google Speech-to-Text khi người ta BẮT ĐẦU nói,
 *   gửi âm thanh liên tục, nói xong thì chỉ còn chờ Google chốt chữ (~0,15–0,5 giây).
 *   Google tự nhận ngôn ngữ trong cặp. Lỗi hoặc ra rỗng thì tự chuyển sang Whisper.
 * - WhisperRecognizer: chép lời từng đoạn bằng DeepInfra Whisper (cắt ở chỗ ngắt hơi).
 *
 * Âm thanh lấy từ sự kiện VAD: START_OF_SPEECH (toàn bộ âm thanh tới lúc đó, kể cả 0,5 giây đệm),
 * rồi mỗi INFERENCE_DONE (phần âm thanh mới). Ghép lại đúng bằng âm thanh của END_OF_SPEECH.
 */
import speech from '@google-cloud/speech';
import type { LanguageCode, TranslationConfig } from '@gg-meet/shared';
import type { AudioFrame } from '@livekit/rtc-node';
import { readFileSync } from 'node:fs';
import { framesToMp3, pcmToMp3 } from './audio.js';
import { loadConfig } from './config.js';
import { isLikelyHallucination, toLanguageCode } from './languages.js';
import { transcribeHedged, type Transcription } from './providers.js';
import { SpeechSegmenter } from './speech.js';

/** Câu đang nói dài hơn mức này thì cắt ra chép trước tại chỗ ngắt hơi (Whisper) */
const MIN_SEGMENT_MS = 3000;
/** Ngắt hơi bao lâu thì được cắt đoạn (phải ngắn hơn thời gian chờ "nói xong") */
const SEGMENT_PAUSE_MS = 200;
/** Whisper chép chưa xong sau mức này thì gửi thêm một yêu cầu dự phòng */
const STT_HEDGE_AFTER_MS = 1500;
/** Whisper tự tin dưới mức này (log xác suất) thì coi đoạn đó có thể bị bịa chữ. Đo được: đúng -0,05…-0,3, bịa ~-0,75 */
const MIN_SEGMENT_LOGPROB = -0.5;
/** Độ ưu tiên từ khoá (0–20): cao quá thì Google hay "nghe" ra từ khoá cả khi không ai nói */
const PHRASE_BOOST = 15;
/** Nói xong mà Google chưa chốt chữ sau mức này thì bỏ, chuyển sang Whisper */
const GOOGLE_FINAL_TIMEOUT_MS = 4000;

export interface Recognized {
  text: string;
  lang: LanguageCode;
}

export interface Recognizer {
  /** Sự kiện START_OF_SPEECH */
  start(frame: AudioFrame): void;
  /** Sự kiện INFERENCE_DONE */
  push(frame: AudioFrame, probability: number, rawSilenceMs: number): void;
  /** Sự kiện END_OF_SPEECH: trả về câu đã chép (null nếu không có gì đáng dịch) */
  finish(frame: AudioFrame): Promise<Recognized | null>;
  cancel(): void;
}

export type OnPartial = (text: string, lang: LanguageCode) => void;
type Debug = (...args: unknown[]) => void;

export function createRecognizer(config: TranslationConfig, onPartial: OnPartial, debug: Debug): Recognizer {
  return loadConfig().STT_PROVIDER === 'google'
    ? new GoogleRecognizer(config, onPartial, debug)
    : new WhisperRecognizer(config, onPartial, debug);
}

// ---------- Google Speech-to-Text theo luồng ----------

const GOOGLE_LANGUAGE: Record<LanguageCode, string> = {
  vi: 'vi-VN',
  zh: 'cmn-Hans-CN',
  en: 'en-US',
  ja: 'ja-JP',
};

function fromGoogleLanguage(code: string | undefined): LanguageCode | null {
  const c = (code ?? '').toLowerCase();
  if (c.startsWith('vi')) return 'vi';
  if (c.startsWith('cmn') || c.startsWith('zh')) return 'zh';
  if (c.startsWith('en')) return 'en';
  if (c.startsWith('ja')) return 'ja';
  return null;
}

let googleClient: InstanceType<typeof speech.v1p1beta1.SpeechClient> | null = null;

/** Một kết nối gRPC dùng chung cho mọi luồng (mở sẵn để câu đầu tiên không phải bắt tay TLS) */
export function googleSpeechClient() {
  if (googleClient) return googleClient;
  const credentials = loadConfig().GOOGLE_APPLICATION_CREDENTIALS!;
  const inline = credentials.trimStart().startsWith('{');
  const json = JSON.parse(inline ? credentials : readFileSync(credentials, 'utf8')) as {
    client_email: string;
    private_key: string;
    project_id: string;
  };
  googleClient = new speech.v1p1beta1.SpeechClient({
    credentials: { client_email: json.client_email, private_key: json.private_key },
    projectId: json.project_id,
  });
  return googleClient;
}

/** Từ khoá của buổi họp: chủ phòng nhập + từ khoá chung trong GOOGLE_STT_PHRASES */
export function meetingKeywords(config: TranslationConfig): string[] {
  return [
    ...new Set(
      [...(config.keywords ?? []), ...loadConfig().GOOGLE_STT_PHRASES.split(',')].map((k) => k.trim()).filter(Boolean),
    ),
  ];
}

/**
 * Gợi ý cho Google. Mã có gạch nối (AB-305) thêm cả dạng có dấu cách (AB 305)
 * vì người ta thường đọc rời từng phần.
 */
export function keywordPhrases(config: TranslationConfig): string[] {
  const out = new Set<string>();
  for (const k of meetingKeywords(config)) {
    out.add(k);
    if (/[-_/]/.test(k)) out.add(k.replace(/[-_/]+/g, ' '));
  }
  return [...out].slice(0, 500); // giới hạn của Google: 500 cụm mỗi yêu cầu
}

type StreamResponse = {
  results?: { alternatives?: { transcript?: string }[]; isFinal?: boolean; languageCode?: string }[];
};

class GoogleRecognizer implements Recognizer {
  private stream: NodeJS.ReadWriteStream | null = null;
  private finals: string[] = [];
  private interim = '';
  private language: LanguageCode | null = null;
  private failed: unknown = null;
  private ended: Promise<void> = Promise.resolve();
  private cancelled = false;

  constructor(
    private readonly config: TranslationConfig,
    private readonly onPartial: OnPartial,
    private readonly debug: Debug,
  ) {}

  start(frame: AudioFrame): void {
    const stream = googleSpeechClient()._streamingRecognize() as unknown as NodeJS.ReadWriteStream;
    this.stream = stream;
    this.ended = new Promise<void>((resolve) => {
      stream.on('data', (res: StreamResponse) => this.onData(res));
      stream.on('error', (e: unknown) => {
        this.failed = e;
        resolve();
      });
      stream.on('end', () => resolve());
    });
    const phrases = keywordPhrases(this.config);
    stream.write({
      streamingConfig: {
        config: {
          encoding: 'LINEAR16',
          sampleRateHertz: frame.sampleRate,
          audioChannelCount: 1,
          languageCode: GOOGLE_LANGUAGE[this.config.languageA],
          alternativeLanguageCodes: [GOOGLE_LANGUAGE[this.config.languageB]],
          model: loadConfig().GOOGLE_STT_MODEL,
          enableAutomaticPunctuation: true,
          ...(phrases.length ? { speechContexts: [{ phrases, boost: PHRASE_BOOST }] } : {}),
        },
        interimResults: true,
      },
    } as never);
    this.write(frame);
  }

  push(frame: AudioFrame): void {
    this.write(frame);
  }

  async finish(frame: AudioFrame): Promise<Recognized | null> {
    this.stream?.end();
    let timer: NodeJS.Timeout | undefined;
    const timedOut = await Promise.race([
      this.ended.then(() => false),
      new Promise<boolean>((r) => (timer = setTimeout(() => r(true), GOOGLE_FINAL_TIMEOUT_MS))),
    ]);
    clearTimeout(timer);
    if (timedOut) {
      this.failed ??= new Error(`Google chưa chốt chữ sau ${GOOGLE_FINAL_TIMEOUT_MS} ms`);
      (this.stream as unknown as { destroy?: () => void } | null)?.destroy?.();
    }

    const lang = this.language ?? this.config.languageA;
    const text = joinText([...this.finals, this.interim], lang);
    const inPair = lang === this.config.languageA || lang === this.config.languageB;
    if (!this.failed && text && inPair) {
      return isLikelyHallucination(text) ? null : { text, lang };
    }
    // Không có tiếng nói rõ (Google trả rỗng, không lỗi): không cần hỏi lại Whisper
    if (!this.failed && !text) return null;

    // Google lỗi hoặc nhận ngôn ngữ ngoài cặp: chép lại cả câu bằng Whisper cho chắc
    const reason = this.failed ? `lỗi: ${String((this.failed as Error).message ?? this.failed).slice(0, 160)}` : `ra "${text}" (${lang})`;
    this.debug(`Google ${reason}, chuyển sang Whisper`);
    const pcm = new Int16Array(frame.data);
    const audio = pcmToMp3(pcm, frame.sampleRate);
    const piece: Piece = {
      audio,
      ms: (pcm.length / frame.sampleRate) * 1000,
      result: audio.then((mp3) => transcribeHedged(mp3, undefined, STT_HEDGE_AFTER_MS)),
    };
    return resolveWhisper([piece], [frame], this.config, this.debug);
  }

  cancel(): void {
    this.cancelled = true;
    this.stream?.end();
  }

  private write(frame: AudioFrame): void {
    if (!this.stream || this.failed || this.cancelled || frame.data.length === 0) return;
    // Sao chép: VAD có thể dùng lại vùng nhớ của frame
    this.stream.write({ audioContent: Buffer.from(new Int16Array(frame.data).buffer) } as never);
  }

  private onData(res: StreamResponse): void {
    for (const r of res.results ?? []) {
      const lang = fromGoogleLanguage(r.languageCode);
      if (lang) this.language = lang;
      const transcript = r.alternatives?.[0]?.transcript ?? '';
      if (r.isFinal) {
        this.finals.push(transcript);
        this.interim = '';
      } else {
        this.interim = transcript;
      }
    }
    const lang = this.language ?? this.config.languageA;
    const text = joinText([...this.finals, this.interim], lang);
    if (text && !this.cancelled) this.onPartial(text, lang);
  }
}

// ---------- DeepInfra Whisper, chép từng đoạn ----------

/** Một đoạn của câu nói, được chép lời ngay khi cắt ra */
interface Piece {
  audio: Promise<Buffer>;
  ms: number;
  result: Promise<Transcription>;
}

class WhisperRecognizer implements Recognizer {
  private pieces: Piece[] = [];
  private cancelled = false;
  private finished = false;
  private readonly segmenter: SpeechSegmenter;

  constructor(
    private readonly config: TranslationConfig,
    private readonly onPartial: OnPartial,
    private readonly debug: Debug,
  ) {
    this.segmenter = new SpeechSegmenter(
      { minSegmentMs: MIN_SEGMENT_MS, pauseMs: SEGMENT_PAUSE_MS, activation: 0.5, minTailSpeechMs: 200 },
      (pcm, rate) => this.addSegment(pcm, rate),
    );
  }

  start(frame: AudioFrame): void {
    this.segmenter.start(frame);
  }

  push(frame: AudioFrame, probability: number, rawSilenceMs: number): void {
    this.segmenter.inference(frame, probability, rawSilenceMs);
  }

  async finish(frame: AudioFrame): Promise<Recognized | null> {
    this.finished = true;
    const tail = this.segmenter.end(frame);
    if (tail) this.addPiece(tail, frame.sampleRate);
    if (!this.pieces.length) return null;
    return resolveWhisper(this.pieces, [frame], this.config, this.debug);
  }

  cancel(): void {
    this.cancelled = true;
  }

  private addPiece(pcm: Int16Array, sampleRate: number) {
    const audio = pcmToMp3(pcm, sampleRate);
    const result = audio.then((mp3) => transcribeHedged(mp3, undefined, STT_HEDGE_AFTER_MS));
    result.catch(() => undefined); // lỗi được xử lý khi gộp kết quả
    this.pieces.push({ audio, ms: (pcm.length / sampleRate) * 1000, result });
    return result;
  }

  private addSegment(pcm: Int16Array, sampleRate: number): void {
    if (this.cancelled) return;
    const t0 = Date.now();
    const n = this.pieces.length + 1;
    this.addPiece(pcm, sampleRate)
      .then((r) => this.debug(`đoạn ${n} (đang nói): "${r.text}" (${r.language}, ${Date.now() - t0} ms)`))
      .catch(() => undefined);
    void this.showSpokenSoFar();
  }

  /** Phụ đề câu gốc hiện dần trong lúc người ta còn đang nói */
  private async showSpokenSoFar() {
    const snapshot = [...this.pieces];
    const results = await Promise.all(snapshot.map((p) => p.result.catch(() => null)));
    if (this.cancelled || this.finished || snapshot.length !== this.pieces.length) return; // đã có đoạn mới hơn
    const lang = pickLanguage(results, snapshot, this.config);
    if (!lang) return;
    const text = joinText(
      results
        .filter((r): r is Transcription => !!r && toLanguageCode(r.language) === lang && !isLikelyHallucination(r.text))
        .map((r) => r.text),
      lang,
    );
    if (text) this.onPartial(text, lang);
  }
}

/** Ngôn ngữ của câu: ngôn ngữ trong cặp chiếm nhiều thời lượng nhất trong các đoạn */
function pickLanguage(
  results: (Transcription | null)[],
  pieces: { ms: number }[],
  config: TranslationConfig,
): LanguageCode | null {
  const weight = new Map<LanguageCode, number>();
  results.forEach((r, i) => {
    const lang = toLanguageCode(r?.language);
    if (r?.text && lang && (lang === config.languageA || lang === config.languageB)) {
      weight.set(lang, (weight.get(lang) ?? 0) + pieces[i]!.ms);
    }
  });
  let best: LanguageCode | null = null;
  for (const [lang, w] of weight) if (!best || w > weight.get(best)!) best = lang;
  return best;
}

function joinText(parts: string[], lang: LanguageCode): string {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(lang === 'zh' || lang === 'ja' ? '' : ' ');
}

/** Gộp kết quả Whisper các đoạn thành câu hoàn chỉnh, sửa các đoạn nhận nhầm ngôn ngữ hoặc kém tự tin */
async function resolveWhisper(
  pieces: Piece[],
  frames: AudioFrame[],
  config: TranslationConfig,
  debug: Debug,
): Promise<Recognized | null> {
  const results = await Promise.all(pieces.map((p) => p.result));
  const lang = pickLanguage(results, pieces, config);

  // Whisper nhận nhầm ngôn ngữ ở mọi đoạn (vd. tiếng Trung thành tiếng Anh) và tự dịch luôn.
  // Chép lại cả câu theo từng ngôn ngữ trong cặp và lấy bản Whisper tự tin hơn.
  if (!lang) {
    if (results.every((r) => !r.text)) return null;
    const t0 = Date.now();
    const mp3 = await framesToMp3(frames);
    const [a, b] = await Promise.all([
      transcribeHedged(mp3, config.languageA, STT_HEDGE_AFTER_MS),
      transcribeHedged(mp3, config.languageB, STT_HEDGE_AFTER_MS),
    ]);
    const best = a.avgLogprob >= b.avgLogprob ? a : b;
    debug(
      `nhận nhầm "${results.map((r) => r.language).join(',')}", chép lại: ${config.languageA}=${a.avgLogprob.toFixed(2)} ` +
        `${config.languageB}=${b.avgLogprob.toFixed(2)} (${Date.now() - t0} ms)`,
    );
    if (!best.text || isLikelyHallucination(best.text)) return null;
    return { text: best.text, lang: best === a ? config.languageA : config.languageB };
  }

  // Với đoạn ngắn, Whisper đôi khi trả rỗng hoặc bịa thêm chữ (đã gặp: "…tháng sau, đồng chí đã đưa ra một bài hát").
  // Đoạn rỗng hoặc kém tự tin thì chép lại cả câu một lần – chậm hơn một chút nhưng không mất/sai nội dung.
  if (pieces.length > 1 && results.some((r) => !r.text || r.avgLogprob < MIN_SEGMENT_LOGPROB)) {
    debug(`có đoạn rỗng hoặc kém tự tin (${results.map((r) => r.avgLogprob.toFixed(2)).join(', ')}), chép lại cả câu`);
    const whole = await transcribeHedged(await framesToMp3(frames), lang, STT_HEDGE_AFTER_MS);
    if (whole.text && !isLikelyHallucination(whole.text)) return { text: whole.text, lang };
  }

  // Đoạn nào nhận ra ngôn ngữ khác với cả câu thì chép lại theo ngôn ngữ của câu
  const fixed = await Promise.all(
    results.map(async (r, i) => {
      if (!r.text || toLanguageCode(r.language) === lang) return r;
      debug(`đoạn ${i + 1} nhận là "${r.language}", chép lại theo ${lang}`);
      return transcribeHedged(await pieces[i]!.audio, lang, STT_HEDGE_AFTER_MS);
    }),
  );
  const text = joinText(
    fixed.filter((r) => !isLikelyHallucination(r.text)).map((r) => r.text),
    lang,
  );
  return text ? { text, lang } : null;
}
