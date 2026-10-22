-- AlterEnum
ALTER TYPE "SourceType" ADD VALUE IF NOT EXISTS 'CRAWL';

-- AlterTable
ALTER TABLE "EventSource" ADD COLUMN "crawlConfig" JSONB;
