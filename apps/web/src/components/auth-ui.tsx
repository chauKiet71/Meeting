'use client';

import { Brand } from '@gg-meet/ui-web';
import { ArrowLeft, Eye, EyeOff, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { safeNext } from '@/lib/api';

/** Trang cần quay về sau khi đăng nhập (?next=), kèm chuỗi query để giữ nó khi chuyển trang auth */
export function useNext() {
  const next = safeNext(useSearchParams().get('next'));
  const query = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;
  return { next, query };
}

export const inputClass =
  'h-[46px] w-full rounded-lg border-[1.5px] border-transparent bg-paper px-3.5 text-ink outline-none placeholder:text-[#8aa29e] focus:border-ink focus:bg-white';

export const linkClass = 'font-semibold text-ink underline underline-offset-[3px]';

/** Thẻ trắng dùng chung cho đăng nhập và quên mật khẩu: logo, (biểu tượng), tiêu đề, nội dung, dải chân thẻ */
export function AuthCard({
  icon: Icon,
  title,
  lead,
  footer,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  lead: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="w-full max-w-[400px]">
      <div className="mb-6 flex justify-center">
        <Link href="/" aria-label="Về trang chủ Go Meet">
          <Brand tone="light" />
        </Link>
      </div>
      <div className="overflow-hidden rounded-2xl border border-paper-2 bg-white text-center">
        <div className="px-6 pt-7 pb-6 sm:px-7">
          {Icon && (
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-[#e1f5ee] text-[#0f6e56]">
              <Icon size={24} aria-hidden />
            </div>
          )}
          <h1 className="text-[22px] font-bold tracking-[-0.01em]">{title}</h1>
          <p className="mt-1 mb-5 text-sm text-muted-ink">{lead}</p>
          {children}
        </div>
        {footer && <div className="border-t border-paper-2 bg-[#f6f9f8] px-6 py-3 text-sm">{footer}</div>}
      </div>
      <Link
        href="/"
        className="mt-4 flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold text-muted-ink hover:bg-paper-2 hover:text-ink"
      >
        <ArrowLeft size={16} aria-hidden />
        Về trang chủ
      </Link>
    </div>
  );
}

export function ErrorText({ id, children }: { id?: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="mt-2 text-left text-[13px] text-danger">
      {children}
    </p>
  );
}

/** Ô mật khẩu có nút con mắt để hiện/ẩn */
export function PasswordInput({ invalid, ...props }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        {...props}
        type={show ? 'text' : 'password'}
        aria-invalid={invalid || undefined}
        className={`${inputClass} pr-11 ${invalid ? 'border-danger' : ''}`}
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-ink hover:bg-paper-2 hover:text-ink"
      >
        {show ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
      </button>
    </div>
  );
}
