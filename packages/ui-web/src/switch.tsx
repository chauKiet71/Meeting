import { cn } from './cn';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}

export function Switch({ checked, onCheckedChange, label, disabled }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative h-6 w-[42px] shrink-0 rounded-full transition-colors disabled:opacity-50',
        'after:absolute after:top-[3px] after:left-[3px] after:size-[18px] after:rounded-full after:bg-paper after:transition-transform',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lang-vi',
        checked ? 'bg-ok after:translate-x-[18px]' : 'bg-line',
      )}
    />
  );
}
