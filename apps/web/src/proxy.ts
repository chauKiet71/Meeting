import { AUTH_COOKIE } from '@gg-meet/shared';
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_PATHS = ['/login', '/register'];

/**
 * Chặn sớm: chưa đăng nhập thì chuyển tới /login.
 * Đây chỉ kiểm tra cookie có tồn tại – api mới là nơi xác thực thật.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const loggedIn = request.cookies.has(AUTH_COOKIE);
  const isPublic = PUBLIC_PATHS.some((p) => pathname.startsWith(p));

  if (!loggedIn && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }
  if (loggedIn && isPublic) {
    return NextResponse.redirect(new URL('/', request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Bỏ qua /api: các request đó được chuyển tiếp sang api (next.config.ts), api tự kiểm tra đăng nhập
  matcher: ['/((?!api/|_next/static|_next/image|favicon.ico|.*\\.\\w+$).*)'],
};
