'use client';

import { cn } from '@gg-meet/ui-web';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/** 125 giây → "2 phút", 3900 → "1 giờ 5 phút" */
export function formatDuration(sec: number): string {
  const min = Math.floor(sec / 60);
  if (min < 1) return sec > 0 ? `${sec} giây` : '0 phút';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h.toLocaleString('vi-VN')} giờ${m ? ` ${m} phút` : ''}` : `${m} phút`;
}

export const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

export const formatDateTime = (iso: string): string =>
  new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });

/** Giá trị chỉ cập nhật sau khi người dùng ngừng gõ `ms` mili giây */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

type Tone = 'ok' | 'danger' | 'warn' | 'info' | 'neutral';
const TONE: Record<Tone, string> = {
  ok: 'bg-[#e7f6ee] text-[#1f7a50]',
  danger: 'bg-[#fdecec] text-[#b4262b]',
  warn: 'bg-[#fdf3dc] text-[#8a5a00]',
  info: 'bg-[#eef3ff] text-[#2f62c9]',
  neutral: 'bg-paper text-muted-ink',
};

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={cn('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap', TONE[tone])}>
      {children}
    </span>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="relative block min-w-0 flex-1">
      <span className="sr-only">{placeholder}</span>
      <Search size={17} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-ink" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-lg border-[1.5px] border-paper-2 bg-white pr-3 pl-9 text-sm text-ink outline-none placeholder:text-[#8aa19d] focus:border-ink"
      />
    </label>
  );
}

export function FilterSelect<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <label className="shrink-0">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="h-10 rounded-lg border-[1.5px] border-paper-2 bg-white px-3 text-sm font-semibold text-ink outline-none focus:border-ink"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  const btn =
    'grid size-9 place-items-center rounded-lg border-[1.5px] border-paper-2 bg-white text-ink hover:border-ink disabled:pointer-events-none disabled:opacity-40';
  return (
    <div className="flex items-center justify-between gap-3 text-sm text-muted-ink">
      <span>
        {from}–{to} / {total.toLocaleString('vi-VN')}
      </span>
      <div className="flex items-center gap-2">
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Trang trước">
          <ChevronLeft size={17} aria-hidden />
        </button>
        <span className="min-w-14 text-center font-semibold text-ink">
          {page} / {pages}
        </span>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Trang sau">
          <ChevronRight size={17} aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** Khung bảng: cuộn ngang trên màn hẹp, hiện trạng thái đang tải / trống / lỗi */
export function TableShell({
  loading,
  error,
  empty,
  children,
}: {
  loading: boolean;
  error: string | null;
  empty: boolean;
  children: ReactNode;
}) {
  return (
    <div className="relative min-h-32 overflow-x-auto rounded-2xl border border-paper-2 bg-white">
      {error ? (
        <p role="alert" className="p-8 text-center text-sm text-danger">
          {error}
        </p>
      ) : empty && !loading ? (
        <p className="p-8 text-center text-sm text-muted-ink">Không có kết quả nào</p>
      ) : (
        children
      )}
      {loading && (
        <div className="absolute inset-0 grid place-items-center bg-white/60 text-sm font-semibold text-muted-ink">
          Đang tải…
        </div>
      )}
    </div>
  );
}

export const th = 'px-4 py-3 text-left text-xs font-semibold tracking-wide text-muted-ink uppercase whitespace-nowrap';
export const td = 'px-4 py-3 align-middle';

/** Hộp thoại nền trắng dùng thẻ <dialog>: Esc hoặc bấm ra ngoài để đóng */
export function Modal({
  open,
  title,
  onClose,
  children,
  width = 520,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{ width: `min(${width}px, calc(100vw - 32px))` }}
      className="m-auto max-h-[calc(100dvh-32px)] rounded-[18px] border border-paper-2 bg-white p-0 text-ink shadow-[0_24px_64px_rgba(14,42,47,0.25)] backdrop:bg-ink/40 backdrop:backdrop-blur-[2px]"
    >
      {open && (
        <div className="p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h2 id={titleId} className="text-lg font-bold tracking-[-0.01em]">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="-m-1.5 grid size-9 place-items-center rounded-lg text-muted-ink hover:bg-paper hover:text-ink"
            >
              <X size={18} aria-hidden />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
