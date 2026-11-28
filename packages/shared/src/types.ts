import type { LanguageCode } from './constants';

export type MemberRole = 'HOST' | 'CO_HOST' | 'MEMBER';
export type RoomStatus = 'SCHEDULED' | 'LIVE' | 'ENDED';

export interface RoomPermissions {
  allowMic: boolean;
  allowCamera: boolean;
  allowScreenShare: boolean;
  allowChat: boolean;
}

export const DEFAULT_PERMISSIONS: RoomPermissions = {
  allowMic: true,
  allowCamera: true,
  allowScreenShare: true,
  allowChat: true,
};

/** Chủ phòng và đồng chủ phòng luôn có đủ quyền */
export const isPrivileged = (role: MemberRole | undefined): boolean =>
  role === 'HOST' || role === 'CO_HOST';

/** Quyền toàn hệ thống. ADMIN vào được trang quản trị /admin */
export type UserRole = 'USER' | 'ADMIN';

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
}

// ---------- Trang quản trị (/admin) ----------

export interface AdminStatsDto {
  users: number;
  /** Tài khoản tạo trong 7 ngày gần nhất */
  newUsers7d: number;
  disabledUsers: number;
  admins: number;
  rooms: number;
  liveRooms: number;
  /** Phòng đang bật AI phiên dịch */
  activeTranslations: number;
  /** Tổng số giây AI phiên dịch mọi tài khoản đã dùng */
  translationUsedSec: number;
}

export interface AdminUserDto {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  /** null = đang hoạt động */
  disabledAt: string | null;
  hasPassword: boolean;
  hasGoogle: boolean;
  /** null = không giới hạn */
  translationLimitSec: number | null;
  translationUsedSec: number;
  hostedRooms: number;
  createdAt: string;
}

export interface AdminRoomDto {
  id: string;
  code: string;
  title: string;
  status: RoomStatus;
  hostId: string;
  hostName: string;
  hostEmail: string;
  /** Số người đang kết nối (theo LiveKit). null = không hỏi được LiveKit */
  online: number | null;
  /** Số người từng vào phòng */
  members: number;
  locked: boolean;
  translationActive: boolean;
  createdAt: string;
  startedAt: string | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface RoomDto {
  id: string;
  code: string;
  title: string;
  status: RoomStatus;
  hostId: string;
  hostName: string;
  maxMembers: number;
  permissions: RoomPermissions;
  locked: boolean;
  createdAt: string;
}

export interface JoinRoomResponse {
  status: 'joined';
  room: RoomDto;
  role: MemberRole;
  livekitUrl: string;
  token: string;
}

/**
 * Người chưa từng vào phòng phải chờ chủ phòng duyệt.
 * - waiting: đang chờ
 * - admitted: đã được duyệt, gọi lại /join để lấy token
 * - denied: bị từ chối
 * - ended: cuộc họp đã kết thúc khi đang chờ
 * - none: không có yêu cầu nào (đã huỷ hoặc hết hạn)
 */
export type LobbyStatus = 'waiting' | 'admitted' | 'denied' | 'ended' | 'none';

export interface LobbyWaitingResponse {
  status: 'waiting';
  room: RoomDto;
}

/** Kết quả POST /rooms/:code/join: vào thẳng (có token) hoặc phải chờ duyệt (không có token) */
export type JoinResult = JoinRoomResponse | LobbyWaitingResponse;

export interface LobbyStatusDto {
  status: LobbyStatus;
}

/** Một người đang chờ trong phòng chờ (chỉ chủ phòng / đồng chủ phòng xem được) */
export interface LobbyRequestDto {
  userId: string;
  displayName: string;
  requestedAt: string;
}

export interface ChatMessageDto {
  id: string;
  roomCode: string;
  userId: string;
  displayName: string;
  content: string;
  createdAt: string;
  /** Bản dịch (null nếu không dịch hoặc chưa dịch xong) */
  translation: ChatTranslation | null;
  /** true: server đang dịch tin này, bản dịch sẽ tới qua topic CHAT_TRANSLATION_TOPIC */
  translating?: boolean;
  /** Mã do máy người gửi tạo, để thay tin hiện tạm bằng tin từ server */
  clientId?: string;
  /** Chỉ ở máy người gửi: tin đang gửi, server chưa nhận */
  pending?: boolean;
}

export interface ChatTranslation {
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  text: string;
}

/** Gói tin topic CHAT_TRANSLATION_TOPIC. `translation` null = dịch lỗi */
export interface ChatTranslationEvent {
  messageId: string;
  translation: ChatTranslation | null;
}

/** Cấu hình dịch tin nhắn chat (null = đang tắt) */
export interface ChatTranslationConfig {
  languageA: LanguageCode;
  languageB: LanguageCode;
}

/** JSON lưu trong metadata của phòng LiveKit, mọi client đều đọc được */
/** Cấu hình AI phiên dịch đang chạy trong phòng (null = đang tắt) */
export interface TranslationConfig {
  sessionId: string;
  languageA: LanguageCode;
  languageB: LanguageCode;
  /** AI đọc to bản dịch. Tắt thì chỉ hiện phụ đề */
  voice: boolean;
  /** Từ khoá của buổi họp (mã sản phẩm, tên riêng…): giúp nhận giọng nghe đúng và giữ nguyên khi dịch */
  keywords?: string[];
}

export interface RoomMetadata {
  permissions: RoomPermissions;
  locked: boolean;
  translation: TranslationConfig | null;
  chatTranslation: ChatTranslationConfig | null;
  /** true: AI phiên dịch bị dừng vì chủ phòng đã dùng hết thời gian */
  translationPaused?: boolean;
}

/**
 * Thời gian dùng AI phiên dịch của chủ phòng (GET /rooms/:code/translation/quota).
 * Chỉ chủ phòng / đồng chủ phòng xem được.
 */
export interface TranslationQuotaDto {
  /** null = không giới hạn */
  limitSec: number | null;
  usedSec: number;
  /** Email chủ phòng, chỉ trả về khi người hỏi là chủ phòng (để gửi kèm yêu cầu nâng cấp) */
  hostEmail: string | null;
}

/**
 * Một câu đã dịch, agent phát qua data channel topic TRANSLATION_TOPIC.
 * Cùng một `id` được gửi nhiều lần: lần đầu chỉ có câu gốc, sau đó bản dịch hiện dần,
 * lần cuối có `final: true`. Client thay bản cũ bằng bản mới theo `id`.
 */
export interface TranslationLine {
  id: string;
  /** false: đang dịch (translatedText có thể rỗng hoặc chưa đủ) */
  final: boolean;
  speakerId: string;
  speakerName: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  sourceText: string;
  translatedText: string;
  createdAt: string;
}

/**
 * Attribute của participant LiveKit. Chỉ server ghi (client không có quyền tự sửa),
 * nên thành viên không thể tự cấp quyền nói cho mình.
 */
export const PARTICIPANT_ATTR = {
  /** Thời điểm giơ tay (ms, dạng chuỗi). Rỗng = không giơ tay */
  hand: 'hand',
  /** "1" = được chủ phòng cho phát biểu */
  speaker: 'speaker',
} as const;

/** JSON lưu trong metadata của từng participant LiveKit */
export interface ParticipantMetadata {
  role: MemberRole;
}
