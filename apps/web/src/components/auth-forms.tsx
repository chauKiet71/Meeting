'use client';

import { loginSchema, registerSchema } from '@gg-meet/shared';
import { Brand, Button, Field } from '@gg-meet/ui-web';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage, fieldErrors, safeNext } from '@/lib/api';

function AuthCard({ title, lead, children }: { title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <div className="w-full max-w-[380px]">
      <div className="mb-10 flex justify-center">
        <Link href="/" aria-label="Về trang chủ Go Meet">
          <Brand tone="light" />
        </Link>
      </div>
      <h1 className="text-[28px] font-bold tracking-[-0.02em]">{title}</h1>
      <p className="mt-1.5 mb-7 text-muted-ink">{lead}</p>
      {children}
      {/* Quay về trang chủ, ngay dưới nút Đăng nhập / Tạo tài khoản */}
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

const linkClass = 'font-semibold text-ink underline underline-offset-[3px]';

function useNext() {
  const next = safeNext(useSearchParams().get('next'));
  const query = next === '/' ? '' : `?next=${encodeURIComponent(next)}`;
  return { next, query };
}

export function LoginForm() {
  const { next, query } = useNext();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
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
      lead={
        <>
          Chưa có tài khoản?{' '}
          <Link href={`/register${query}`} className={linkClass}>
            Tạo tài khoản
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        <Field id="email" name="email" type="email" label="Email" placeholder="ban@congty.vn" autoComplete="email" error={errors.email} />
        <Field
          id="password"
          name="password"
          type="password"
          label="Mật khẩu"
          placeholder="Mật khẩu của bạn"
          autoComplete="current-password"
          error={errors.password}
        />
        {formError && (
          <p role="alert" className="mb-4 text-sm text-danger">
            {formError}
          </p>
        )}
        <Button type="submit" block disabled={pending}>
          {pending ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </Button>
      </form>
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
      lead={
        <>
          Đã có tài khoản?{' '}
          <Link href={`/login${query}`} className={linkClass}>
            Đăng nhập
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate>
        <Field
          id="displayName"
          name="displayName"
          label="Tên hiển thị"
          placeholder="Nguyễn Minh Anh"
          autoComplete="name"
          error={errors.displayName}
        />
        <Field id="email" name="email" type="email" label="Email" placeholder="ban@congty.vn" autoComplete="email" error={errors.email} />
        <Field
          id="password"
          name="password"
          type="password"
          label="Mật khẩu"
          placeholder="Ít nhất 8 ký tự"
          autoComplete="new-password"
          error={errors.password}
        />
        {formError && (
          <p role="alert" className="mb-4 text-sm text-danger">
            {formError}
          </p>
        )}
        <Button type="submit" block disabled={pending}>
          {pending ? 'Đang tạo tài khoản…' : 'Tạo tài khoản'}
        </Button>
      </form>
    </AuthCard>
  );
}
