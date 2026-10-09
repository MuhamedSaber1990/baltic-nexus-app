CREATE TYPE "EventOrigin" AS ENUM ('EXTERNAL', 'NATIVE');

CREATE TYPE "EventVisibility" AS ENUM ('PUBLIC', 'PRIVATE');

CREATE TYPE "GuestListVisibility" AS ENUM ('ATTENDEES', 'ORGANIZER_ONLY');

CREATE TYPE "AttendanceStatus" AS ENUM ('GOING', 'REGISTERED', 'WAITLISTED', 'CHECKED_IN', 'CANCELLED');

CREATE TYPE "AttendanceSource" AS ENUM ('SELF_DECLARED', 'REGISTRATION', 'INVITE', 'ACCESS_CODE');

ALTER TABLE "Event" ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "capacity" INTEGER,
ADD COLUMN     "feedbackRequestedAt" TIMESTAMP(3),
ADD COLUMN     "guestListVisibility" "GuestListVisibility" NOT NULL DEFAULT 'ATTENDEES',
ADD COLUMN     "organizerPageId" TEXT,
ADD COLUMN     "origin" "EventOrigin" NOT NULL DEFAULT 'EXTERNAL',
ADD COLUMN     "registrationClosesAt" TIMESTAMP(3),
ADD COLUMN     "visibility" "EventVisibility" NOT NULL DEFAULT 'PUBLIC',
ADD COLUMN     "waitlistEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "EventAttendance" (
    "eventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "source" "AttendanceSource" NOT NULL,
    "listed" BOOLEAN NOT NULL DEFAULT true,
    "checkedInAt" TIMESTAMP(3),
    "checkedInById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventAttendance_pkey" PRIMARY KEY ("eventId","userId")
);

CREATE TABLE "EventAccessCode" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "label" TEXT,
    "createdById" TEXT NOT NULL,
    "usedByUserId" TEXT,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventAccessCode_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EventInvite" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "userId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "invitedById" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventInvite_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PersonBookmark" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonBookmark_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EventAttendance_eventId_status_createdAt_idx" ON "EventAttendance"("eventId", "status", "createdAt");

CREATE INDEX "EventAttendance_userId_status_idx" ON "EventAttendance"("userId", "status");

CREATE UNIQUE INDEX "EventAccessCode_codeHash_key" ON "EventAccessCode"("codeHash");

CREATE INDEX "EventAccessCode_eventId_idx" ON "EventAccessCode"("eventId");

CREATE UNIQUE INDEX "EventInvite_tokenHash_key" ON "EventInvite"("tokenHash");

CREATE INDEX "EventInvite_email_idx" ON "EventInvite"("email");

CREATE UNIQUE INDEX "EventInvite_eventId_email_key" ON "EventInvite"("eventId", "email");

CREATE INDEX "PersonBookmark_ownerId_eventId_idx" ON "PersonBookmark"("ownerId", "eventId");

ALTER TABLE "Event" ADD CONSTRAINT "Event_organizerPageId_fkey" FOREIGN KEY ("organizerPageId") REFERENCES "BusinessPage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "EventAttendance" ADD CONSTRAINT "EventAttendance_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EventAttendance" ADD CONSTRAINT "EventAttendance_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EventAccessCode" ADD CONSTRAINT "EventAccessCode_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EventInvite" ADD CONSTRAINT "EventInvite_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PersonBookmark" ADD CONSTRAINT "PersonBookmark_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PersonBookmark" ADD CONSTRAINT "PersonBookmark_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Native events need an end time, and a capacity must be positive.
ALTER TABLE "Event" ADD CONSTRAINT "native_event_has_end" CHECK ("origin" <> 'NATIVE' OR "endsAt" IS NOT NULL);
ALTER TABLE "Event" ADD CONSTRAINT "capacity_positive" CHECK ("capacity" IS NULL OR "capacity" > 0);
-- One bookmark per person per event (or per person overall when no event).
CREATE UNIQUE INDEX "one_bookmark" ON "PersonBookmark"("ownerId", "targetUserId", "eventId") NULLS NOT DISTINCT;
