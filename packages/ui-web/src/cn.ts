import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Gộp class Tailwind, class sau ghi đè class trước */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

const CJK = /[㐀-鿿豈-﫿]/;

/** Chữ Trung/Nhật dùng font Noto Sans SC */
export const hasCjk = (text: string): boolean => CJK.test(text);
