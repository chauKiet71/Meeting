import { AudioFrame, type AudioSource } from '@livekit/rtc-node';
import { OUTPUT_SAMPLE_RATE } from './audio.js';

const FRAME_SAMPLES = OUTPUT_SAMPLE_RATE / 100; // 10 ms

/** Một câu nói = chuỗi các cụm; mỗi cụm = luồng âm thanh đang được tạo dần */
export type SpokenUtterance = AsyncIterable<AsyncIterable<Int16Array>>;

/**
 * Phát giọng dịch theo luồng:
 * - Câu nào kết thúc trước thì đọc trước, không bao giờ đọc chồng lên nhau.
 * - Trong một câu: cụm nào có âm thanh là phát ngay, không chờ cả câu tạo xong.
 * - Các mảnh âm thanh được nối liền mạch (không chèn khoảng lặng giữa các mảnh).
 */
export class Player {
  private chain: Promise<void> = Promise.resolve();
  /** Mẫu âm thanh còn dư chưa đủ một khung 10 ms */
  private carry = new Int16Array(0);

  constructor(
    private readonly source: AudioSource,
    private readonly onError: (e: unknown) => void,
  ) {}

  /** Xếp hàng một câu. `onStart` được gọi khi tiếng đầu tiên của câu bắt đầu phát */
  enqueue(utterance: SpokenUtterance, onStart?: () => void): void {
    this.chain = this.chain.then(async () => {
      let started = false;
      try {
        for await (const clause of utterance) {
          for await (const pcm of clause) {
            if (!started && pcm.length) {
              started = true;
              onStart?.();
            }
            await this.write(pcm);
          }
        }
      } catch (e) {
        this.onError(e);
      }
      await this.flush();
    });
  }

  private async write(pcm: Int16Array): Promise<void> {
    let samples = pcm;
    if (this.carry.length) {
      samples = new Int16Array(this.carry.length + pcm.length);
      samples.set(this.carry);
      samples.set(pcm, this.carry.length);
    }
    let i = 0;
    for (; i + FRAME_SAMPLES <= samples.length; i += FRAME_SAMPLES) {
      await this.source.captureFrame(
        new AudioFrame(samples.slice(i, i + FRAME_SAMPLES), OUTPUT_SAMPLE_RATE, 1, FRAME_SAMPLES),
      );
    }
    this.carry = samples.slice(i);
  }

  /** Phát nốt phần dư (đệm 0 cho đủ khung) và chờ phát xong */
  private async flush(): Promise<void> {
    if (this.carry.length) {
      const last = new Int16Array(FRAME_SAMPLES);
      last.set(this.carry);
      this.carry = new Int16Array(0);
      await this.source.captureFrame(new AudioFrame(last, OUTPUT_SAMPLE_RATE, 1, FRAME_SAMPLES));
    }
    await this.source.waitForPlayout();
  }
}
