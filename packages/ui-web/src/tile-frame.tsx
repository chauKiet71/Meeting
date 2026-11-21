import { Hand, Mic, MicOff, MonitorUp } from 'lucide-react';
import type { ReactNode } from 'react';
import { Avatar, colorOf } from './avatar';
import { cn, hasCjk } from './cn';

export interface TileFrameProps {
  name: string;
  id: string;
  /** Ghi chú sau tên, ví dụ "(bạn)". Không tính vào chữ viết tắt của avatar */
  suffix?: string;
  muted: boolean;
  speaking?: boolean;
  /** Ví dụ "Chủ phòng" */
  badge?: string;
  isScreenShare?: boolean;
  handRaised?: boolean;
  /** Video của người tham gia. Không có thì hiện avatar */
  children?: ReactNode;
  className?: string;
}

/** Khung một ô trong lưới video. Không biết gì về LiveKit, chỉ hiển thị */
export function TileFrame({
  name,
  id,
  suffix,
  muted,
  speaking,
  badge,
  isScreenShare,
  handRaised,
  children,
  className,
}: TileFrameProps) {
  return (
    <div
      className={cn(
        'relative grid min-h-[90px] place-items-center overflow-hidden rounded-tile bg-ink-2',
        isScreenShare && 'bg-black',
        className,
      )}
      style={speaking ? { boxShadow: `inset 0 0 0 3px ${colorOf(id)}` } : undefined}
    >
      {children ?? <Avatar name={name} seed={id} size={64} />}
      {handRaised && (
        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-lang-vi px-2 py-0.5 text-[11px] font-semibold text-ink">
          <Hand size={12} aria-hidden />
          Đang giơ tay
        </span>
      )}
      {badge && (
        <span className="absolute top-2 right-2 rounded-full bg-paper px-2 py-0.5 text-[11px] font-semibold text-ink">
          {badge}
        </span>
      )}
      <div className="absolute bottom-2 left-2.5 flex max-w-[calc(100%-20px)] items-center gap-1.5 rounded-md bg-ink/75 px-2 py-0.5 text-[12.5px] font-medium">
        {isScreenShare ? (
          <MonitorUp size={14} aria-hidden />
        ) : muted ? (
          <MicOff size={14} className="text-danger" aria-label="Đang tắt mic" />
        ) : (
          <Mic size={14} aria-hidden />
        )}
        <span className={cn('truncate', hasCjk(name) && 'font-zh')}>
          {isScreenShare ? `Màn hình của ${name}` : suffix ? `${name} ${suffix}` : name}
        </span>
      </div>
    </div>
  );
}
