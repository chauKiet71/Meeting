/**
 * Giả lập một người nói trong phòng để thử AI phiên dịch mà không cần mic thật.
 *
 *   pnpm --filter @gg-meet/agent simulate <mã-phòng>
 *
 * Yêu cầu: LiveKit, api và agent đang chạy; chủ phòng đã bật phiên dịch trong phòng đó.
 * Công cụ vào phòng với tên "Người thử", "nói" từng câu (giọng tạo bằng TTS),
 * rồi in ra phụ đề agent gửi về và độ trễ từ lúc nói xong tới lúc có phụ đề.
 */
import { TRANSLATION_TOPIC, type LanguageCode, type TranslationLine } from '@gg-meet/shared';
import {
  AudioFrame,
  AudioSource,
  AudioStream,
  LocalAudioTrack,
  ParticipantKind,
  Room,
  RoomEvent,
  TrackKind,
  TrackPublishOptions,
  TrackSource,
} from '@livekit/rtc-node';
import { AccessToken } from 'livekit-server-sdk';
import { OUTPUT_SAMPLE_RATE } from '../audio.js';
import { loadConfig } from '../config.js';
import { googleTts } from '../providers.js';

/** [ngôn ngữ, mã giọng Google bản xứ, tên giọng, câu] – câu thứ ba dài, có ngắt hơi, để thử chép từng đoạn */
const SENTENCES: [LanguageCode, string, string, string][] = [
  ['vi', 'vi-VN', 'vi-VN-Neural2-D', 'Chào mọi người, tuần sau chúng ta bắt đầu thử nghiệm lô mẫu đầu tiên.'],
  ['zh', 'cmn-CN', 'cmn-CN-Wavenet-B', '没问题，周四就可以把测试报告发给你们，价格是每件三十五元。'],
  [
    'vi',
    'vi-VN',
    'vi-VN-Neural2-A',
    'Về đơn hàng tháng sau, bên em cần hai nghìn sản phẩm mã AB-305. Nếu được, anh chị cho em xin báo giá trước thứ Sáu. Ngoài ra, bên em muốn giao hàng sớm hơn một tuần so với kế hoạch.',
  ],
];
const FRAME = OUTPUT_SAMPLE_RATE / 100; // 10 ms
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const roomName = process.argv[2];
  if (!roomName) {
    console.error('Cách dùng: pnpm --filter @gg-meet/agent simulate <mã-phòng>');
    process.exit(1);
  }
  const cfg = loadConfig();

  const at = new AccessToken(cfg.LIVEKIT_API_KEY, cfg.LIVEKIT_API_SECRET, {
    identity: 'nguoi-thu',
    name: 'Người thử (giả lập)',
  });
  at.addGrant({ room: roomName, roomJoin: true, canPublish: true, canSubscribe: true });

  const room = new Room();
  // Mỗi câu: lúc câu gốc hiện (gói đầu tiên) và lúc có bản dịch đầy đủ (gói final)
  const received: { line: TranslationLine; firstAt: number; finalAt?: number }[] = [];
  room.on(RoomEvent.DataReceived, (payload: Uint8Array, _p: unknown, _k: unknown, topic?: string) => {
    if (topic !== TRANSLATION_TOPIC) return;
    const line = JSON.parse(new TextDecoder().decode(payload)) as TranslationLine;
    let entry = received.find((r) => r.line.id === line.id);
    if (!entry) received.push((entry = { line, firstAt: Date.now() }));
    entry.line = line;
    if (line.final && !entry.finalAt) {
      entry.finalAt = Date.now();
      console.log(`  ⇢ phụ đề: [${line.sourceLang}→${line.targetLang}] ${line.translatedText}`);
    }
  });

  // Nghe giọng của AI: ghi lại thời điểm tiếng bắt đầu vang lên sau một khoảng im
  const voiceOnsets: number[] = [];
  room.on(RoomEvent.TrackSubscribed, (track, _pub, participant) => {
    if (participant.kind !== ParticipantKind.AGENT || track.kind !== TrackKind.KIND_AUDIO) return;
    void (async () => {
      let silentMs = 1000;
      for await (const frame of new AudioStream(track, { sampleRate: OUTPUT_SAMPLE_RATE, numChannels: 1 })) {
        let sum = 0;
        for (const s of frame.data) sum += s * s;
        const loud = Math.sqrt(sum / frame.data.length) > 300;
        if (loud && silentMs >= 400) voiceOnsets.push(Date.now());
        silentMs = loud ? 0 : silentMs + (frame.samplesPerChannel / frame.sampleRate) * 1000;
      }
    })();
  });

  await room.connect(cfg.LIVEKIT_URL, await at.toJwt(), { autoSubscribe: true, dynacast: false });
  console.log(`Đã vào phòng ${roomName}`);

  const source = new AudioSource(OUTPUT_SAMPLE_RATE, 1);
  const track = LocalAudioTrack.createAudioTrack('mic', source);
  await room.localParticipant!.publishTrack(track, new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }));
  await sleep(2000); // chờ agent nhận track

  const play = async (pcm: Int16Array) => {
    for (let i = 0; i < pcm.length; i += FRAME) {
      const chunk = new Int16Array(FRAME);
      chunk.set(pcm.subarray(i, i + FRAME));
      await source.captureFrame(new AudioFrame(chunk, OUTPUT_SAMPLE_RATE, 1, FRAME));
    }
  };

  const startedAt: number[] = [];
  const spokenAt: number[] = [];
  for (const [lang, code, voice, text] of SENTENCES) {
    const pcm = await googleTts(text, code, voice);
    console.log(`Nói (${lang}): ${text}`);
    startedAt.push(Date.now());
    await play(pcm);
    await source.waitForPlayout();
    spokenAt.push(Date.now());
    await play(new Int16Array(OUTPUT_SAMPLE_RATE * 2)); // 2 giây im lặng để AI biết đã nói xong
  }

  // Một câu dài có thể ra nhiều phụ đề (VAD tách ở chỗ ngắt lâu). Gom theo lúc agent nghe thấy câu bắt đầu.
  const sentenceOf = (r: (typeof received)[number]) => {
    const t = Date.parse(r.line.createdAt);
    let idx = 0;
    startedAt.forEach((s, i) => {
      if (t >= s - 500) idx = i;
    });
    return idx;
  };
  const doneAll = () =>
    SENTENCES.every((_, i) => received.some((r) => sentenceOf(r) === i)) && received.every((r) => r.finalAt);
  const deadline = Date.now() + 30_000;
  while (!doneAll() && Date.now() < deadline) await sleep(250);
  await sleep(10_000); // chờ AI đọc xong để đo giọng

  const sec = (ms: number) => (ms < 0 ? `trước khi nói xong ${(-ms / 1000).toFixed(1)} giây` : `sau ${(ms / 1000).toFixed(1)} giây`);
  console.log('\nKết quả (tính từ lúc nói xong):');
  let lastVoice = 0;
  SENTENCES.forEach(([lang], i) => {
    const lines = received.filter((r) => sentenceOf(r) === i);
    const end = spokenAt[i]!;
    if (!lines.length || lines.some((r) => !r.finalAt)) {
      console.log(`  ${lang}: KHÔNG nhận đủ bản dịch trong 30 giây`);
      return;
    }
    const first = Math.min(...lines.map((r) => r.firstAt));
    const final = Math.max(...lines.map((r) => r.finalAt!));
    // Tiếng AI đầu tiên kể từ khi câu này bắt đầu, chưa được tính cho câu trước
    const voice = voiceOnsets.find((t) => t > startedAt[i]! && t > lastVoice);
    if (voice) lastVoice = voice;
    console.log(
      `  ${lang} (${lines.length} phụ đề): câu gốc hiện ${sec(first - end)}, bản dịch đầy đủ ${sec(final - end)}, ` +
        (voice ? `nghe giọng dịch ${sec(voice - end)}` : 'không nghe thấy giọng dịch'),
    );
  });

  await room.disconnect();
  process.exit(doneAll() ? 0 : 1);
}

main().catch((e) => {
  console.error('Lỗi:', e);
  process.exit(1);
});
