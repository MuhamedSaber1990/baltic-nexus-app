-- Accounts are identified by email (sign-in codes and passwords) instead of Google/Microsoft identities.
-- Existing users keep their id, sessions and data; their email becomes the key.

CREATE TYPE "AccountType" AS ENUM ('GENERAL', 'INVESTOR', 'BUSINESS', 'STARTUP', 'ENTREPRENEUR');
CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');
CREATE TYPE "OtpPurpose" AS ENUM ('SIGN_IN', 'RESET');

ALTER TABLE "User"
  ADD COLUMN "accountType" "AccountType" NOT NULL DEFAULT 'GENERAL',
  ADD COLUMN "failedLogins" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "isDemo" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lockedUntil" TIMESTAMP(3),
  ADD COLUMN "onboardedAt" TIMESTAMP(3),
  ADD COLUMN "passwordHash" TEXT,
  ADD COLUMN "passwordSetAt" TIMESTAMP(3);

-- Carry the demo marker over before the provider column goes.
UPDATE "User" SET "isDemo" = true WHERE "authProvider" = 'DEMO';

-- Emails become the identity: store them trimmed and lower-case, and refuse to continue if two accounts share one.
UPDATE "User" SET "email" = lower(trim("email"));
DO $$
BEGIN
  IF (SELECT count(*) FROM "User") <> (SELECT count(DISTINCT "email") FROM "User") THEN
    RAISE EXCEPTION 'Two accounts share an email address; merge them before switching to email sign-in';
  END IF;
END $$;

-- Admins already know the platform; everyone else completes the new onboarding on their next visit.
UPDATE "User" SET "onboardedAt" = now() WHERE "platformRole" = 'ADMIN';

DROP INDEX "User_email_idx";
DROP INDEX "User_authProvider_providerSubject_key";
ALTER TABLE "User" DROP COLUMN "authProvider", DROP COLUMN "providerSubject";
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
ALTER TABLE "User" ADD CONSTRAINT "email_lowercase" CHECK ("email" = lower("email"));

ALTER TABLE "Session"
  ADD COLUMN "authMethod" TEXT NOT NULL DEFAULT 'CODE',
  ADD COLUMN "stepUpUntil" TIMESTAMP(3);

DROP TABLE "OAuthState";
DROP TYPE "AuthProvider";

CREATE TABLE "Profile" (
    "userId" TEXT NOT NULL,
    "headline" TEXT,
    "bio" TEXT,
    "city" TEXT,
    "country" TEXT,
    "linkedinUrl" TEXT,
    "interests" TEXT[],
    "goals" TEXT[],
    "industry" TEXT,
    "discoverable" BOOLEAN NOT NULL DEFAULT true,
    "listedInGuestLists" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Profile_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "RoleApplication" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestedType" "AccountType" NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "organization" TEXT,
    "website" TEXT,
    "linkedinUrl" TEXT,
    "note" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RoleApplication_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OtpCode" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" "OtpPurpose" NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OtpCode_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "RoleApplication_status_createdAt_idx" ON "RoleApplication"("status", "createdAt");
CREATE INDEX "RoleApplication_userId_idx" ON "RoleApplication"("userId");
CREATE INDEX "OtpCode_email_purpose_createdAt_idx" ON "OtpCode"("email", "purpose", "createdAt");
-- At most one pending application per person.
CREATE UNIQUE INDEX "one_pending_application" ON "RoleApplication"("userId") WHERE "status" = 'PENDING';

ALTER TABLE "Profile" ADD CONSTRAINT "Profile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RoleApplication" ADD CONSTRAINT "RoleApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
