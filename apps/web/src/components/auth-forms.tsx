'use client';

import { loginSchema, registerSchema } from '@gg-meet/shared';
import { Button, buttonVariants } from '@gg-meet/ui-web';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { AuthCard, ErrorText, inputClass, linkClass, PasswordInput, useNext } from '@/components/auth-ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

const GOOGLE_ERRORS: Record<string, string> = {
  google: 'Không đăng nhập được bằng Google. Thử lại hoặc dùng email.',
  google_disabled: 'Đăng nhập bằng Google chưa được bật.',
};

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

/** "hoặc" + nút Google. Chưa có tài khoản thì api tự tạo mới, nên đăng nhập và đăng ký dùng chung */
function GoogleButton({ query }: { query: string }) {
  return (
    <>
      <div className="my-4 flex items-center gap-3 text-xs text-muted-ink">
        <span className="h-px flex-1 bg-paper-2" />
        hoặc
        <span className="h-px flex-1 bg-paper-2" />
      </div>
      {/* Thẻ <a> thường (không phải Link): cần chuyển trang thật sang api để đi tiếp tới Google */}
      <a href={`/api/auth/google${query}`} className={buttonVariants({ variant: 'outline', block: true })}>
        <GoogleIcon />
        Tiếp tục với Google
      </a>
    </>
  );
}

/** Ô nhập không nhãn (dùng aria-label) kèm lỗi ngay bên dưới */
function TextInput({ id, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { id: string; error?: string }) {
  return (
    <>
      <input
        id={id}
        name={id}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${inputClass} ${error ? 'border-danger' : ''}`}
        {...props}
      />
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </>
  );
}

function PasswordField({ error, ...props }: InputHTMLAttributes<HTMLInputElement> & { error?: string }) {
  return (
    <>
      <PasswordInput
        id="password"
        name="password"
        invalid={!!error}
        aria-describedby={error ? 'password-error' : undefined}
        {...props}
      />
      <ErrorText id="password-error">{error}</ErrorText>
    </>
  );
}

function FooterLink({ text, href, label }: { text: string; href: string; label: ReactNode }) {
  return (
    <>
      <span className="text-muted-ink">{text} </span>
      <Link href={href} className={linkClass}>
        {label}
      </Link>
    </>
  );
}

export function LoginForm() {
  const { next, query } = useNext();
  const googleError = useSearchParams().get('error');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(
    googleError ? (GOOGLE_ERRORS[googleError] ?? GOOGLE_ERRORS.google!) : null,
  );
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = loginSchema.safeParse(data);
    setErrors(parsed.success ? {} : fieldErrors(parsed.error.issues));
    setFormError(null);
    if (!parsed.success) return;

    setPending(true);
    try {
      await api.auth.login(parsed.data);
      window.location.assign(next);
    } catch (err) {
      setFormError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Đăng nhập"
      lead="Họp và phiên dịch trực tiếp"
      footer={<FooterLink text="Chưa có tài khoản?" href={`/register${query}`} label="Tạo tài khoản" />}
    >
      <form onSubmit={onSubmit} noValidate className="text-left">
        <TextInput id="email" type="email" aria-label="Email" placeholder="ban@congty.vn" autoComplete="email" error={errors.email} />
        <div className="mt-3">
          <PasswordField aria-label="Mật khẩu" placeholder="Mật khẩu" autoComplete="current-password" error={errors.password} />
        </div>
        <div className="mt-2 text-right">
          <Link href={`/forgot-password${query}`} className="text-sm text-muted-ink hover:text-ink">
            Quên mật khẩu?
          </Link>
        </div>
        <ErrorText>{formError}</ErrorText>
        <Button type="submit" block disabled={pending} className="mt-4">
          {pending ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </Button>
      </form>
      <GoogleButton query={query} />
    </AuthCard>
  );
}

export function RegisterForm() {
  const { next, query } = useNext();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const parsed = registerSchema.safeParse(data);
    setErrors(parsed.success ? {} : fieldErrors(parsed.error.issues));
    setFormError(null);
    if (!parsed.success) return;

    setPending(true);
    try {
      await api.auth.register(parsed.data);
      window.location.assign(next);
    } catch (err) {
      setFormError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <AuthCard
      title="Tạo tài khoản"
      lead="Họp và phiên dịch trực tiếp"
      footer={<FooterLink text="Đã có tài khoản?" href={`/login${query}`} label="Đăng nhập" />}
    >
      <form onSubmit={onSubmit} noValidate className="text-left">
        <TextInput id="displayName" aria-label="Tên hiển thị" placeholder="Tên hiển thị" autoComplete="name" error={errors.displayName} />
        <div className="mt-3">
          <TextInput id="email" type="email" aria-label="Email" placeholder="ban@congty.vn" autoComplete="email" error={errors.email} />
        </div>
        <div className="mt-3">
          <PasswordField
            aria-label="Mật khẩu"
            placeholder="Mật khẩu (ít nhất 8 ký tự)"
            autoComplete="new-password"
            error={errors.password}
          />
        </div>
        <ErrorText>{formError}</ErrorText>
        <Button type="submit" block disabled={pending} className="mt-4">
          {pending ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'}
        </Button>
      </form>
      <GoogleButton query={query} />
    </AuthCard>
  );
}
