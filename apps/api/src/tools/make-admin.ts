/**
 * Cấp / bỏ quyền quản trị (vào trang /admin). Dùng để tạo quản trị viên đầu tiên,
 * sau đó có thể cấp quyền cho người khác ngay trên trang /admin.
 *
 *   pnpm --filter @gg-meet/api admin <email>          cấp quyền quản trị
 *   pnpm --filter @gg-meet/api admin <email> revoke   bỏ quyền quản trị
 *
 * Chạy file đã build (pnpm dev hoặc pnpm build tạo ra). Trên server: node dist/tools/make-admin.js <email> [revoke]
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

async function main() {
  const [email, action] = process.argv.slice(2);
  if (!email || (action && action !== 'revoke')) {
    console.error('Cách dùng: admin <email> [revoke]');
    process.exit(1);
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
  try {
    const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
    if (!user) throw new Error(`Không có tài khoản ${email}. Đăng ký tài khoản trước rồi chạy lại`);
    const u = await prisma.user.update({ where: { id: user.id }, data: { role: action === 'revoke' ? 'USER' : 'ADMIN' } });
    console.log(`${u.email} (${u.displayName}): ${u.role === 'ADMIN' ? 'đã là quản trị viên' : 'đã bỏ quyền quản trị'}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
