import {
  INTERPRETER_AGENT_NAME,
  TRANSLATION_TOPIC,
  type LanguageCode,
  type RoomMetadata,
  type TranslationConfig,
  type TranslationLine,
} from '@gg-meet/shared';
import {
  AutoSubscribe,
  cli,
  defineAgent,
  ServerOptions,
  VADEventType,
  type JobContext,
  type JobProcess,
  type VAD,
} from '@livekit/agents';
import * as silero from '@livekit/agents-plugin-silero';
import {
  AudioSource,
  AudioStream,
  LocalAudioTrack,
  ParticipantKind,
  RoomEvent,
  TrackKind,
  TrackPublishOptions,
  TrackSource,
  type AudioFrame,
  type RemoteParticipant,
  type RemoteTrack,
  type RemoteTrackPublication,
} from '@livekit/rtc-node';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { audioDurationMs, framesToMp3, OUTPUT_SAMPLE_RATE, pcmToMp3 } from './audio.js';
import { ClauseSplitter } from './clauses.js';
import { loadConfig } from './config.js';
import { isLikelyHallucination, toLanguageCode } from './languages.js';
import { keepConnectionsAlive, startWarmup } from './network.js';
import { Player } from './player.js';
import {
  saveTranscript,
  synthesizeStream,
  transcribeHedged,
  translate,
  type Transcription,
} from './providers.js';
import { SpeechSegmenter } from './speech.js';
import { AsyncQueue, startNow } from './stream.js';

/** Câu ngắn hơn mức này (tiếng ho, "ờ", tiếng gõ phím) thì bỏ qua */
const MIN_SPEECH_MS = 400;
/** Im lặng bao lâu thì coi như nói xong câu */
const END_OF_SPEECH_SILENCE_MS = 500;
/** Câu đang nói dài hơn mức này thì cắt ra chép trước tại chỗ ngắt hơi */
const MIN_SEGMENT_MS = 3000;
/** Ngắt hơi bao lâu thì được cắt đoạn (phải ngắn hơn END_OF_SPEECH_SILENCE_MS) */
const SEGMENT_PAUSE_MS = 200;
/** Chép lời chưa xong sau mức này thì gửi thêm một yêu cầu dự phòng */
const STT_HEDGE_AFTER_MS = 1500;
/** Whisper tự tin dưới mức này (log xác suất) thì coi đoạn đó có thể bị bịa chữ. Đo được: đúng -0,05…-0,3, bịa ~-0,75 */
const MIN_SEGMENT_LOGPROB = -0.5;
/** Gửi bản dịch đang hiện dần tối đa 5 lần/giây (phòng 1000 người, tránh dồn gói tin) */
const PARTIAL_EVERY_MS = 200;

keepConnectionsAlive();
const encoder = new TextEncoder();
const log = (...args: unknown[]) => console.log('[phiên dịch]', ...args);
/** Log chi tiết, bật bằng INTERPRETER_DEBUG=1 */
const debug = (...args: unknown[]) => {
  if (process.env.INTERPRETER_DEBUG) console.log('[phiên dịch:debug]', ...args);
};

function readTranslation(metadata: string | undefined): TranslationConfig | null {
  try {
    return (JSON.parse(metadata || '{}') as Partial<RoomMetadata>).translation ?? null;
  } catch {
    return null;
  }
}

type UserData = { vad: VAD };

/** Một đoạn của câu nói, được chép lời ngay khi cắt ra */
interface Piece {
  audio: Promise<Buffer>;
  ms: number;
  result: Promise<Transcription>;
}

interface Utterance {
  /** Đoạn cắt ra trong lúc người ta còn đang nói */
  addSegment(pcm: Int16Array, sampleRate: number): void;
  /** Nói xong: `tail` là phần chưa chép (null nếu chỉ còn im lặng) */
  finish(tail: Int16Array | null, sampleRate: number, frames: AudioFrame[]): void;
  cancel(): void;
}

export default defineAgent<UserData>({
  prewarm: async (proc: JobProcess<UserData>) => {
    loadConfig(); // báo lỗi sớm nếu thiếu key
    proc.userData.vad = await silero.VAD.load({ minSilenceDuration: END_OF_SPEECH_SILENCE_MS, minSpeechDuration: 100 });
  },

  entry: async (ctx: JobContext<UserData>) => {
    const vad = ctx.proc.userData.vad;
    await ctx.connect(undefined, AutoSubscribe.AUDIO_ONLY);
    const room = ctx.room;

    let translation = readTranslation(room.metadata);
    if (!translation) {
      ctx.shutdown('Phiên dịch đang tắt');
      return;
    }
    log(`vào phòng ${room.name}, cặp ${translation.languageA} ↔ ${translation.languageB}`);
    const stopWarmup = startWarmup();
    ctx.addShutdownCallback(async () => stopWarmup());

    room.on(RoomEvent.RoomMetadataChanged, (metadata: string) => {
      translation = readTranslation(metadata);
      if (!translation) {
        log('chủ phòng đã tắt phiên dịch, rời phòng');
        ctx.shutdown('Chủ phòng tắt phiên dịch');
      } else {
        log(`cấu hình mới: ${translation.languageA} ↔ ${translation.languageB}, đọc to: ${translation.voice}`);
      }
    });

    // Track âm thanh của AI để đọc bản dịch
    const source = new AudioSource(OUTPUT_SAMPLE_RATE, 1);
    const voiceTrack = LocalAudioTrack.createAudioTrack('ai-interpreter', source);
    await room.localParticipant!.publishTrack(
      voiceTrack,
      new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }),
    );
    const player = new Player(source, (e) => log('lỗi phát giọng đọc', e));

    // ---------- Nghe từng người (mỗi người một luồng riêng) ----------

    const listening = new Set<string>();

    const onTrack = (track: RemoteTrack, pub: RemoteTrackPublication, participant: RemoteParticipant) => {
      debug(`track ${participant.identity} kind=${track.kind} source=${pub.source} pkind=${participant.kind}`);
      if (track.kind !== TrackKind.KIND_AUDIO || pub.source !== TrackSource.SOURCE_MICROPHONE) return;
      if (participant.kind === ParticipantKind.AGENT) return; // không nghe chính AI
      const key = track.sid ?? `${participant.identity}-mic`;
      if (listening.has(key)) return;
      listening.add(key);
      void listen(track, participant)
        .catch((e) => log('lỗi khi nghe', participant.identity, e))
        .finally(() => listening.delete(key));
    };

    room.on(RoomEvent.TrackSubscribed, onTrack);
    for (const participant of room.remoteParticipants.values()) {
      for (const pub of participant.trackPublications.values()) {
        if (pub.track) onTrack(pub.track, pub, participant);
      }
    }

    async function listen(track: RemoteTrack, participant: RemoteParticipant) {
      const audio = new AudioStream(track, { sampleRate: 16_000, numChannels: 1 });
      const speech = vad.stream();
      debug(`bắt đầu nghe ${participant.identity}`);

      let current: Utterance | null = null;
      const segmenter = new SpeechSegmenter(
        { minSegmentMs: MIN_SEGMENT_MS, pauseMs: SEGMENT_PAUSE_MS, activation: 0.5, minTailSpeechMs: 200 },
        (pcm, rate) => current?.addSegment(pcm, rate),
      );

      const consume = (async () => {
        for await (const ev of speech) {
          const frame = ev.frames[0];
          if (ev.type === VADEventType.START_OF_SPEECH) {
            debug(`${participant.identity} bắt đầu nói`);
            current = startUtterance(participant);
            if (frame) segmenter.start(frame);
          } else if (ev.type === VADEventType.INFERENCE_DONE) {
            if (frame) segmenter.inference(frame, ev.probability, ev.rawAccumulatedSilence);
          } else if (ev.type === VADEventType.END_OF_SPEECH) {
            const utterance = current;
            current = null;
            if (!utterance || !frame) continue;
            // Không dựa vào ev.speechDuration: ở @livekit/agents 1.x giá trị này bằng 0 ở sự kiện END_OF_SPEECH.
            // Tính thời lượng từ chính dữ liệu âm thanh.
            const durationMs = audioDurationMs(ev.frames);
            const segments = segmenter.segmentCount;
            const tail = segmenter.end(frame);
            debug(`${participant.identity} nói xong: ${Math.round(durationMs)} ms, ${segments} đoạn đã chép trước`);
            if (durationMs < MIN_SPEECH_MS) utterance.cancel();
            else utterance.finish(tail, frame.sampleRate, ev.frames);
          }
        }
      })();
      for await (const frame of audio) speech.pushFrame(frame);
      speech.close();
      await consume.catch(() => undefined);
    }

    function publishLine(line: TranslationLine) {
      return room.localParticipant!.publishData(encoder.encode(JSON.stringify(line)), {
        reliable: true,
        topic: TRANSLATION_TOPIC,
      });
    }

    // ---------- Một câu nói: chép lời từng đoạn (ngay khi đang nói) → dịch → phụ đề → đọc ----------

    function startUtterance(participant: RemoteParticipant): Utterance {
      const config = translation;
      const pieces: Piece[] = [];
      let cancelled = false;
      let finished = false;
      const line: TranslationLine = {
        id: randomUUID(),
        final: false,
        speakerId: participant.identity,
        speakerName: participant.name || participant.identity,
        sourceLang: config?.languageA ?? 'vi',
        targetLang: config?.languageB ?? 'en',
        sourceText: '',
        translatedText: '',
        createdAt: new Date().toISOString(),
      };

      const addPiece = (pcm: Int16Array, sampleRate: number) => {
        const audio = pcmToMp3(pcm, sampleRate);
        const result = audio.then((mp3) => transcribeHedged(mp3, undefined, STT_HEDGE_AFTER_MS));
        result.catch(() => undefined); // lỗi được xử lý khi gộp kết quả
        pieces.push({ audio, ms: (pcm.length / sampleRate) * 1000, result });
        return result;
      };

      /** Phụ đề câu gốc hiện dần trong lúc người ta còn đang nói */
      const showSpokenSoFar = async () => {
        if (!config) return;
        const snapshot = [...pieces];
        const results = await Promise.all(snapshot.map((p) => p.result.catch(() => null)));
        if (cancelled || finished || snapshot.length !== pieces.length) return; // đã có đoạn mới hơn
        const lang = pickLanguage(results, snapshot, config);
        if (!lang) return;
        const text = joinText(
          results
            .filter((r): r is Transcription => !!r && toLanguageCode(r.language) === lang && !isLikelyHallucination(r.text))
            .map((r) => r.text),
          lang,
        );
        if (!text || text === line.sourceText) return;
        line.sourceLang = lang;
        line.targetLang = lang === config.languageA ? config.languageB : config.languageA;
        line.sourceText = text;
        await publishLine({ ...line });
      };

      return {
        addSegment(pcm, sampleRate) {
          if (!config || cancelled) return;
          const t0 = Date.now();
          const n = pieces.length + 1;
          addPiece(pcm, sampleRate)
            .then((r) => debug(`đoạn ${n} (đang nói): "${r.text}" (${r.language}, ${Date.now() - t0} ms)`))
            .catch(() => undefined);
          void showSpokenSoFar().catch((e) => log('lỗi gửi phụ đề tạm', e));
        },

        cancel() {
          cancelled = true;
        },

        finish(tail, sampleRate, frames) {
          if (!config || cancelled) return;
          finished = true;
          const endedAt = Date.now();
          if (tail) addPiece(tail, sampleRate);

          // Các cụm âm thanh của câu này. Xếp hàng phát NGAY (dù chưa có cụm nào)
          // để câu nào nói xong trước thì đọc trước.
          const clauses = new AsyncQueue<AsyncIterable<Int16Array>>();
          player.enqueue(clauses, () => debug(`thời gian: tiếng đầu tiên phát sau ${Date.now() - endedAt} ms`));

          void (async (): Promise<void> => {
            const { text, lang } = await resolveText(pieces, frames, config);
            const sttMs = Date.now() - endedAt;
            if (!text || !lang) return;

            const target = lang === config.languageA ? config.languageB : config.languageA;
            line.sourceLang = lang;
            line.targetLang = target;
            line.sourceText = text;
            // Hiện câu gốc đầy đủ ngay, bản dịch hiện dần sau đó
            await publishLine({ ...line });
            const firstSubtitleMs = Date.now() - endedAt;

            // Đọc theo cụm: bản dịch đang stream vừa có một cụm hoàn chỉnh là đi tạo giọng ngay,
            // song song với việc dịch tiếp và với việc phát cụm trước
            const splitter = config.voice
              ? new ClauseSplitter(target, (clause) =>
                  clauses.push(startNow(synthesizeStream(clause, target), (e) => log('lỗi tạo giọng đọc', e))),
                )
              : null;

            const t0 = Date.now();
            let lastSent = 0;
            let firstTokenMs = 0;
            const translated = await translate(text, lang, target, (partial) => {
              firstTokenMs ||= Date.now() - t0;
              splitter?.update(partial);
              if (Date.now() - lastSent < PARTIAL_EVERY_MS) return;
              lastSent = Date.now();
              void publishLine({ ...line, translatedText: partial });
            });
            const translateMs = Date.now() - t0;
            if (!translated) return;
            splitter?.finish(translated);
            line.translatedText = translated;
            line.final = true;
            await publishLine(line);
            debug(`thời gian: câu gốc hiện sau ${firstSubtitleMs} ms, chữ dịch đầu tiên sau ${firstTokenMs} ms`);
            debug(
              `thời gian: nhận giọng (tính từ lúc nói xong) ${sttMs} ms, ${pieces.length} đoạn, dịch ${translateMs} ms`,
            );

            const latencyMs = Date.now() - endedAt;
            log(`${lang}→${target} (${latencyMs} ms): ${text} ⇒ ${translated}`);

            void saveTranscript({
              sessionId: config.sessionId,
              speakerId: participant.identity,
              sourceLang: lang,
              targetLang: target,
              sourceText: text,
              translatedText: translated,
              latencyMs,
            }).catch((e) => log('không lưu được biên bản', e));
          })()
            .catch((e: unknown) => log('lỗi xử lý câu nói', e))
            // Luôn đóng hàng đợi để player chuyển sang câu tiếp theo (kể cả khi lỗi hoặc không đọc to)
            .finally(() => clauses.end());
        },
      };
    }
  },
});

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

const joinText = (parts: string[], lang: LanguageCode) =>
  parts
    .map((p) => p.trim())
    .filter(Boolean)
    .join(lang === 'zh' || lang === 'ja' ? '' : ' ');

/** Gộp kết quả các đoạn thành câu hoàn chỉnh, sửa các đoạn bị nhận nhầm ngôn ngữ */
async function resolveText(
  pieces: Piece[],
  frames: AudioFrame[],
  config: TranslationConfig,
): Promise<{ text: string; lang: LanguageCode | null }> {
  const results = await Promise.all(pieces.map((p) => p.result));
  const lang = pickLanguage(results, pieces, config);

  // Whisper nhận nhầm ngôn ngữ ở mọi đoạn (vd. tiếng Trung thành tiếng Anh) và tự dịch luôn.
  // Chép lại cả câu theo từng ngôn ngữ trong cặp và lấy bản Whisper tự tin hơn.
  if (!lang) {
    if (results.every((r) => !r.text)) return { text: '', lang: null };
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
    if (!best.text || isLikelyHallucination(best.text)) return { text: '', lang: null };
    return { text: best.text, lang: best === a ? config.languageA : config.languageB };
  }

  // Với đoạn ngắn, Whisper đôi khi trả rỗng hoặc bịa thêm chữ (đã gặp: "…tháng sau, đồng chí đã đưa ra một bài hát").
  // Đoạn rỗng hoặc kém tự tin thì chép lại cả câu một lần – chậm hơn một chút nhưng không mất/sai nội dung.
  if (pieces.length > 1 && results.some((r) => !r.text || r.avgLogprob < MIN_SEGMENT_LOGPROB)) {
    debug(`có đoạn rỗng hoặc kém tự tin (${results.map((r) => r.avgLogprob.toFixed(2)).join(', ')}), chép lại cả câu theo ${lang}`);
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
  return { text, lang: text ? lang : null };
}

// Kiểm tra key ngay khi khởi động, thiếu là dừng với thông báo rõ ràng.
// Ở chế độ dev thoát với mã 0 để `pnpm dev` (Turborepo) không dừng luôn web và api.
try {
  loadConfig();
} catch (e) {
  console.error((e as Error).message);
  const isDev = process.argv.includes('dev');
  if (isDev) console.error('→ AI phiên dịch tạm tắt. Web và api vẫn chạy bình thường.');
  process.exit(isDev ? 0 : 1);
}

cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: INTERPRETER_AGENT_NAME }));
