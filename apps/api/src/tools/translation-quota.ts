/**
 * Bộ phận hỗ trợ xem / nâng cấp thời gian AI phiên dịch của một tài khoản.
 *
 *   pnpm --filter @gg-meet/api quota <email>               xem
 *   pnpm --filter @gg-meet/api quota <email> 1000          đặt hạn mức 1000 phút
 *   pnpm --filter @gg-meet/api quota <email> +60           cộng thêm 60 phút
 *   pnpm --filter @gg-meet/api quota <email> unlimited     không giới hạn
 *   pnpm --filter @gg-meet/api quota <email> reset         xoá số phút đã dùng
 *
 * Chạy file đã build (pnpm dev hoặc pnpm build tạo ra). Trên server: node dist/tools/translation-quota.js <email> [lệnh]
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

const fmt = (sec: number) => `${Math.floor(sec / 60)} phút ${sec % 60} giây`;

async function main() {
  const [email, action] = process.argv.slice(2);
  if (!email) {
    console.error('Cách dùng: quota <email> [số phút | +số phút | unlimited | reset]');
    process.exit(1);
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
  try {
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) throw new Error(`Không có tài khoản ${email}`);

    let data: { translationLimitSec?: number | null; translationUsedSec?: number } | null = null;
    if (action === 'unlimited') data = { translationLimitSec: null };
    else if (action === 'reset') data = { translationUsedSec: 0 };
    else if (action?.startsWith('+') && Number(action.slice(1)) > 0) {
      data = { translationLimitSec: (user.translationLimitSec ?? 0) + Math.round(Number(action.slice(1)) * 60) };
    } else if (action && Number(action) >= 0) data = { translationLimitSec: Math.round(Number(action) * 60) };
    else if (action) throw new Error(`Lệnh không hợp lệ: ${action}`);

    const u = data ? await prisma.user.update({ where: { id: user.id }, data }) : user;
    console.log(`${u.email} (${u.displayName})`);
    console.log(`  Hạn mức: ${u.translationLimitSec === null ? 'không giới hạn' : fmt(u.translationLimitSec)}`);
    console.log(`  Đã dùng: ${fmt(u.translationUsedSec)}`);
    if (data) console.log('  Đã cập nhật. Chủ phòng bật lại AI phiên dịch là dùng được.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
