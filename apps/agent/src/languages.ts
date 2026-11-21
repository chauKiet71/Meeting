import type { LanguageCode } from '@gg-meet/shared';

/** Tên ngôn ngữ dùng trong prompt dịch */
export const LANGUAGE_NAME: Record<LanguageCode, string> = {
  vi: 'Vietnamese',
  zh: 'Simplified Chinese (Mandarin)',
  en: 'English',
  ja: 'Japanese',
};

/** Whisper trả về tên ("vietnamese") hoặc mã ("vi") tùy cách gọi – quy về mã của dự án */
const WHISPER_TO_CODE: Record<string, LanguageCode> = {
  vi: 'vi',
  vietnamese: 'vi',
  zh: 'zh',
  chinese: 'zh',
  mandarin: 'zh',
  cantonese: 'zh',
  yue: 'zh',
  en: 'en',
  english: 'en',
  ja: 'ja',
  japanese: 'ja',
};

export function toLanguageCode(whisperLanguage: string | undefined): LanguageCode | null {
  if (!whisperLanguage) return null;
  return WHISPER_TO_CODE[whisperLanguage.trim().toLowerCase()] ?? null;
}

/**
 * Câu Whisper hay "bịa" ra khi chỉ có tiếng ồn hoặc im lặng
 * (học từ phụ đề video trên mạng). Gặp thì bỏ qua.
 */
const HALLUCINATIONS = [
  'thank you for watching',
  'thanks for watching',
  'please subscribe',
  'subscribe cho kênh',
  'đăng ký kênh',
  'cảm ơn các bạn đã theo dõi',
  'hẹn gặp lại các bạn',
  'ghiền mì gõ',
  '字幕由',
  '请不吝点赞',
  '订阅 转发',
  '感谢观看',
  'ご視聴ありがとうございました',
  'amara.org',
];

export function isLikelyHallucination(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.length < 2) return true;
  if (/^[\s\p{P}\p{S}]+$/u.test(t)) return true; // chỉ có dấu câu
  return HALLUCINATIONS.some((h) => t.includes(h));
}
