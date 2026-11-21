import type { Metadata } from 'next';
import { Be_Vietnam_Pro, Noto_Sans_SC } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const beVietnam = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-be-vietnam',
  display: 'swap',
});

const notoSc = Noto_Sans_SC({
  weight: ['400', '500', '700'],
  variable: '--font-noto-sc',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  title: { default: 'Song Ngữ Meet', template: '%s – Song Ngữ Meet' },
  description: 'Họp trực tuyến tối đa 1000 người, có AI phiên dịch',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className={`${beVietnam.variable} ${notoSc.variable}`}>
      <body className="min-h-dvh bg-ink font-sans text-paper antialiased">{children}</body>
    </html>
  );
}
