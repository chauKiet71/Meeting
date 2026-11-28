import type { Metadata } from 'next';
import { AdminView } from '@/components/admin/admin-view';

export const metadata: Metadata = { title: 'Quản trị', robots: { index: false } };

/** Trang quản trị. Chưa đăng nhập thì proxy.ts chuyển tới /login; api kiểm tra quyền ADMIN thật sự */
export default function AdminPage() {
  return <AdminView />;
}
