import { Brand } from '@gg-meet/ui-web';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site-footer';

/** Khung chung cho các trang chính sách: cùng nền mực, header và footer với trang chủ */
export default function LegalLayout({ children }: { children: ReactNode }) {
  const pad = 'px-5 sm:px-[clamp(20px,6vw,96px)]';
  return (
    <div className="flex min-h-dvh flex-col bg-ink text-paper">
      <header className={`flex items-center justify-between border-b border-line py-5 ${pad}`}>
        <Link href="/" aria-label="Về trang chủ Go Meet">
          <Brand tone="dark" />
        </Link>
        <Link href="/" className="rounded-lg px-2 py-1.5 text-sm font-semibold text-mist hover:text-paper">
          Về trang chủ
        </Link>
      </header>

      <main className={`flex-1 py-12 sm:py-16 ${pad}`}>
        <article className="mx-auto max-w-[68ch] text-[15.5px] leading-[1.75] text-[#c9d8d4] [&_a]:text-paper [&_a]:underline [&_a]:underline-offset-4 [&_h1]:text-[clamp(28px,3.4vw,40px)] [&_h1]:leading-tight [&_h1]:font-extrabold [&_h1]:tracking-[-0.03em] [&_h1]:text-paper [&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-paper [&_li]:mt-1.5 [&_p]:mt-3 [&_strong]:text-paper [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
          {children}
        </article>
      </main>

      <SiteFooter />
    </div>
  );
}
