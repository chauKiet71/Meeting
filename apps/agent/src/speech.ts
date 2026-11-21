import type { AudioFrame } from '@livekit/rtc-node';

export interface SegmenterOptions {
  /** Đoạn đang nói phải dài ít nhất mức này mới cắt ra chép trước */
  minSegmentMs: number;
  /** Ngắt hơi bao lâu thì được cắt (ngắn hơn thời gian chờ "nói xong") */
  pauseMs: number;
  /** Xác suất có tiếng nói của VAD, trên mức này coi là đang nói */
  activation: number;
  /** Phần cuối có ít tiếng nói hơn mức này (và đã có đoạn trước) thì bỏ, tránh Whisper bịa chữ từ im lặng */
  minTailSpeechMs: number;
}

/**
 * Cắt một câu nói dài thành nhiều đoạn tại các chỗ ngắt hơi, để chép lời từng đoạn
 * NGAY TRONG LÚC người ta còn đang nói. Khi nói xong chỉ còn đoạn cuối phải chép.
 *
 * Dữ liệu lấy từ sự kiện của VAD Silero:
 * - START_OF_SPEECH: toàn bộ âm thanh từ đầu (kể cả 0,5 giây đệm trước)
 * - INFERENCE_DONE: phần âm thanh mới của mỗi bước (~32 ms)
 * - END_OF_SPEECH: toàn bộ câu – bằng đúng START + các INFERENCE_DONE sau nó
 */
export class SpeechSegmenter {
  private chunks: Int16Array[] = [];
  private total = 0;
  private committed = 0;
  private sampleRate = 16_000;
  private active = false;
  private segments = 0;
  /** Thời lượng có tiếng nói kể từ lần cắt gần nhất */
  private speechSinceCut = 0;

  constructor(
    private readonly opts: SegmenterOptions,
    private readonly onSegment: (pcm: Int16Array, sampleRate: number) => void,
  ) {}

  start(frame: AudioFrame): void {
    this.chunks = [new Int16Array(frame.data)];
    this.total = frame.data.length;
    this.committed = 0;
    this.sampleRate = frame.sampleRate;
    this.active = true;
    this.segments = 0;
    this.speechSinceCut = this.ms(this.total);
  }

  /** Gọi với mỗi INFERENCE_DONE */
  inference(frame: AudioFrame, probability: number, rawSilenceMs: number): void {
    if (!this.active || frame.data.length === 0) return;
    this.chunks.push(new Int16Array(frame.data)); // sao chép: VAD có thể dùng lại vùng nhớ
    this.total += frame.data.length;
    if (probability > this.opts.activation) this.speechSinceCut += this.ms(frame.data.length);

    const pending = this.ms(this.total - this.committed);
    if (rawSilenceMs >= this.opts.pauseMs && pending >= this.opts.minSegmentMs) {
      this.onSegment(this.slice(this.committed, this.total), this.sampleRate);
      this.committed = this.total;
      this.segments++;
      this.speechSinceCut = 0;
    }
  }

  /**
   * Gọi với END_OF_SPEECH. Trả về phần cuối chưa chép (null nếu chỉ là im lặng sau đoạn trước).
   * Dùng âm thanh của chính sự kiện END làm chuẩn.
   */
  end(frame: AudioFrame): Int16Array | null {
    this.active = false;
    const all = frame.data;
    const tail = all.subarray(Math.min(this.committed, all.length));
    this.chunks = [];
    if (this.segments > 0 && this.speechSinceCut < this.opts.minTailSpeechMs) return null;
    return tail.length ? new Int16Array(tail) : null;
  }

  /** Số đoạn đã cắt ra trong câu hiện tại */
  get segmentCount(): number {
    return this.segments;
  }

  private ms(samples: number): number {
    return (samples / this.sampleRate) * 1000;
  }

  private slice(from: number, to: number): Int16Array {
    const out = new Int16Array(to - from);
    let pos = 0;
    let o = 0;
    for (const c of this.chunks) {
      const s = Math.max(from - pos, 0);
      const e = Math.min(to - pos, c.length);
      if (e > s) {
        out.set(c.subarray(s, e), o);
        o += e - s;
      }
      pos += c.length;
      if (pos >= to) break;
    }
    return out;
  }
}
