import { Avatar } from './avatar';
import { cn, hasCjk } from './cn';

export interface ChatMessageProps {
  authorName: string;
  authorId: string;
  time: string;
  content: string;
  /** Bản dịch của tin nhắn (giai đoạn 3) */
  translation?: string;
}

export function ChatMessage({ authorName, authorId, time, content, translation }: ChatMessageProps) {
  return (
    <div className="mb-3.5 grid grid-cols-[30px_1fr] gap-2.5">
      <Avatar name={authorName} seed={authorId} size={30} />
      <div className="min-w-0">
        <div className="flex items-baseline gap-2 text-[13px]">
          <b className={cn('font-semibold', hasCjk(authorName) && 'font-zh')}>{authorName}</b>
          <span className="text-xs text-mist">{time}</span>
        </div>
        <p className={cn('text-sm break-words text-[#d6e3e0]', hasCjk(content) && 'font-zh')}>{content}</p>
        {translation && (
          <p className={cn('mt-0.5 text-[12.5px] text-mist', hasCjk(translation) && 'font-zh')}>{translation}</p>
        )}
      </div>
    </div>
  );
}
