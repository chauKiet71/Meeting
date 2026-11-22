-- AlterTable
ALTER TABLE "User" ADD COLUMN     "translationLimitSec" INTEGER DEFAULT 300,
ADD COLUMN     "translationUsedSec" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "TranslationSession" ADD COLUMN     "billedUserId" TEXT,
ADD COLUMN     "lastBilledAt" TIMESTAMP(3);
