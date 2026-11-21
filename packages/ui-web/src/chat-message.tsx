import { Avatar } from './avatar';
import { cn, hasCjk } from './cn';
import { LangChip, type LangTone } from './lang-chip';

export interface ChatMessageTranslation {
  /** Ngôn ngữ của bản dịch (màu chip) */
  lang: LangTone;
  /** Nhãn ngắn của ngôn ngữ, ví dụ "Việt", "中文" */
  label: string;
  text: string;
}

export interface ChatMessageProps {
  authorName: string;
  authorId: string;
  time: string;
  content: string;
  /** Bản dịch của tin nhắn, hiện ngay bên dưới */
  translation?: ChatMessageTranslation | null;
  /** Đang chờ bản dịch */
  translating?: boolean;
  /** Tin của mình đang gửi, server chưa nhận */
  pending?: boolean;
}

export function ChatMessage({ authorName, authorId, time, content, translation, translating, pending }: ChatMessageProps) {
  return (
    <div className={cn('mb-3.5 grid grid-cols-[30px_1fr] gap-2.5', pending && 'opacity-60')}>
      <Avatar name={authorName} seed={authorId} size={30} />
      <div className="min-w-0">
        <div className="flex items-baseline gap-2 text-[13px]">
          <b className={cn('font-semibold', hasCjk(authorName) && 'font-zh')}>{authorName}</b>
          <span className="text-xs text-mist">{pending ? 'Đang gửi…' : time}</span>
        </div>
        <p className={cn('text-sm break-words text-[#d6e3e0]', hasCjk(content) && 'font-zh')}>{content}</p>
        {translation ? (
          <div className="mt-1 border-l-2 border-line pl-2">
            <LangChip tone={translation.lang} className="mb-0.5 text-[11px]">
              {translation.label}
            </LangChip>
            <p className={cn('text-[13px] break-words text-mist', hasCjk(translation.text) && 'font-zh')}>{translation.text}</p>
          </div>
        ) : (
          translating && (
            <p className="mt-1 border-l-2 border-line pl-2 text-[12.5px] text-mist italic" aria-live="polite">
              Đang dịch…
            </p>
          )
        )}
      </div>
    </div>
  );
}
