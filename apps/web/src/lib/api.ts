import { ApiError, createApiClient } from '@gg-meet/api-client';
import type { MemberRole } from '@gg-meet/shared';

export const api = createApiClient(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api');

export const ROLE_LABEL: Record<MemberRole, string> = {
  HOST: 'Chủ phòng',
  CO_HOST: 'Đồng chủ phòng',
  MEMBER: 'Thành viên',
};

export const isUnauthorized = (e: unknown): boolean => e instanceof ApiError && e.status === 401;

export const errorMessage = (e: unknown): string =>
  e instanceof ApiError ? e.message : 'Không kết nối được máy chủ. Kiểm tra api đã chạy chưa.';

/** Phiên hết hạn: xoá cookie rồi đưa về trang đăng nhập (tránh vòng lặp chuyển hướng) */
export async function goToLogin(next?: string): Promise<void> {
  await api.auth.logout().catch(() => undefined);
  window.location.assign(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
}

/** Chỉ cho chuyển hướng tới đường dẫn nội bộ */
export function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export const formatTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

/** Lỗi zod → { tên trường: thông báo đầu tiên } */
export function fieldErrors(issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>) {
  const out: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? '');
    out[key] ??= issue.message;
  }
  return out;
}
