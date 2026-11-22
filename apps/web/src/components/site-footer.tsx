import { cn } from '@gg-meet/ui-web';
import Link from 'next/link';
import { FOOTER_LINKS } from '@/lib/site';

/** Chân trang dùng chung: bản quyền và các trang chính sách. Đường kẻ trên chạy hết chiều ngang màn hình. */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer
      className={cn(
        'flex flex-col-reverse items-center gap-3 border-t border-line px-5 py-5 text-[13px] text-mist sm:flex-row sm:justify-between sm:px-[clamp(20px,6vw,96px)]',
        className,
      )}
    >
      <p>© {new Date().getFullYear()} Go Meet</p>
      <nav aria-label="Chính sách và liên hệ">
        <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2">
          {FOOTER_LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="hover:text-paper hover:underline hover:underline-offset-4">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  );
}
