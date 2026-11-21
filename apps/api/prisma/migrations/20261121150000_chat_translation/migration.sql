-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "chatTranslation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "chatLanguageA" TEXT NOT NULL DEFAULT 'zh',
ADD COLUMN     "chatLanguageB" TEXT NOT NULL DEFAULT 'vi';

-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN     "sourceLang" TEXT,
ADD COLUMN     "targetLang" TEXT,
ADD COLUMN     "translatedText" TEXT;
