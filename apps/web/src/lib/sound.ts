/**
 * Âm "ting" ngắn, tạo bằng Web Audio (không cần file âm thanh).
 * Trình duyệt chỉ cho phát sau khi người dùng đã tương tác với trang; nếu chưa được thì bỏ qua.
 */
let ctx: AudioContext | null = null;

export function playTing(): void {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.25, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    // Hai nốt gần nhau (A6 + E7) cho tiếng chuông trong trẻo
    for (const freq of [1760, 2637]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + 0.9);
    }
  } catch {
    // không phát được âm thanh thì thôi, đã có thông báo chữ
  }
}
