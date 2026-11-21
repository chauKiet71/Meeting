import { cn } from './cn';

export function Brand({ tone = 'dark', className }: { tone?: 'dark' | 'light'; className?: string }) {
  return (
    <span className={cn('flex items-center gap-2.5 text-lg font-bold tracking-[-0.01em]', className)}>
      <span
        aria-hidden
        className="grid size-[30px] place-items-center rounded-[9px]"
        style={{ background: 'conic-gradient(from 200deg, #f2b544, #ff7a6b, #8ab4ff, #f2b544)' }}
      >
        <span className={cn('size-3 rounded-full', tone === 'dark' ? 'bg-ink' : 'bg-paper')} />
      </span>
      Song Ngữ Meet
    </span>
  );
}
