-- AlterTable
ALTER TABLE "EmailNotification" ADD COLUMN     "notBefore" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "EmailNotification_status_sentAt_idx" ON "EmailNotification"("status", "sentAt");

-- CreateIndex
CREATE INDEX "EmailNotification_recipient_idx" ON "EmailNotification"("recipient");

