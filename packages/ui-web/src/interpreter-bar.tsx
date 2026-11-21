import { cn, hasCjk } from './cn';
import { LangChip, type LangTone } from './lang-chip';

export interface InterpreterLine {
  speakerName: string;
  sourceText: string;
  sourceTone: LangTone;
  sourceLabel: string;
  translatedText: string;
  targetTone: LangTone;
  targetLabel: string;
}

export interface InterpreterBarProps {
  /** AI đang đọc bản dịch: sóng âm chuyển động */
  speaking: boolean;
  line: InterpreterLine | null;
  /** Hiện câu gốc phía trên câu dịch */
  showSource: boolean;
  /** Chữ hiển thị khi chưa có câu nào */
  idleText: string;
}

/** Thanh phụ đề song ngữ của AI phiên dịch. Chỉ hiển thị, dữ liệu do hook cung cấp */
export function InterpreterBar({ speaking, line, showSource, idleText }: InterpreterBarProps) {
  return (
    <div
      aria-live="polite"
      className="mx-auto mt-2.5 grid w-full max-w-[820px] grid-cols-[auto_1fr] items-center gap-3.5 rounded-panel border border-line bg-ink-2 px-[18px] py-3.5"
    >
      <div
        aria-hidden
        className="relative grid size-[46px] place-items-center rounded-full"
        style={{ background: 'conic-gradient(from 0deg, #ff7a6b, #f2b544, #ff7a6b)' }}
      >
        <span className="absolute inset-1 rounded-full bg-ink-2" />
        <span className="relative z-10 flex h-[18px] items-center gap-0.5">
          {[0, 150, 300, 450].map((delay) => (
            <i
              key={delay}
              className={cn('block h-[30%] w-[3px] rounded-sm bg-paper', speaking && 'animate-wave')}
              style={{ animationDelay: `${delay}ms` }}
            />
          ))}
        </span>
      </div>

      {line ? (
        <div className="min-w-0">
          {showSource && (
            <div className="flex items-center gap-2 overflow-hidden text-[13.5px] whitespace-nowrap text-mist">
              <LangChip tone={line.sourceTone}>{line.sourceLabel}</LangChip>
              <span className={cn('truncate', hasCjk(line.sourceText) && 'font-zh')}>
                {line.speakerName}: {line.sourceText}
              </span>
            </div>
          )}
          <p className={cn('mt-0.5 text-[19px] font-semibold tracking-[-0.01em] max-md:text-base', hasCjk(line.translatedText) && 'font-zh')}>
            <LangChip tone={line.targetTone} className="mr-2 align-[2px]">
              {line.targetLabel}
            </LangChip>
            {line.translatedText || <span className="font-normal text-mist">Đang dịch…</span>}
          </p>
        </div>
      ) : (
        <p className="text-sm text-mist">{idleText}</p>
      )}
    </div>
  );
}
