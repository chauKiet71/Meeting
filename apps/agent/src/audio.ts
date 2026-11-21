import type { AudioFrame } from '@livekit/rtc-node';
import { createMp3Encoder, type WasmMediaEncoder } from 'wasm-media-encoders';

/** Bitrate MP3 gửi cho Whisper: 32 kbps đủ rõ cho giọng nói, nhỏ hơn WAV ~8 lần */
const MP3_KBPS = 32;
let mp3Encoder: Promise<WasmMediaEncoder<'audio/mpeg'>> | null = null;

/**
 * Nén các frame (16-bit) thành MP3 để gửi nhận giọng nói.
 * Đường tới DeepInfra xa, file nhỏ hơn 8 lần giúp phần gửi đi nhanh hơn 3–4 lần.
 */
export async function framesToMp3(frames: AudioFrame[]): Promise<Buffer> {
  if (frames.length === 0) return Buffer.alloc(0);
  const { sampleRate, channels } = frames[0]!;
  const total = frames.reduce((n, f) => n + f.data.length, 0);
  const mono = new Int16Array(total / channels);
  let o = 0;
  for (const f of frames) {
    for (let i = 0; i < f.data.length; i += channels) mono[o++] = f.data[i]!;
  }
  return pcmToMp3(mono, sampleRate);
}

/** Nén PCM 16-bit mono thành MP3 */
export async function pcmToMp3(pcm: Int16Array, sampleRate: number): Promise<Buffer> {
  if (pcm.length === 0) return Buffer.alloc(0);
  const mono = new Float32Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) mono[i] = pcm[i]! / 32768;

  const encoder = await (mp3Encoder ??= createMp3Encoder());
  // Các bước dưới đây chạy đồng bộ liền nhau nên dùng chung một encoder là an toàn.
  // Phải sao chép ngay: encode()/finalize() trả về vùng nhớ WebAssembly sẽ bị ghi đè ở lần gọi sau.
  encoder.configure({ sampleRate, channels: 1, bitrate: MP3_KBPS });
  const body = Buffer.from(encoder.encode([mono]));
  const tail = Buffer.from(encoder.finalize());
  return Buffer.concat([body, tail]);
}

/** Sample rate giọng đọc phát vào phòng */
export const OUTPUT_SAMPLE_RATE = 24_000;

/** Tổng thời lượng (ms) của các frame */
export function audioDurationMs(frames: AudioFrame[]): number {
  return frames.reduce((ms, f) => ms + (f.samplesPerChannel / f.sampleRate) * 1000, 0);
}

/** Gộp các frame (16-bit, mono) thành file WAV để gửi cho mô hình nhận giọng nói */
export function framesToWav(frames: AudioFrame[]): Buffer {
  if (frames.length === 0) return Buffer.alloc(0);
  const sampleRate = frames[0]!.sampleRate;
  const channels = frames[0]!.channels;
  const pcm = Buffer.concat(frames.map((f) => Buffer.from(f.data.buffer, f.data.byteOffset, f.data.byteLength)));
  return pcmToWav(pcm, sampleRate, channels);
}

export function pcmToWav(pcm: Buffer, sampleRate: number, channels: number): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // độ dài chunk fmt
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export interface Pcm {
  samples: Int16Array;
  sampleRate: number;
}

/** Đọc WAV 16-bit (bỏ qua các chunk phụ), trộn về mono */
export function parseWav(buf: Buffer): Pcm {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Âm thanh trả về không phải WAV');
  }
  let offset = 12;
  let sampleRate = 0;
  let channels = 1;
  let bits = 16;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    let size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
    } else if (id === 'data') {
      // Một số dịch vụ stream WAV với kích thước data = 0 hoặc 0xFFFFFFFF
      if (size === 0 || body + size > buf.length) size = buf.length - body;
      if (bits !== 16) throw new Error(`WAV ${bits}-bit chưa được hỗ trợ`);
      const raw = new Int16Array(buf.buffer.slice(buf.byteOffset + body, buf.byteOffset + body + size - (size % 2)));
      return { samples: toMono(raw, channels), sampleRate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error('WAV không có dữ liệu âm thanh');
}

function toMono(samples: Int16Array, channels: number): Int16Array {
  if (channels === 1) return samples;
  const out = new Int16Array(Math.floor(samples.length / channels));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += samples[i * channels + c]!;
    out[i] = Math.round(sum / channels);
  }
  return out;
}

/**
 * Giải mã WAV theo luồng: nhận từng mảnh byte, trả về âm thanh ngay khi có.
 * Xử lý được nhiều file WAV nối liền nhau (Inworld trả về 2–13 đoạn, mỗi đoạn có header riêng)
 * mà không phát header thành tiếng "tách".
 */
export class WavStreamDecoder {
  private buf = Buffer.alloc(0);
  /** Số byte âm thanh còn lại của đoạn hiện tại; Infinity = không rõ, đọc tới hết */
  private remaining = 0;
  private sampleRate = 0;
  private channels = 1;

  /** Trả về các mẫu âm thanh mono, đã đổi về `targetRate` */
  push(chunk: Uint8Array, targetRate: number): Int16Array[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : Buffer.from(chunk);
    const out: Int16Array[] = [];
    for (;;) {
      if (this.remaining > 0) {
        const frameBytes = 2 * this.channels;
        let n = Math.min(this.remaining, this.buf.length);
        n -= n % frameBytes;
        if (n === 0) break;
        const raw = new Int16Array(this.buf.buffer.slice(this.buf.byteOffset, this.buf.byteOffset + n));
        out.push(resample({ samples: toMono(raw, this.channels), sampleRate: this.sampleRate }, targetRate));
        this.buf = this.buf.subarray(n);
        this.remaining -= n;
        continue;
      }
      if (!this.readHeader()) break;
    }
    return out;
  }

  /** Đọc header của đoạn WAV tiếp theo. false = chưa đủ byte */
  private readHeader(): boolean {
    if (this.buf.length < 12) return false;
    if (this.buf.toString('ascii', 0, 4) !== 'RIFF') {
      // Không có header (PCM thô): đọc tiếp theo định dạng của đoạn trước
      if (!this.sampleRate) throw new Error('Luồng âm thanh không phải WAV');
      this.remaining = Infinity;
      return true;
    }
    let offset = 12;
    while (offset + 8 <= this.buf.length) {
      const id = this.buf.toString('ascii', offset, offset + 4);
      const size = this.buf.readUInt32LE(offset + 4);
      const body = offset + 8;
      if (id === 'data') {
        this.remaining = size === 0 || size === 0xffffffff ? Infinity : size;
        this.buf = this.buf.subarray(body);
        return true;
      }
      if (body + size > this.buf.length) return false; // chunk chưa về đủ
      if (id === 'fmt ') {
        this.channels = this.buf.readUInt16LE(body + 2);
        this.sampleRate = this.buf.readUInt32LE(body + 4);
        if (this.buf.readUInt16LE(body + 14) !== 16) throw new Error('Chỉ hỗ trợ WAV 16-bit');
      }
      offset = body + size + (size % 2);
    }
    return false;
  }
}

/** Đổi sample rate bằng nội suy tuyến tính (đủ tốt cho giọng nói) */
export function resample({ samples, sampleRate }: Pcm, target: number): Int16Array {
  if (sampleRate === target) return samples;
  const ratio = sampleRate / target;
  const out = new Int16Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const pos = i * ratio;
    const left = Math.floor(pos);
    const right = Math.min(left + 1, samples.length - 1);
    const t = pos - left;
    out[i] = Math.round(samples[left]! * (1 - t) + samples[right]! * t);
  }
  return out;
}
