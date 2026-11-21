import { cva, type VariantProps } from 'class-variance-authority';
import { Lock } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

const iconButtonVariants = cva(
  'relative grid size-12 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lang-vi disabled:opacity-60',
  {
    variants: {
      variant: {
        default: 'bg-ink-3 text-paper hover:bg-line',
        danger: 'bg-danger text-white hover:brightness-110',
        active: 'bg-paper text-ink',
        locked: 'cursor-not-allowed bg-ink-2 text-[#5e7f7b]',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'>,
    VariantProps<typeof iconButtonVariants> {
  /** Nhãn cho trình đọc màn hình và tooltip */
  label: string;
  /** Hiện huy hiệu ổ khóa (quyền bị chủ phòng khóa) */
  locked?: boolean;
}

export function IconButton({ label, variant, locked, className, children, type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      aria-disabled={locked || undefined}
      className={cn(iconButtonVariants({ variant: locked ? 'locked' : variant }), className)}
      {...props}
    >
      {children}
      {locked && (
        <span className="absolute -right-0.5 -bottom-0.5 grid size-[18px] place-items-center rounded-full bg-lang-vi text-ink">
          <Lock size={11} strokeWidth={2.6} aria-hidden />
        </span>
      )}
    </button>
  );
}
