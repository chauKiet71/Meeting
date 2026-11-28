-- CreateEnum: quyền toàn hệ thống (khác MemberRole là quyền trong từng phòng)
CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN');

-- AlterTable: quản trị viên + khoá tài khoản
ALTER TABLE "User" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'USER',
ADD COLUMN "disabledAt" TIMESTAMP(3);
