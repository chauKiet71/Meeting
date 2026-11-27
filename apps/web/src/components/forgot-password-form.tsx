'use client';

import { forgotPasswordSchema, resetPasswordSchema, verifyResetCodeSchema } from '@gg-meet/shared';
import { Button } from '@gg-meet/ui-web';
import { CircleCheck, LockKeyhole, MailOpen, MailPlus } from 'lucide-react';
import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { AuthCard, ErrorText, inputClass, linkClass, PasswordInput, useNext } from '@/components/auth-ui';
import { api, errorMessage, fieldErrors } from '@/lib/api';

const RESEND_COOLDOWN_SEC = 60;
const CODE_LENGTH = 6;

type ResetStep = 'email' | 'code' | 'password' | 'done';

/** ng***@gmail.com — không lộ toàn bộ email trên màn hình */
function maskEmail(email: string) {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

function formatCooldown(sec: number) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/** 6 ô mã: gõ tự nhảy ô, Backspace lùi ô, dán cả mã một lần */
function CodeInput({
  value,
  onChange,
  invalid,
  describedBy,
}: {
  value: string;
  onChange: (code: string) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (i: number) => refs.current[Math.max(0, Math.min(CODE_LENGTH - 1, i))]?.focus();
  const cells = () => value.padEnd(CODE_LENGTH, ' ').split('');

  function setDigit(i: number, digit: string) {
    if (i < 0) return;
    const chars = cells();
    chars[i] = digit || ' ';
    onChange(chars.join('').trimEnd());
  }

  function fill(start: number, digits: string) {
    const chars = cells();
    digits
      .slice(0, CODE_LENGTH - start)
      .split('')
      .forEach((d, k) => (chars[start + k] = d));
    onChange(chars.join('').trimEnd());
    focus(start + digits.length);
  }

  function onInput(i: number, raw: string) {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return setDigit(i, '');
    if (digits.length > 1) return fill(i, digits);
    setDigit(i, digits);
    focus(i + 1);
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !value[i]?.trim()) {
      e.preventDefault();
      setDigit(i - 1, '');
      focus(i - 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focus(i - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      focus(i + 1);
    }
  }

  function onPaste(i: number, e: ClipboardEvent<HTMLInputElement>) {
    const digits = e.clipboardData.getData('text').replace(/\D/g, '');
    if (!digits) return;
    e.preventDefault();
    fill(i, digits);
  }

  return (
    <div className="flex justify-center gap-2" role="group" aria-label="Mã xác nhận 6 chữ số">
      {Array.from({ length: CODE_LENGTH }, (_, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={value[i]?.trim() ?? ''}
          onChange={(e) => onInput(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onPaste={(e) => onPaste(i, e)}
          onFocus={(e) => e.target.select()}
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={CODE_LENGTH}
          autoFocus={i === 0}
          aria-label={`Chữ số ${i + 1}`}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={`h-12 w-11 rounded-lg border-[1.5px] bg-paper text-center text-lg font-semibold text-ink outline-none focus:border-ink focus:bg-white ${
            invalid ? 'border-danger' : 'border-transparent'
          }`}
        />
      ))}
    </div>
  );
}

const PASSWORD_RULES = [
  { label: 'Ít nhất 8 ký tự', test: (v: string) => v.length >= 8 },
  { label: 'Có chữ hoa và chữ thường', test: (v: string) => /[a-z]/.test(v) && /[A-Z]/.test(v) },
  { label: 'Có ít nhất 1 chữ số', test: (v: string) => /\d/.test(v) },
];
const STRENGTH_COLORS = ['bg-danger', 'bg-[#ef9f27]', 'bg-[#97c459]', 'bg-ok'];

function PasswordStrength({ value }: { value: string }) {
  const passed = PASSWORD_RULES.map((r) => r.test(value));
  const score = value ? passed.filter(Boolean).length + (/[^A-Za-z0-9]/.test(value) ? 1 : 0) : 0;
  return (
    <>
      <div className="mt-2 flex gap-1" aria-hidden>
        {STRENGTH_COLORS.map((_, i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors ${i < score ? STRENGTH_COLORS[score - 1] : 'bg-paper-2'}`}
          />
        ))}
      </div>
      <ul className="mt-2.5 mb-3 grid gap-1 text-left text-[13px]">
        {PASSWORD_RULES.map((r, i) => (
          <li key={r.label} className={`flex items-center gap-1.5 ${passed[i] ? 'text-[#0f6e56]' : 'text-mist'}`}>
            <CircleCheck size={14} aria-hidden />
            {r.label}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Quên mật khẩu: nhập email → nhập mã 6 số gửi qua email → đặt mật khẩu mới */
export function ForgotPasswordForm() {
  const { next, query } = useNext();
  const [step, setStep] = useState<ResetStep>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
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
      setCode('');
      setStep('code');
    });
  }

  async function onSubmitCode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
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
    setCode('');
    await run(() => sendCode(email));
  }

  async function onSubmitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const confirm = String(new FormData(e.currentTarget).get('confirmPassword') ?? '');
    const parsed = resetPasswordSchema.safeParse({ resetToken, password });
    const errs = parsed.success ? {} : fieldErrors(parsed.error.issues);
    if (!errs.password && !PASSWORD_RULES.every((r) => r.test(password)))
      errs.password = 'Mật khẩu chưa đủ các yêu cầu bên trên';
    if (!errs.password && password !== confirm) errs.confirmPassword = 'Hai mật khẩu chưa khớp';
    reset(errs);
    if (errs.resetToken) setFormError(errs.resetToken);
    if (!parsed.success || errs.password || errs.confirmPassword) return;
    await run(async () => {
      await api.auth.resetPassword(parsed.data);
      setStep('done');
    });
  }

  const loginFooter = (
    <>
      <span className="text-muted-ink">Nhớ ra mật khẩu? </span>
      <Link href={`/login${query}`} className={linkClass}>
        Đăng nhập
      </Link>
    </>
  );

  if (step === 'email') {
    return (
      <AuthCard icon={MailPlus} title="Quên mật khẩu?" lead="Đừng lo, nhập email để nhận mã đặt lại." footer={loginFooter}>
        <form onSubmit={onSubmitEmail} noValidate>
          <input
            id="email"
            name="email"
            type="email"
            aria-label="Email"
            placeholder="ban@congty.vn"
            autoComplete="email"
            autoFocus
            defaultValue={email}
            aria-invalid={!!errors.email || undefined}
            aria-describedby={errors.email ? 'email-error' : undefined}
            className={`${inputClass} ${errors.email ? 'border-danger' : ''}`}
          />
          <ErrorText id="email-error">{errors.email ?? formError}</ErrorText>
          <Button type="submit" block disabled={pending} className="mt-4">
            {pending ? 'Đang gửi mã…' : 'Gửi mã xác nhận'}
          </Button>
        </form>
      </AuthCard>
    );
  }

  if (step === 'code') {
    return (
      <AuthCard icon={MailOpen} title="Kiểm tra email" lead={<>Nhập mã gửi tới {maskEmail(email)}</>}>
        <form onSubmit={onSubmitCode} noValidate>
          <CodeInput value={code} onChange={setCode} invalid={!!errors.code} describedBy="code-error" />
          <ErrorText id="code-error">{errors.code ?? formError}</ErrorText>
          <Button type="submit" block disabled={pending} className="mt-5">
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
            className="text-muted-ink hover:text-ink"
          >
            Đổi email
          </button>
          <button
            type="button"
            onClick={onResend}
            disabled={pending || cooldown > 0}
            className="font-semibold text-ink underline underline-offset-[3px] disabled:font-normal disabled:text-muted-ink disabled:no-underline"
          >
            {cooldown > 0 ? `Gửi lại sau ${formatCooldown(cooldown)}` : 'Gửi lại mã'}
          </button>
        </div>
      </AuthCard>
    );
  }

  if (step === 'password') {
    return (
      <AuthCard
        icon={LockKeyhole}
        title="Đặt mật khẩu mới"
        lead={<>Cho tài khoản {maskEmail(email)}</>}
        footer={loginFooter}
      >
        <form onSubmit={onSubmitPassword} noValidate>
          <PasswordInput
            id="password"
            name="password"
            aria-label="Mật khẩu mới"
            placeholder="Mật khẩu mới"
            autoComplete="new-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            invalid={!!errors.password}
            aria-describedby={errors.password ? 'password-error' : undefined}
          />
          <PasswordStrength value={password} />
          <PasswordInput
            id="confirmPassword"
            name="confirmPassword"
            aria-label="Nhập lại mật khẩu"
            placeholder="Nhập lại mật khẩu"
            autoComplete="new-password"
            invalid={!!errors.confirmPassword}
            aria-describedby={errors.confirmPassword ? 'confirm-error' : undefined}
          />
          <ErrorText id="password-error">{errors.password}</ErrorText>
          <ErrorText id="confirm-error">{errors.confirmPassword ?? formError}</ErrorText>
          <Button type="submit" block disabled={pending} className="mt-4">
            {pending ? 'Đang lưu…' : 'Lưu mật khẩu'}
          </Button>
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard icon={CircleCheck} title="Đã đổi mật khẩu" lead="Bạn đã được đăng nhập bằng mật khẩu mới.">
      <Button block onClick={() => window.location.assign(next)}>
        Vào Go Meet
      </Button>
    </AuthCard>
  );
}
