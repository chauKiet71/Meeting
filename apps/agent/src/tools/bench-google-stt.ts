/**
 * Thử Google Cloud Speech-to-Text theo luồng (gRPC hai chiều) so với Whisper (DeepInfra) đang dùng.
 *
 *   pnpm --filter @gg-meet/agent bench:google-stt [lọc-theo-tên ...]
 *
 * Mô phỏng đúng như trong phòng họp:
 * - Âm thanh gửi lên Google theo nhịp thời gian thật, mỗi mảnh 100 ms, ngay trong lúc "đang nói".
 * - Sau câu nói có 0,5 giây im lặng (agent cần chừng đó để biết đã nói xong) rồi mới đóng luồng.
 * - Đo từ lúc "biết đã nói xong" tới lúc có chữ chốt. Whisper bắt đầu gửi file đúng lúc đó.
 *
 * Cần bật Cloud Speech-to-Text API trong project của service account (GOOGLE_APPLICATION_CREDENTIALS).
 */
import speech from '@google-cloud/speech';
import { AudioFrame } from '@livekit/rtc-node';
import type { LanguageCode } from '@gg-meet/shared';
import { readFileSync } from 'node:fs';
import { framesToMp3, resample } from '../audio.js';
import { loadConfig } from '../config.js';
import { keepConnectionsAlive } from '../network.js';
import { googleTts, transcribe } from '../providers.js';

const RATE = 16_000;
const CHUNK_MS = 100;
const END_SILENCE_MS = 500;
const RUNS = 2;

const SAMPLES: [LanguageCode, string, string, string][] = [
  ['vi', 'vi-VN', 'vi-VN-Neural2-D', 'Chào mọi người, tuần sau chúng ta bắt đầu thử nghiệm lô mẫu đầu tiên.'],
  ['vi', 'vi-VN', 'vi-VN-Neural2-A', 'Anh gửi giúp em báo giá mã sản phẩm AB-305 trước thứ Sáu nhé.'],
  ['zh', 'cmn-CN', 'cmn-CN-Wavenet-B', '没问题，周四就可以把测试报告发给你们，价格是每件三十五元。'],
  ['zh', 'cmn-CN', 'cmn-CN-Wavenet-A', '我们下个月要订两千件，交货时间能不能提前一周？'],
];

type OnData = (text: string, isFinal: boolean, language?: string) => void;
type StreamResponse = {
  results?: { alternatives?: { transcript?: string }[]; isFinal?: boolean; languageCode?: string }[];
};

interface StreamResult {
  text: string;
  language?: string;
  /** Từ lúc bắt đầu nói tới chữ tạm đầu tiên */
  firstInterimMs?: number;
  /** Từ lúc biết đã nói xong (sau 0,5 giây im lặng) tới chữ chốt cuối cùng */
  finalAfterEndMs: number;
}

interface OpenStream {
  write(pcm: Buffer): void;
  end(): void;
  onData(cb: OnData): void;
  done: Promise<void>;
}

interface GoogleSetup {
  name: string;
  open(): OpenStream;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Bọc luồng gRPC: gửi cấu hình trước, rồi từng mảnh âm thanh */
function wrap(stream: NodeJS.ReadWriteStream, config: object, audioMessage: (pcm: Buffer) => object): OpenStream {
  let cb: OnData = () => {};
  const done = new Promise<void>((resolve, reject) => {
    stream.on('data', (res: StreamResponse) => {
      for (const r of res.results ?? []) cb(r.alternatives?.[0]?.transcript ?? '', !!r.isFinal, r.languageCode);
    });
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  done.catch(() => undefined); // lỗi được báo khi await `done`, tránh dừng cả chương trình
  stream.write(config as never);
  return {
    write: (pcm) => stream.write(audioMessage(pcm) as never),
    end: () => stream.end(),
    onData: (f) => (cb = f),
    done,
  };
}

/** Speech v2 (Chirp...) tại một vùng */
function v2Setup(name: string, projectId: string, location: string, model: string, languageCodes: string[]): GoogleSetup {
  const client = new speech.v2.SpeechClient({ apiEndpoint: `${location}-speech.googleapis.com` });
  return {
    name,
    open: () =>
      wrap(
        client._streamingRecognize() as unknown as NodeJS.ReadWriteStream,
        {
          recognizer: `projects/${projectId}/locations/${location}/recognizers/_`,
          streamingConfig: {
            config: {
              explicitDecodingConfig: { encoding: 'LINEAR16', sampleRateHertz: RATE, audioChannelCount: 1 },
              languageCodes,
              model,
              features: { enableAutomaticPunctuation: true },
            },
            streamingFeatures: { interimResults: true },
          },
        },
        (pcm) => ({ audio: pcm }),
      ),
  };
}

/** Speech v1p1beta1: một ngôn ngữ chính + ngôn ngữ thay thế để tự nhận diện */
function v1Setup(name: string, model: string, languageCode: string, alternatives: string[]): GoogleSetup {
  const client = new speech.v1p1beta1.SpeechClient();
  return {
    name,
    open: () =>
      wrap(
        client._streamingRecognize() as unknown as NodeJS.ReadWriteStream,
        {
          streamingConfig: {
            config: {
              encoding: 'LINEAR16',
              sampleRateHertz: RATE,
              languageCode,
              alternativeLanguageCodes: alternatives,
              model,
              enableAutomaticPunctuation: true,
            },
            interimResults: true,
          },
        },
        (pcm) => ({ audioContent: pcm }),
      ),
  };
}

async function runStream(setup: GoogleSetup, pcm: Int16Array): Promise<StreamResult> {
  const s = setup.open();
  const finals: string[] = [];
  let interim = '';
  let language: string | undefined;
  let firstInterimMs: number | undefined;
  let lastFinalAt = 0;
  const startedAt = Date.now();
  s.onData((text, isFinal, lang) => {
    firstInterimMs ??= Date.now() - startedAt;
    if (lang) language = lang;
    if (isFinal) {
      finals.push(text);
      interim = '';
      lastFinalAt = Date.now();
    } else interim = text;
  });

  // Gửi theo nhịp thời gian thật: câu nói rồi 0,5 giây im lặng
  const samplesPerChunk = (RATE * CHUNK_MS) / 1000;
  const withSilence = new Int16Array(pcm.length + (RATE * END_SILENCE_MS) / 1000);
  withSilence.set(pcm);
  for (let i = 0; i < withSilence.length; i += samplesPerChunk) {
    const wait = startedAt + (i / RATE) * 1000 - Date.now();
    if (wait > 0) await sleep(wait);
    const chunk = withSilence.slice(i, i + samplesPerChunk);
    s.write(Buffer.from(chunk.buffer));
  }
  const endAt = Date.now(); // lúc agent biết người nói đã dừng
  s.end();
  await s.done;
  const text = [...finals, interim].join(' ').trim();
  return { text, language, firstInterimMs, finalAfterEndMs: Math.max(lastFinalAt, Date.now()) - endAt };
}

async function main() {
  keepConnectionsAlive();
  const cfg = loadConfig();
  if (!cfg.GOOGLE_APPLICATION_CREDENTIALS) throw new Error('Cần GOOGLE_APPLICATION_CREDENTIALS (service account)');
  process.env.GOOGLE_APPLICATION_CREDENTIALS = cfg.GOOGLE_APPLICATION_CREDENTIALS;
  const projectId = (JSON.parse(readFileSync(cfg.GOOGLE_APPLICATION_CREDENTIALS, 'utf8')) as { project_id: string })
    .project_id;

  const both = ['vi-VN', 'cmn-Hans-CN'];
  const setups: GoogleSetup[] = [
    v1Setup('v1 latest_long, vi + tự nhận zh', 'latest_long', 'vi-VN', ['zh']),
    v1Setup('v1 latest_long, chỉ vi', 'latest_long', 'vi-VN', []),
    v1Setup('v1 latest_short, vi + tự nhận zh', 'latest_short', 'vi-VN', ['zh']),
    v1Setup('v1 default, vi + tự nhận zh', 'default', 'vi-VN', ['zh']),
    v2Setup('v2 chirp_3 (asia-southeast1), vi + zh', projectId, 'asia-southeast1', 'chirp_3', both),
    v2Setup('v2 chirp_2 (asia-southeast1), vi + zh', projectId, 'asia-southeast1', 'chirp_2', both),
    v2Setup('v2 chirp_3 (us), vi + zh', projectId, 'us', 'chirp_3', both),
  ];
  const only = process.argv.slice(2);
  const chosen = only.length ? setups.filter((s) => only.some((o) => s.name.includes(o))) : setups;

  const audios: Int16Array[] = [];
  for (const [, code, voice, text] of SAMPLES) {
    audios.push(resample({ samples: await googleTts(text, code, voice), sampleRate: 24_000 }, RATE));
  }

  console.log('Đo từ lúc agent biết người nói đã dừng (0,5 giây im lặng) tới khi có chữ chốt.\n');

  if (!only.length || only.includes('whisper')) {
    console.log('== Whisper large-v3 (DeepInfra) – đang dùng');
    const mp3s = await Promise.all(audios.map((a) => framesToMp3([new AudioFrame(a, RATE, 1, a.length)])));
    await transcribe(mp3s[0]!).catch(() => undefined); // làm nóng kết nối
    for (let i = 0; i < SAMPLES.length; i++) {
      const times: number[] = [];
      let text = '';
      for (let r = 0; r < RUNS; r++) {
        const t0 = Date.now();
        text = (await transcribe(mp3s[i]!)).text;
        times.push(Date.now() - t0);
      }
      console.log(`  [${SAMPLES[i]![0]}] ${times.map((t) => `${t}ms`).join(' / ')}  ${text}`);
    }
  }

  for (const setup of chosen) {
    console.log(`\n== Google ${setup.name}`);
    try {
      await runStream(setup, audios[0]!.subarray(0, RATE)); // làm nóng kết nối gRPC
    } catch (e) {
      console.log(`  LỖI: ${(e as Error).message.slice(0, 300)}`);
      continue;
    }
    for (let i = 0; i < SAMPLES.length; i++) {
      const [lang, , , original] = SAMPLES[i]!;
      const out: string[] = [];
      let last: StreamResult | null = null;
      for (let r = 0; r < RUNS; r++) {
        try {
          last = await runStream(setup, audios[i]!);
          out.push(`${last.finalAfterEndMs}ms`);
        } catch (e) {
          out.push(`LỖI ${(e as Error).message.slice(0, 160)}`);
        }
      }
      console.log(
        `  [${lang}] ${out.join(' / ')}  lang=${last?.language ?? '?'}  chữ tạm đầu tiên sau ${last?.firstInterimMs ?? '?'}ms kể từ khi bắt đầu nói`,
      );
      console.log(`     gốc: ${original}`);
      console.log(`     chép: ${last?.text ?? ''}`);
    }
  }
}

main().catch((e) => {
  console.error('Lỗi:', e);
  process.exit(1);
});
