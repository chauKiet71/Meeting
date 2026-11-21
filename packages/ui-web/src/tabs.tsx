import { cn } from './cn';

export interface TabItem<T extends string> {
  value: T;
  label: string;
  /** Số hiện ở góc trên bên phải của tab (vd. số người chờ duyệt). 0 hoặc không có thì ẩn */
  badge?: number;
}

export interface TabsProps<T extends string> {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}

export function Tabs<T extends string>({ items, value, onChange, label, className }: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className={cn('flex gap-0.5 border-b border-line p-1.5', className)}>
      {items.map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={item.value === value}
          onClick={() => onChange(item.value)}
          className={cn(
            'relative flex-1 rounded-[10px] px-1 py-2 text-[13px] font-medium transition-colors',
            item.value === value ? 'bg-ink-3 text-paper' : 'text-mist hover:text-paper',
          )}
        >
          {item.label}
          {!!item.badge && item.badge > 0 && (
            <span
              aria-label={`${item.badge} đang chờ`}
              className="absolute -top-1 -right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-lang-vi px-1 text-[11px] leading-none font-bold text-ink"
            >
              {item.badge > 99 ? '99+' : item.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
