/**
 * So sánh các mô hình nhận giọng nói trên DeepInfra: tốc độ, ngôn ngữ nhận ra, chữ chép được.
 *
 *   pnpm --filter @gg-meet/agent bench:stt [mô-hình ...]
 *
 * Giọng thử tạo bằng Google TTS bản xứ (Việt, Trung) để giống người thật hơn giọng Inworld.
 */
import { AudioFrame } from '@livekit/rtc-node';
import type { LanguageCode } from '@gg-meet/shared';
import { framesToMp3, resample } from '../audio.js';
import { keepConnectionsAlive } from '../network.js';
import { googleTts, transcribe } from '../providers.js';

const SAMPLES: [LanguageCode, string, string, string][] = [
  ['vi', 'vi-VN', 'vi-VN-Neural2-D', 'Chào mọi người, tuần sau chúng ta bắt đầu thử nghiệm lô mẫu đầu tiên.'],
  ['vi', 'vi-VN', 'vi-VN-Neural2-A', 'Anh gửi giúp em báo giá mã sản phẩm AB-305 trước thứ Sáu nhé.'],
  ['zh', 'cmn-CN', 'cmn-CN-Wavenet-B', '没问题，周四就可以把测试报告发给你们，价格是每件三十五元。'],
  ['zh', 'cmn-CN', 'cmn-CN-Wavenet-A', '我们下个月要订两千件，交货时间能不能提前一周？'],
];
const DEFAULT_MODELS = [
  'openai/whisper-large-v3',
  'openai/whisper-large-v3-turbo',
  'Qwen/Qwen3-ASR-1.7B',
  'Qwen/Qwen3-ASR-0.6B',
  'nvidia/Nemotron-3.5-ASR-Streaming-Multilingual-0.6b',
  'mistralai/Voxtral-Mini-3B-2507',
];
const RUNS = 2;

async function main() {
  keepConnectionsAlive();
  const models = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_MODELS;

  const audios: Buffer[] = [];
  for (const [, code, voice, text] of SAMPLES) {
    const pcm24 = await googleTts(text, code, voice);
    const pcm = resample({ samples: pcm24, sampleRate: 24_000 }, 16_000);
    audios.push(await framesToMp3([new AudioFrame(pcm, 16_000, 1, pcm.length)]));
  }

  for (const model of models) {
    console.log(`\n== ${model}`);
    // Làm nóng kết nối/mô hình, không tính giờ
    await transcribe(audios[0]!, undefined, { model }).catch((e: Error) => console.log('  lỗi:', e.message.slice(0, 200)));
    for (let i = 0; i < SAMPLES.length; i++) {
      const [lang, , , text] = SAMPLES[i]!;
      const times: number[] = [];
      let last = '';
      let detected: string | undefined;
      for (let r = 0; r < RUNS; r++) {
        const t0 = Date.now();
        try {
          const res = await transcribe(audios[i]!, undefined, { model });
          times.push(Date.now() - t0);
          last = res.text;
          detected = res.language;
        } catch (e) {
          last = `LỖI ${(e as Error).message.slice(0, 120)}`;
        }
      }
      console.log(`  [${lang}] ${times.map((t) => `${t}ms`).join(' / ')}  lang=${detected ?? '?'}`);
      console.log(`     gốc: ${text}`);
      console.log(`     chép: ${last}`);
    }
  }
}

main().catch((e) => {
  console.error('Lỗi:', e);
  process.exit(1);
});
