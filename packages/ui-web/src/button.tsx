import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 font-semibold whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lang-vi',
  {
    variants: {
      variant: {
        primary: 'bg-ink text-paper hover:bg-ink-3',
        outline: 'border-[1.5px] border-paper-2 bg-white text-ink hover:border-ink',
        light: 'bg-paper text-ink hover:bg-paper-2',
        danger: 'bg-danger text-white hover:brightness-110',
        dangerSoft: 'bg-danger/15 text-[#ff9a9d] hover:bg-danger/25',
        ghost: 'text-mist hover:bg-ink-3 hover:text-paper',
      },
      size: {
        sm: 'h-9 rounded-lg px-3.5 text-[13.5px]',
        md: 'h-[46px] rounded-lg px-5',
        lg: 'h-[52px] rounded-[14px] px-[22px]',
        pill: 'h-12 rounded-full px-[22px]',
      },
      block: { true: 'w-full' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, block, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size, block }), className)} {...props} />;
}
