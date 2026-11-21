import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI (migrate, studio) dùng kết nối TRỰC TIẾP tới Neon (DIRECT_URL, không có "-pooler"),
 * vì migration cần advisory lock mà PgBouncer không hỗ trợ.
 * Lúc chạy, app dùng kết nối qua pooler (DATABASE_URL) – xem src/prisma/prisma.service.ts.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '',
  },
});
