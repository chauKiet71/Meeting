import {
  INTERPRETER_AGENT_NAME,
  TRANSLATION_TOPIC,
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
import { audioDurationMs, OUTPUT_SAMPLE_RATE } from './audio.js';
import { ClauseSplitter } from './clauses.js';
import { loadConfig } from './config.js';
import { keepConnectionsAlive, startWarmup } from './network.js';
import { Player } from './player.js';
import { synthesizeStream, translate } from './providers.js';
import { createRecognizer, googleSpeechClient, meetingKeywords, type Recognizer } from './recognizers.js';
import { AsyncQueue, startNow } from './stream.js';

/** Câu ngắn hơn mức này (tiếng ho, "ờ", tiếng gõ phím) thì bỏ qua */
const MIN_SPEECH_MS = 400;
/** Im lặng bao lâu thì coi như nói xong câu */
const END_OF_SPEECH_SILENCE_MS = 500;
/** Gửi phụ đề đang hiện dần tối đa 5 lần/giây (phòng 1000 người, tránh dồn gói tin) */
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

/** Một câu nói, từ lúc bắt đầu nói tới lúc đọc xong bản dịch */
interface Utterance {
  recognizer: Recognizer;
  /** Nói xong: chốt chữ → dịch → phụ đề → đọc */
  finish(frame: AudioFrame): void;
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
    const sttProvider = loadConfig().STT_PROVIDER;
    log(`vào phòng ${room.name}, cặp ${translation.languageA} ↔ ${translation.languageB}, nhận giọng: ${sttProvider}`);
    const stopWarmup = startWarmup();
    ctx.addShutdownCallback(async () => stopWarmup());
    // Mở sẵn kết nối gRPC tới Google để câu đầu tiên không phải chờ bắt tay
    if (sttProvider === 'google') void googleSpeechClient().initialize().catch((e) => log('không mở được Google Speech', e));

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
      const consume = (async () => {
        for await (const ev of speech) {
          const frame = ev.frames[0];
          if (ev.type === VADEventType.START_OF_SPEECH) {
            debug(`${participant.identity} bắt đầu nói`);
            current?.cancel();
            current = startUtterance(participant);
            if (current && frame) current.recognizer.start(frame);
          } else if (ev.type === VADEventType.INFERENCE_DONE) {
            if (current && frame) current.recognizer.push(frame, ev.probability, ev.rawAccumulatedSilence);
          } else if (ev.type === VADEventType.END_OF_SPEECH) {
            const utterance = current;
            current = null;
            if (!utterance || !frame) continue;
            // Không dựa vào ev.speechDuration: ở @livekit/agents 1.x giá trị này bằng 0 ở sự kiện END_OF_SPEECH.
            // Tính thời lượng từ chính dữ liệu âm thanh.
            const durationMs = audioDurationMs(ev.frames);
            debug(`${participant.identity} nói xong: ${Math.round(durationMs)} ms`);
            if (durationMs < MIN_SPEECH_MS) utterance.cancel();
            else utterance.finish(frame);
          }
        }
      })();
      for await (const frame of audio) speech.pushFrame(frame);
      speech.close();
      (current as Utterance | null)?.cancel(); // người rời phòng giữa câu
      await consume.catch(() => undefined);
    }

    function publishLine(line: TranslationLine) {
      return room.localParticipant!.publishData(encoder.encode(JSON.stringify(line)), {
        reliable: true,
        topic: TRANSLATION_TOPIC,
      });
    }

    // ---------- Một câu nói: nhận giọng (ngay khi đang nói) → dịch → phụ đề → đọc ----------

    function startUtterance(participant: RemoteParticipant): Utterance | null {
      const config = translation;
      if (!config) return null;
      let finished = false;
      let cancelled = false;
      let lastPartialAt = 0;
      const line: TranslationLine = {
        id: randomUUID(),
        final: false,
        speakerId: participant.identity,
        speakerName: participant.name || participant.identity,
        sourceLang: config.languageA,
        targetLang: config.languageB,
        sourceText: '',
        translatedText: '',
        createdAt: new Date().toISOString(),
      };
      const targetOf = (lang: TranslationLine['sourceLang']) =>
        lang === config.languageA ? config.languageB : config.languageA;

      // Phụ đề câu gốc hiện dần trong lúc người ta còn đang nói
      const recognizer = createRecognizer(
        config,
        (text, lang) => {
          if (finished || cancelled || text === line.sourceText) return;
          if (Date.now() - lastPartialAt < PARTIAL_EVERY_MS) return;
          lastPartialAt = Date.now();
          line.sourceLang = lang;
          line.targetLang = targetOf(lang);
          line.sourceText = text;
          void publishLine({ ...line }).catch((e) => log('lỗi gửi phụ đề tạm', e));
        },
        debug,
      );

      return {
        recognizer,

        cancel() {
          cancelled = true;
          recognizer.cancel();
        },

        finish(frame) {
          if (cancelled) return;
          finished = true;
          const endedAt = Date.now();

          // Các cụm âm thanh của câu này. Xếp hàng phát NGAY (dù chưa có cụm nào)
          // để câu nào nói xong trước thì đọc trước.
          const clauses = new AsyncQueue<AsyncIterable<Int16Array>>();
          player.enqueue(clauses, () => debug(`thời gian: tiếng đầu tiên phát sau ${Date.now() - endedAt} ms`));

          void (async (): Promise<void> => {
            const recognized = await recognizer.finish(frame);
            const sttMs = Date.now() - endedAt;
            if (!recognized) return;
            const { text, lang } = recognized;

            const target = targetOf(lang);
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
            }, meetingKeywords(config));
            const translateMs = Date.now() - t0;
            if (!translated) return;
            splitter?.finish(translated);
            line.translatedText = translated;
            line.final = true;
            await publishLine(line);
            debug(`thời gian: câu gốc hiện sau ${firstSubtitleMs} ms, chữ dịch đầu tiên sau ${firstTokenMs} ms`);
            debug(`thời gian: nhận giọng (tính từ lúc nói xong) ${sttMs} ms, dịch ${translateMs} ms`);

            const latencyMs = Date.now() - endedAt;
            log(`${lang}→${target} (${latencyMs} ms): ${text} ⇒ ${translated}`);
          })()
            .catch((e: unknown) => log('lỗi xử lý câu nói', e))
            // Luôn đóng hàng đợi để player chuyển sang câu tiếp theo (kể cả khi lỗi hoặc không đọc to)
            .finally(() => clauses.end());
        },
      };
    }
  },
});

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
