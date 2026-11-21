import { useLocalParticipantPermissions, useTrackToggle } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useCallback } from 'react';

export type MediaKind = 'microphone' | 'camera' | 'screen_share';

type ToggleSource = Parameters<typeof useTrackToggle>[0]['source'];

const SOURCE: Record<MediaKind, ToggleSource> = {
  microphone: Track.Source.Microphone,
  camera: Track.Source.Camera,
  screen_share: Track.Source.ScreenShare,
};

type Permissions = ReturnType<typeof useLocalParticipantPermissions>;

/**
 * Quyền thật do server cấp (nằm trong token và được server cập nhật khi chủ phòng đổi quyền).
 * Danh sách nguồn rỗng nghĩa là được phát mọi nguồn.
 */
export function canPublishSource(permissions: Permissions, source: Track.Source): boolean {
  if (!permissions?.canPublish) return false;
  const allowed = permissions.canPublishSources;
  if (!allowed || allowed.length === 0) return true;
  return allowed.includes(Track.sourceToProto(source));
}

/** Logic bật/tắt mic, camera, chia sẻ màn hình. Không có giao diện, dùng chung web và mobile */
export function useMediaControl(kind: MediaKind) {
  const source = SOURCE[kind];
  const { enabled, pending, toggle } = useTrackToggle({ source });
  const permissions = useLocalParticipantPermissions();
  const allowed = canPublishSource(permissions, source);

  /** Có thể lỗi nếu trình duyệt bị từ chối quyền dùng thiết bị – nơi gọi nên bắt lỗi để báo người dùng */
  const safeToggle = useCallback(async () => {
    if (allowed) await toggle();
  }, [allowed, toggle]);

  return { enabled: allowed && enabled, pending, allowed, toggle: safeToggle };
}
