import { cn, hasCjk } from './cn';

const PALETTE = ['#9bd1c2', '#c9b8f0', '#f4c7a1', '#bfd3ce', '#f2b544', '#ff7a6b', '#8ab4ff'];

/** "Nguyễn Minh Anh" → "MA", "王芳" → "王" */
export function initialsOf(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  if (hasCjk(trimmed[0] ?? '')) return trimmed[0] ?? '?';
  const words = trimmed.split(/\s+/);
  return words
    .slice(-2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();
}

export function colorOf(seed: string): string {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length] ?? PALETTE[0]!;
}

export interface AvatarProps {
  name: string;
  /** Dùng để chọn màu cố định cho mỗi người (thường là userId) */
  seed?: string;
  size?: number;
  className?: string;
}

export function Avatar({ name, seed, size = 36, className }: AvatarProps) {
  const initials = initialsOf(name);
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center rounded-full font-bold text-ink',
        hasCjk(initials) && 'font-zh',
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: colorOf(seed ?? name) }}
    >
      {initials}
    </span>
  );
}
