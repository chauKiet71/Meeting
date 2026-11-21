/** Số người tối đa trong một cuộc họp */
export const MAX_MEETING_MEMBERS = 1000;

/** Tên cookie chứa phiên đăng nhập (httpOnly, do api đặt) */
export const AUTH_COOKIE = 'ggm_token';

/** Topic của LiveKit data packet dùng cho chat */
export const CHAT_TOPIC = 'chat';

/** Topic của LiveKit data packet báo chủ phòng có thay đổi ở phòng chờ (chỉ gửi tới chủ phòng / đồng chủ phòng) */
export const LOBBY_TOPIC = 'lobby';

/** Thời gian tối đa api giữ một request long-poll trạng thái phòng chờ */
export const LOBBY_POLL_TIMEOUT_MS = 25_000;

/** Topic của LiveKit data packet dùng cho phụ đề phiên dịch */
export const TRANSLATION_TOPIC = 'translation';

/** Tên agent AI phiên dịch (LiveKit explicit dispatch) */
export const INTERPRETER_AGENT_NAME = 'interpreter';

/** Header xác thực khi agent gọi api nội bộ */
export const INTERNAL_KEY_HEADER = 'x-internal-key';

/** Mã phòng dạng abc-defg-hij */
export const ROOM_CODE_PATTERN = /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

export const LANGUAGES = {
  vi: { label: 'Tiếng Việt', short: 'Việt' },
  zh: { label: '中文', short: '中文' },
  en: { label: 'English', short: 'English' },
  ja: { label: '日本語', short: '日本語' },
} as const;

export type LanguageCode = keyof typeof LANGUAGES;
export const LANGUAGE_CODES = Object.keys(LANGUAGES) as [LanguageCode, ...LanguageCode[]];

/** Các cặp ngôn ngữ chủ phòng có thể chọn cho AI phiên dịch (giai đoạn 3) */
export const LANGUAGE_PAIRS: ReadonlyArray<readonly [LanguageCode, LanguageCode]> = [
  ['zh', 'vi'],
  ['en', 'vi'],
  ['en', 'zh'],
  ['ja', 'vi'],
];
