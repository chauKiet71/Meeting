-- AlterTable
ALTER TABLE "TranslationSession" ADD COLUMN     "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[];
