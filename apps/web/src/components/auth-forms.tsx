'use client';

import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyResetCodeSchema,
} from '@gg-meet/shared';
import { Brand, Button, Field } from '@gg-meet/ui-web';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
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
        <div className="-mt-2 mb-4 text-right">
          <Link href={`/forgot-password${query}`} className="text-sm font-semibold text-muted-ink hover:text-ink">
            Quên mật khẩu?
          </Link>
        </div>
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

const RESEND_COOLDOWN_SEC = 60;

type ResetStep = 'email' | 'code' | 'password';

/** Quên mật khẩu: nhập email → nhập mã 6 số gửi qua email → đặt mật khẩu mới */
export function ForgotPasswordForm() {
  const { next, query } = useNext();
  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function reset(nextErrors: Record<string, string> = {}) {
    setErrors(nextErrors);
    setFormError(null);
  }

  async function run(action: () => Promise<void>) {
    setPending(true);
    try {
      await action();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  async function sendCode(target: string) {
    await api.auth.forgotPassword({ email: target });
    setCooldown(RESEND_COOLDOWN_SEC);
  }

  async function onSubmitEmail(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = forgotPasswordSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    reset(parsed.success ? {} : fieldErrors(parsed.error.issues));
    if (!parsed.success) return;
    await run(async () => {
      await sendCode(parsed.data.email);
      setEmail(parsed.data.email);
      setStep('code');
    });
  }

  async function onSubmitCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code') ?? '');
    const parsed = verifyResetCodeSchema.safeParse({ email, code });
    reset(parsed.success ? {} : fieldErrors(parsed.error.issues));
    if (!parsed.success) return;
    await run(async () => {
      const res = await api.auth.verifyResetCode(parsed.data);
      setResetToken(res.resetToken);
      setStep('password');
    });
  }

  async function onResend() {
    reset();
    await run(() => sendCode(email));
  }

  async function onSubmitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const password = String(data.get('password') ?? '');
    const parsed = resetPasswordSchema.safeParse({ resetToken, password });
    const errs = parsed.success ? {} : fieldErrors(parsed.error.issues);
    if (!errs.password && password !== data.get('confirmPassword')) errs.confirmPassword = 'Mật khẩu nhập lại không khớp';
    reset(errs);
    if (errs.resetToken) setFormError(errs.resetToken);
    if (!parsed.success || errs.confirmPassword) return;

    setPending(true);
    try {
      await api.auth.resetPassword(parsed.data);
      window.location.assign(next);
    } catch (err) {
      setFormError(errorMessage(err));
      setPending(false);
    }
  }

  const error = formError && (
    <p role="alert" className="mb-4 text-sm text-danger">
      {formError}
    </p>
  );

  const backToLogin = (
    <>
      Nhớ ra mật khẩu?{' '}
      <Link href={`/login${query}`} className={linkClass}>
        Đăng nhập
      </Link>
    </>
  );

  if (step === 'email') {
    return (
      <AuthCard title="Quên mật khẩu" lead={backToLogin}>
        <p className="mb-5 text-sm text-muted-ink">Nhập email đã đăng ký, chúng tôi sẽ gửi cho bạn mã xác nhận gồm 6 chữ số.</p>
        <form onSubmit={onSubmitEmail} noValidate>
          <Field
            id="email"
            name="email"
            type="email"
            label="Email"
            placeholder="ban@congty.vn"
            autoComplete="email"
            defaultValue={email}
            error={errors.email}
          />
          {error}
          <Button type="submit" block disabled={pending}>
            {pending ? 'Đang gửi mã…' : 'Gửi mã xác nhận'}
          </Button>
        </form>
      </AuthCard>
    );
  }

  if (step === 'code') {
    return (
      <AuthCard
        title="Nhập mã xác nhận"
        lead={
          <>
            Nếu <span className="font-semibold text-ink">{email}</span> đã đăng ký, mã gồm 6 chữ số đã được gửi tới
            email này. Mã có hiệu lực trong 10 phút.
          </>
        }
      >
        <form onSubmit={onSubmitCode} noValidate>
          <Field
            id="code"
            name="code"
            label="Mã xác nhận"
            placeholder="123456"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
            className="text-center text-xl font-semibold tracking-[0.5em]"
            error={errors.code}
          />
          {error}
          <Button type="submit" block disabled={pending}>
            {pending ? 'Đang kiểm tra…' : 'Xác nhận'}
          </Button>
        </form>
        <div className="mt-4 flex items-center justify-between text-sm">
          <button
            type="button"
            onClick={() => {
              reset();
              setStep('email');
            }}
            className="font-semibold text-muted-ink hover:text-ink"
          >
            Đổi email
          </button>
          <button
            type="button"
            onClick={onResend}
            disabled={pending || cooldown > 0}
            className="font-semibold text-ink underline underline-offset-[3px] disabled:text-muted-ink disabled:no-underline"
          >
            {cooldown > 0 ? `Gửi lại mã sau ${cooldown}s` : 'Gửi lại mã'}
          </button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Tạo mật khẩu mới" lead={<>Đặt mật khẩu mới cho {email}. Xong bạn sẽ được đăng nhập luôn.</>}>
      <form onSubmit={onSubmitPassword} noValidate>
        <Field
          id="password"
          name="password"
          type="password"
          label="Mật khẩu mới"
          placeholder="Ít nhất 8 ký tự"
          autoComplete="new-password"
          autoFocus
          error={errors.password}
        />
        <Field
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          label="Nhập lại mật khẩu mới"
          placeholder="Nhập lại mật khẩu"
          autoComplete="new-password"
          error={errors.confirmPassword}
        />
        {error}
        <Button type="submit" block disabled={pending}>
          {pending ? 'Đang lưu…' : 'Lưu mật khẩu mới'}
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
