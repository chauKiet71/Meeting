import {
  DEFAULT_PERMISSIONS,
  PARTICIPANT_ATTR,
  type MemberRole,
  type ParticipantMetadata,
  type RoomMetadata,
  type RoomPermissions,
  type TranslationConfig,
  type ChatTranslationConfig,
} from '@gg-meet/shared';

function safeParse<T>(json: string | undefined): Partial<T> {
  if (!json) return {};
  try {
    const value: unknown = JSON.parse(json);
    return value && typeof value === 'object' ? (value as Partial<T>) : {};
  } catch {
    return {};
  }
}

/** Đọc quyền toàn phòng từ metadata phòng LiveKit (do api ghi) */
export function parseRoomPermissions(metadata: string | undefined): RoomPermissions {
  return { ...DEFAULT_PERMISSIONS, ...safeParse<RoomMetadata>(metadata).permissions };
}

export function parseRoomLocked(metadata: string | undefined): boolean {
  return safeParse<RoomMetadata>(metadata).locked === true;
}

/** Cấu hình AI phiên dịch đang chạy, null nếu đang tắt */
export function parseTranslation(metadata: string | undefined): TranslationConfig | null {
  return safeParse<RoomMetadata>(metadata).translation ?? null;
}

/** AI phiên dịch bị dừng vì chủ phòng hết thời gian dùng */
export function parseTranslationPaused(metadata: string | undefined): boolean {
  return safeParse<RoomMetadata>(metadata).translationPaused === true;
}

/** Cấu hình dịch tin nhắn chat, null nếu đang tắt */
export function parseChatTranslation(metadata: string | undefined): ChatTranslationConfig | null {
  return safeParse<RoomMetadata>(metadata).chatTranslation ?? null;
}

type Attributes = Readonly<Record<string, string>> | undefined;

/** Thời điểm giơ tay (ms) hoặc null nếu không giơ tay */
export function handRaisedAt(attributes: Attributes): number | null {
  const value = Number(attributes?.[PARTICIPANT_ATTR.hand]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Được chủ phòng cho phát biểu */
export function isSpeaker(attributes: Attributes): boolean {
  return attributes?.[PARTICIPANT_ATTR.speaker] === '1';
}

/** Đọc vai trò từ metadata participant LiveKit (do api ghi vào token) */
export function parseRole(metadata: string | undefined): MemberRole {
  return safeParse<ParticipantMetadata>(metadata).role ?? 'MEMBER';
}
