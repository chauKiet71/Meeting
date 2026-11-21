'use client';

import { MoreHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from './cn';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  tone?: 'danger';
  /** Có giá trị thì phải bấm 2 lần: lần đầu đổi chữ thành nội dung này để xác nhận */
  confirmLabel?: string;
}

export interface MenuProps {
  /** Nhãn cho nút mở menu, ví dụ "Tùy chọn cho Lê Hoàng Nam" */
  label: string;
  items: MenuItem[];
}

/** Menu thả xuống. Đóng khi bấm ra ngoài hoặc nhấn Esc */
export function Menu({ label, items }: MenuProps) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setConfirming(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  if (items.length === 0) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="grid size-8 place-items-center rounded-lg text-mist hover:bg-ink-3 hover:text-paper"
      >
        <MoreHorizontal size={18} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-30 mt-1 min-w-[220px] rounded-xl border border-line bg-ink p-1 shadow-[0_12px_32px_rgba(0,0,0,0.35)]"
        >
          {items.map((item, i) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              onClick={() => {
                if (item.confirmLabel && confirming !== i) return setConfirming(i);
                close();
                item.onSelect();
              }}
              className={cn(
                'block w-full rounded-lg px-3 py-2 text-left text-[13.5px] hover:bg-ink-3',
                item.tone === 'danger' ? 'text-[#ff9a9d]' : 'text-paper',
                confirming === i && 'bg-danger/20 font-semibold',
              )}
            >
              {confirming === i ? item.confirmLabel : item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
