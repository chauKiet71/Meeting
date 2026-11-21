import type { ApiClient } from '@gg-meet/api-client';
import { isPrivileged } from '@gg-meet/shared';
import { useLocalParticipant, useTrackToggle, useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMyRole, useRoomPermissions } from './use-room-permissions';

/**
 * Chia sẻ màn hình, mỗi lúc chỉ một người.
 * Bật: xin lượt qua api (server cấp quyền phát màn hình nếu chưa ai chia sẻ) rồi mới mở hộp chọn màn hình.
 * Tắt (kể cả khi bấm "Dừng chia sẻ" của trình duyệt): trả lượt cho người khác.
 */
export function useScreenShare(api: ApiClient, roomCode: string) {
  const { localParticipant } = useLocalParticipant();
  const { enabled, toggle } = useTrackToggle({ source: Track.Source.ScreenShare });
  const role = useMyRole();
  const permissions = useRoomPermissions();
  const [pending, setPending] = useState(false);

  const shares = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });
  const other = shares.find((t) => !t.participant.isLocal)?.participant;
  /** Tên người khác đang chia sẻ, null nếu không có ai */
  const sharerName = other ? other.name || other.identity : null;
  const allowed = isPrivileged(role) || permissions.allowScreenShare;

  const release = useCallback(() => api.rooms.screenShare(roomCode, false).catch(() => undefined), [api, roomCode]);

  // Đang chia sẻ rồi ngừng (nút trên thanh điều khiển hoặc nút của trình duyệt) thì trả lượt
  const wasEnabled = useRef(false);
  useEffect(() => {
    if (wasEnabled.current && !enabled) void release();
    wasEnabled.current = enabled;
  }, [enabled, release]);

  /** Lỗi ném ra có message để báo cho người dùng (ví dụ "Nam đang chia sẻ màn hình") */
  const toggleShare = useCallback(async () => {
    if (enabled) {
      await toggle(false);
      return;
    }
    setPending(true);
    try {
      await api.rooms.screenShare(roomCode, true);
      try {
        await toggle(true);
      } finally {
        // Huỷ hộp chọn màn hình hoặc trình duyệt từ chối: trả lượt ngay
        if (!localParticipant.isScreenShareEnabled) await release();
      }
    } finally {
      setPending(false);
    }
  }, [enabled, toggle, api, roomCode, localParticipant, release]);

  return { enabled, pending, allowed, sharerName, toggle: toggleShare };
}
