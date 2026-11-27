import { AUTH_COOKIE } from '@gg-meet/shared';
import { NextResponse, type NextRequest } from 'next/server';
import { FOOTER_LINKS } from '@/lib/site';

const AUTH_PATHS = ['/login', '/register', '/forgot-password'];
/** Trang chính sách trong footer: ai cũng xem được, kể cả khi chưa đăng nhập */
const POLICY_PATHS: string[] = FOOTER_LINKS.map((l) => l.href);

/**
 * Chặn sớm: chưa đăng nhập thì chuyển tới /login (trừ trang chủ và trang chính sách, khách vẫn xem được).
 * Đây chỉ kiểm tra cookie có tồn tại – api mới là nơi xác thực thật.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = request.cookies.has(AUTH_COOKIE);
  const isAuthPage = AUTH_PATHS.some((p) => pathname.startsWith(p));
  const isPublic = isAuthPage || pathname === '/' || POLICY_PATHS.includes(pathname);

  if (!loggedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  if (loggedIn && isAuthPage) {
    return NextResponse.redirect(new URL('/', request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Bỏ qua /api: các request đó được chuyển tiếp sang api (next.config.ts), api tự kiểm tra đăng nhập
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|.*\\.\\w+$).*)'],
};
