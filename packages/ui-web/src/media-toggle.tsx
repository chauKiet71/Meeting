import type { LucideIcon } from 'lucide-react';
import { IconButton } from './icon-button';

export interface MediaToggleProps {
  icon: LucideIcon;
  offIcon: LucideIcon;
  /** Tên thiết bị, ví dụ "mic", "camera" */
  label: string;
  enabled: boolean;
  /** Chủ phòng đã khóa quyền dùng thiết bị này */
  locked?: boolean;
  lockedReason?: string;
  pending?: boolean;
  /** Màu khi đang tắt: đỏ cho mic/camera (cảnh báo), trung tính cho chia sẻ màn hình */
  offVariant?: 'danger' | 'default';
  onToggle: () => void;
  onLockedClick?: () => void;
}

/** Nút bật/tắt mic, camera, chia sẻ màn hình. Chỉ hiển thị, logic nằm ở hook useMediaControl */
export function MediaToggle({
  icon: Icon,
  offIcon: OffIcon,
  label,
  enabled,
  locked = false,
  lockedReason,
  pending = false,
  offVariant = 'danger',
  onToggle,
  onLockedClick,
}: MediaToggleProps) {
  const text = locked ? (lockedReason ?? `Chủ phòng đã khóa ${label}`) : enabled ? `Tắt ${label}` : `Bật ${label}`;
  const Glyph = enabled && !locked ? Icon : OffIcon;

  return (
    <IconButton
      label={text}
      locked={locked}
      variant={enabled ? (offVariant === 'default' ? 'active' : 'default') : offVariant}
      aria-pressed={enabled}
      disabled={pending}
      onClick={locked ? onLockedClick : onToggle}
    >
      <Glyph size={20} aria-hidden />
    </IconButton>
  );
}
