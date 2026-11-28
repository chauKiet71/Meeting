/**
 * Tạo tài khoản test (email/mật khẩu) để thử đăng nhập, vào phòng họp nhiều người...
 *
 *   TEST_USERS_PASSWORD=... node dist/tools/seed-test-users.js [số lượng=10]
 *
 * Email: test1@ggmeet.test ... testN@ggmeet.test (domain .test không nhận mail thật).
 * Tài khoản đã có thì bỏ qua, không đổi mật khẩu. Mật khẩu đọc từ TEST_USERS_PASSWORD
 * (có thể đặt trong apps/api/.env.test-accounts — file .env.* không được commit).
 */
import { config } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '../generated/prisma/client';

config({ path: ['.env.test-accounts', '.env'] });

async function main() {
  const count = Number(process.argv[2] ?? 10);
  const password = process.env.TEST_USERS_PASSWORD ?? '';
  if (!Number.isInteger(count) || count < 1) throw new Error('Số lượng không hợp lệ');
  if (password.length < 8 || password.length > 72) throw new Error('TEST_USERS_PASSWORD cần 8–72 ký tự');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL ?? '' }) });
  try {
    const passwordHash = await bcrypt.hash(password, 10);
    for (let i = 1; i <= count; i++) {
      const email = `test${i}@ggmeet.test`;
      const exists = await prisma.user.findUnique({ where: { email } });
      if (exists) {
        console.log(`  = ${email} (đã có, bỏ qua)`);
        continue;
      }
      await prisma.user.create({ data: { email, displayName: `Test User ${i}`, passwordHash } });
      console.log(`  + ${email}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
