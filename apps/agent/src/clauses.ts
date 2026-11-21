import type { LanguageCode } from '@gg-meet/shared';

/** Dấu câu toàn khổ (Trung/Nhật): cắt ngay khi gặp */
const FULL_WIDTH = new Set(['，', '。', '！', '？', '；', '：', '、']);
/** Dấu câu thường: chỉ cắt khi theo sau là khoảng trắng (tránh cắt số thập phân "3.5", "1,000") */
const HALF_WIDTH = new Set([',', '.', '!', '?', ';', ':']);

/** Cụm ngắn hơn mức này thì gộp với cụm sau: đọc quá vụn nghe giật cục */
const MIN_CHARS: Record<LanguageCode, number> = { vi: 12, en: 12, zh: 4, ja: 4 };

/**
 * Chia bản dịch đang stream thành từng cụm để đọc ngay, không chờ dịch xong cả câu.
 * Gọi `update` mỗi khi bản dịch dài thêm, `finish` khi dịch xong.
 */
export class ClauseSplitter {
  private emitted = 0;

  constructor(
    private readonly lang: LanguageCode,
    private readonly emit: (clause: string) => void,
  ) {}

  update(text: string): void {
    for (;;) {
      const rest = text.slice(this.emitted);
      const cut = this.findCut(rest);
      if (cut === -1) return;
      const clause = rest.slice(0, cut).trim();
      this.emitted += cut;
      if (clause) this.emit(clause);
    }
  }

  /** Đọc nốt phần còn lại sau khi dịch xong */
  finish(fullText: string): void {
    const rest = fullText.slice(this.emitted).trim();
    this.emitted = fullText.length;
    if (rest) this.emit(rest);
  }

  /** Vị trí cắt (sau dấu câu) của cụm đầu tiên đủ dài, -1 nếu chưa có */
  private findCut(rest: string): number {
    const min = MIN_CHARS[this.lang];
    for (let i = 0; i < rest.length; i++) {
      const ch = rest[i]!;
      if (i + 1 < min) continue;
      if (FULL_WIDTH.has(ch)) return i + 1;
      if (HALF_WIDTH.has(ch)) {
        const next = rest[i + 1];
        if (next === undefined) return -1; // chưa biết ký tự sau – chờ thêm
        if (/\s/.test(next)) return i + 1;
      }
    }
    return -1;
  }
}
