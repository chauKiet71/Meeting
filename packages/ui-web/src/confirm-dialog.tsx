'use client';

import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { Button } from './button';
import { cn } from './cn';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Hành động nguy hiểm (kết thúc, xoá…) thì nút xác nhận màu đỏ */
  tone?: 'danger' | 'default';
  icon?: LucideIcon;
  /** Đang xử lý: khoá nút và không cho đóng hộp thoại */
  pending?: boolean;
  pendingLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Hộp thoại xác nhận dùng thẻ <dialog> gốc: tự giữ focus bên trong, nhấn Esc hoặc bấm ra ngoài để đóng.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Huỷ',
  tone = 'default',
  icon: Icon,
  pending = false,
  pendingLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const cancel = () => {
    if (!pending) onCancel();
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      // Esc: chặn đóng mặc định để trạng thái `open` luôn do component cha quyết định
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      // Bấm vào nền mờ (chính thẻ dialog, ngoài khung nội dung) thì đóng
      onClick={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
      className={cn(
        'm-auto w-[min(420px,calc(100vw-32px))] rounded-panel border border-line bg-ink-2 p-0 text-paper',
        'shadow-[0_24px_64px_rgba(0,0,0,0.5)] backdrop:bg-black/60 backdrop:backdrop-blur-[2px]',
      )}
    >
      <div className="p-6">
        {Icon && (
          <div
            className={cn(
              'mb-4 grid size-11 place-items-center rounded-full',
              tone === 'danger' ? 'bg-danger/15 text-[#ff9a9d]' : 'bg-ink-3 text-paper',
            )}
          >
            <Icon size={22} aria-hidden />
          </div>
        )}
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        {description && (
          <p id={descId} className="mt-2 text-[14.5px] leading-relaxed text-mist">
            {description}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2.5">
          <Button variant="ghost" onClick={cancel} disabled={pending} autoFocus>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'light'} onClick={onConfirm} disabled={pending}>
            {pending && pendingLabel ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
