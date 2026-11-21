import { useLocalParticipant, useParticipantInfo, useRoomInfo } from '@livekit/components-react';
import type { MemberRole, RoomPermissions } from '@gg-meet/shared';
import type { Participant } from 'livekit-client';
import { useMemo } from 'react';
import { parseRole, parseRoomLocked, parseRoomPermissions } from './metadata';

/** Quyền toàn phòng hiện tại. Tự cập nhật khi chủ phòng đổi quyền */
export function useRoomPermissions(): RoomPermissions {
  const { metadata } = useRoomInfo();
  return useMemo(() => parseRoomPermissions(metadata), [metadata]);
}

/** Phòng đang khóa (người mới không vào được) */
export function useRoomLocked(): boolean {
  const { metadata } = useRoomInfo();
  return useMemo(() => parseRoomLocked(metadata), [metadata]);
}

/** Vai trò của một người trong phòng */
export function useParticipantRole(participant: Participant): MemberRole {
  const { metadata } = useParticipantInfo({ participant });
  return useMemo(() => parseRole(metadata), [metadata]);
}

/** Vai trò của chính mình */
export function useMyRole(): MemberRole {
  const { localParticipant } = useLocalParticipant();
  return useParticipantRole(localParticipant);
}
