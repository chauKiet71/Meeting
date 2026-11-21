import { AUTH_COOKIE, type RoomDto, type UserDto } from '@gg-meet/shared';
import { cookies } from 'next/headers';
import { HomeView, type HomeInitial } from '@/components/home-view';

/** Server web gọi thẳng api nội bộ (giống rewrites trong next.config.ts) */
const API_URL = `${(process.env.API_INTERNAL_URL ?? 'http://localhost:4000').replace(/\/+$/, '')}/api`;

/**
 * Lấy trạng thái đăng nhập ngay trên server để trang chủ hiện đúng từ lần render đầu,
 * không nháy từ "khách" sang "đã đăng nhập" (hoặc ngược lại) sau khi trình duyệt gọi api.
 */
async function loadInitial(): Promise<HomeInitial | undefined> {
  const token = (await cookies()).get(AUTH_COOKIE)?.value;
  if (!token) return { user: null, rooms: null, staleCookie: false };

  const headers = { cookie: `${AUTH_COOKIE}=${encodeURIComponent(token)}` };
  try {
    const [meRes, roomsRes] = await Promise.all([
      fetch(`${API_URL}/auth/me`, { headers, cache: 'no-store' }),
      fetch(`${API_URL}/rooms`, { headers, cache: 'no-store' }),
    ]);
    // Cookie hết hạn: hiện như khách, trình duyệt sẽ xoá cookie cũ
    if (meRes.status === 401) return { user: null, rooms: null, staleCookie: true };
    if (!meRes.ok) return undefined;
    const user = (await meRes.json()) as UserDto;
    const rooms = roomsRes.ok ? ((await roomsRes.json()) as RoomDto[]) : [];
    return { user, rooms, staleCookie: false };
  } catch {
    return undefined; // api không phản hồi: để trình duyệt tự tải như trước
  }
}

export default async function HomePage() {
  return <HomeView initial={await loadInitial()} />;
}
