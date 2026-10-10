-- CreateEnum
CREATE TYPE "FeedbackKind" AS ENUM ('EVENT', 'MEETING');

-- CreateEnum
CREATE TYPE "FeedbackOutcome" AS ENUM ('NONE', 'FOLLOW_UP_MEETING', 'PARTNERSHIP', 'INVESTMENT_TALKS', 'HIRING', 'OTHER');

-- AlterTable
ALTER TABLE "Meeting" ADD COLUMN     "feedbackRequestedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "FeedbackRequest" (
    "id" TEXT NOT NULL,
    "kind" "FeedbackKind" NOT NULL,
    "userId" TEXT NOT NULL,
    "eventId" TEXT,
    "meetingId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "rating" INTEGER,
    "comment" TEXT,
    "shareWithOrganizer" BOOLEAN NOT NULL DEFAULT true,
    "usefulContacts" INTEGER,
    "outcome" "FeedbackOutcome",

    CONSTRAINT "FeedbackRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeedbackRequest_tokenHash_key" ON "FeedbackRequest"("tokenHash");

-- CreateIndex
CREATE INDEX "FeedbackRequest_userId_respondedAt_idx" ON "FeedbackRequest"("userId", "respondedAt");

-- CreateIndex
CREATE INDEX "FeedbackRequest_kind_createdAt_idx" ON "FeedbackRequest"("kind", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FeedbackRequest_eventId_userId_key" ON "FeedbackRequest"("eventId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "FeedbackRequest_meetingId_userId_key" ON "FeedbackRequest"("meetingId", "userId");

-- AddForeignKey
ALTER TABLE "FeedbackRequest" ADD CONSTRAINT "FeedbackRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackRequest" ADD CONSTRAINT "FeedbackRequest_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackRequest" ADD CONSTRAINT "FeedbackRequest_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A request is about exactly one event or one meeting, matching its kind; answers stay in range.
ALTER TABLE "FeedbackRequest" ADD CONSTRAINT "feedback_subject" CHECK (
  ("kind" = 'EVENT' AND "eventId" IS NOT NULL AND "meetingId" IS NULL) OR ("kind" = 'MEETING' AND "meetingId" IS NOT NULL AND "eventId" IS NULL));
ALTER TABLE "FeedbackRequest" ADD CONSTRAINT "feedback_rating_range" CHECK ("rating" IS NULL OR "rating" BETWEEN 1 AND 5);
ALTER TABLE "FeedbackRequest" ADD CONSTRAINT "feedback_contacts_range" CHECK ("usefulContacts" IS NULL OR "usefulContacts" BETWEEN 0 AND 1000);
ALTER TABLE "FeedbackRequest" ADD CONSTRAINT "feedback_answered_has_rating" CHECK ("respondedAt" IS NULL OR "rating" IS NOT NULL);
