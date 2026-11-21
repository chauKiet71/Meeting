import type { ReactNode } from 'react';
import { cn } from './cn';

export type LangTone = 'vi' | 'zh' | 'en' | 'ja';

const TONE: Record<LangTone, string> = {
  vi: 'bg-lang-vi',
  zh: 'bg-lang-zh font-zh',
  en: 'bg-lang-en',
  ja: 'bg-lang-ja font-zh',
};

/** Chip ngôn ngữ. Mỗi ngôn ngữ một màu để nhìn là biết câu gốc hay câu dịch */
export function LangChip({ tone, children, className }: { tone: LangTone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-px text-xs font-semibold whitespace-nowrap text-ink',
        TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
