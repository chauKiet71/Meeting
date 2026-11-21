import { Hand, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Avatar } from './avatar';
import { cn, hasCjk } from './cn';

export interface ParticipantRowProps {
  name: string;
  id: string;
  subtitle?: string;
  micOn: boolean;
  camOn: boolean;
  handRaised?: boolean;
  /** Ẩn biểu tượng mic/camera để nhường chỗ cho tên và nút (dùng trong mục "Đang giơ tay") */
  hideMediaStatus?: boolean;
  /** Nút hành động bên phải (ví dụ "Cho phát biểu", menu tùy chọn) */
  action?: ReactNode;
}

export function ParticipantRow({
  name,
  id,
  subtitle,
  micOn,
  camOn,
  handRaised,
  hideMediaStatus,
  action,
}: ParticipantRowProps) {
  return (
    <div className="flex items-center gap-2.5 py-2">
      <Avatar name={name} seed={id} size={32} />
      <div className="min-w-0 flex-1 text-sm">
        <span className={cn('block truncate', hasCjk(name) && 'font-zh')}>{name}</span>
        {subtitle && <small className="block truncate text-xs text-mist">{subtitle}</small>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 text-mist">
        {handRaised && <Hand size={17} className="text-lang-vi" aria-label="Đang giơ tay" />}
        {!hideMediaStatus && (
          <>
            {micOn ? (
              <Mic size={17} aria-label="Mic đang bật" />
            ) : (
              <MicOff size={17} className="text-danger" aria-label="Mic đang tắt" />
            )}
            {camOn ? (
              <Video size={17} aria-label="Camera đang bật" />
            ) : (
              <VideoOff size={17} className="text-danger" aria-label="Camera đang tắt" />
            )}
          </>
        )}
        {action}
      </div>
    </div>
  );
}
