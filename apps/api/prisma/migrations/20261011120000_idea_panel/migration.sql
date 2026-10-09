-- The anonymous deal flow becomes the Idea Panel. Refuses to run if any deal-flow data exists,
-- so nothing real is dropped by accident.
DO $$
BEGIN
  IF (SELECT count(*) FROM "StartupProfile") + (SELECT count(*) FROM "InvestorFirm") + (SELECT count(*) FROM "CandidateProspect") > 0 THEN
    RAISE EXCEPTION 'Deal-flow records exist; export or delete them before switching to the Idea Panel';
  END IF;
END $$;

CREATE TYPE "IdeaKind" AS ENUM ('PITCH', 'PATENT', 'CONCEPT');

CREATE TYPE "IdeaVisibility" AS ENUM ('PUBLIC', 'PRIVATE', 'UNLISTED');

CREATE TYPE "IdeaStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'REMOVED');

CREATE TYPE "ContactStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CLOSED_BY_AUTHOR');

ALTER TABLE "StartupProfile" DROP CONSTRAINT "StartupProfile_ownerUserId_fkey";

ALTER TABLE "FundraisingOpportunity" DROP CONSTRAINT "FundraisingOpportunity_startupProfileId_fkey";

ALTER TABLE "InvestorMembership" DROP CONSTRAINT "InvestorMembership_investorFirmId_fkey";

ALTER TABLE "InvestorMembership" DROP CONSTRAINT "InvestorMembership_userId_fkey";

ALTER TABLE "FirmDailyRequestCount" DROP CONSTRAINT "FirmDailyRequestCount_investorFirmId_fkey";

ALTER TABLE "IntroductionRequest" DROP CONSTRAINT "IntroductionRequest_startupProfileId_fkey";

ALTER TABLE "IntroductionRequest" DROP CONSTRAINT "IntroductionRequest_opportunityId_fkey";

ALTER TABLE "IntroductionRequest" DROP CONSTRAINT "IntroductionRequest_investorFirmId_fkey";

ALTER TABLE "IntroductionRequest" DROP CONSTRAINT "IntroductionRequest_requestedByUserId_fkey";

ALTER TABLE "Disclosure" DROP CONSTRAINT "Disclosure_introductionRequestId_fkey";

ALTER TABLE "PitchDeck" DROP CONSTRAINT "PitchDeck_startupProfileId_fkey";

ALTER TABLE "PitchDeck" DROP CONSTRAINT "PitchDeck_opportunityId_fkey";

ALTER TABLE "DeckAccess" DROP CONSTRAINT "DeckAccess_introductionRequestId_fkey";

ALTER TABLE "DeckAccess" DROP CONSTRAINT "DeckAccess_pitchDeckId_fkey";

ALTER TABLE "ClaimInvitation" DROP CONSTRAINT "ClaimInvitation_prospectId_fkey";

DROP TABLE "StartupProfile";

DROP TABLE "FundraisingOpportunity";

DROP TABLE "InvestorFirm";

DROP TABLE "InvestorMembership";

DROP TABLE "FirmDailyRequestCount";

DROP TABLE "IntroductionRequest";

DROP TABLE "Disclosure";

DROP TABLE "PitchDeck";

DROP TABLE "DeckAccess";

DROP TABLE "CandidateProspect";

DROP TABLE "ClaimInvitation";

DROP TYPE "VisibilityStatus";

DROP TYPE "FundraisingStatus";

DROP TYPE "AmountMode";

DROP TYPE "OpportunityStatus";

DROP TYPE "MembershipRole";

DROP TYPE "MembershipStatus";

DROP TYPE "RequestStatus";

DROP TYPE "ProspectStatus";

CREATE TABLE "Idea" (
    "id" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "pageId" TEXT,
    "kind" "IdeaKind" NOT NULL,
    "visibility" "IdeaVisibility" NOT NULL DEFAULT 'PUBLIC',
    "status" "IdeaStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "summary" TEXT NOT NULL,
    "sector" "Sector" NOT NULL,
    "sectorTags" "Sector"[],
    "country" "Country" NOT NULL,
    "stage" "FundingStage",
    "raising" BOOLEAN NOT NULL DEFAULT false,
    "amountMinEur" INTEGER,
    "amountMaxEur" INTEGER,
    "useOfFunds" TEXT,
    "tractionSummary" TEXT,
    "teamSize" INTEGER,
    "patentStatus" TEXT,
    "title" TEXT NOT NULL,
    "fullDescription" TEXT NOT NULL,
    "companyName" TEXT,
    "website" TEXT,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT,
    "linkedinUrl" TEXT,
    "patentNumber" TEXT,
    "unlistedTokenHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Idea_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IdeaInvite" (
    "ideaId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdeaInvite_pkey" PRIMARY KEY ("ideaId","userId")
);

CREATE TABLE "ContactRequest" (
    "id" TEXT NOT NULL,
    "ideaId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "note" TEXT,
    "status" "ContactStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IdeaDisclosure" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "title" BOOLEAN NOT NULL DEFAULT false,
    "fullDescription" BOOLEAN NOT NULL DEFAULT false,
    "companyName" BOOLEAN NOT NULL DEFAULT false,
    "website" BOOLEAN NOT NULL DEFAULT false,
    "contactEmail" BOOLEAN NOT NULL DEFAULT false,
    "contactPhone" BOOLEAN NOT NULL DEFAULT false,
    "linkedinUrl" BOOLEAN NOT NULL DEFAULT false,
    "patentNumber" BOOLEAN NOT NULL DEFAULT false,
    "authorProfile" BOOLEAN NOT NULL DEFAULT false,
    "preferredFollowUp" "FollowUpChannel" NOT NULL DEFAULT 'EMAIL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdeaDisclosure_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "IdeaDocument" (
    "id" TEXT NOT NULL,
    "ideaId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replacedAt" TIMESTAMP(3),

    CONSTRAINT "IdeaDocument_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DocumentAccess" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "status" "GrantStatus" NOT NULL DEFAULT 'ACTIVE',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "DocumentAccess_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContactRequestDay" (
    "userId" TEXT NOT NULL,
    "localDate" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ContactRequestDay_pkey" PRIMARY KEY ("userId","localDate")
);

CREATE UNIQUE INDEX "Idea_unlistedTokenHash_key" ON "Idea"("unlistedTokenHash");

CREATE INDEX "Idea_status_visibility_publishedAt_idx" ON "Idea"("status", "visibility", "publishedAt");

CREATE INDEX "ContactRequest_ideaId_status_idx" ON "ContactRequest"("ideaId", "status");

CREATE INDEX "ContactRequest_requesterId_createdAt_idx" ON "ContactRequest"("requesterId", "createdAt");

CREATE UNIQUE INDEX "IdeaDisclosure_requestId_key" ON "IdeaDisclosure"("requestId");

ALTER TABLE "Idea" ADD CONSTRAINT "Idea_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Idea" ADD CONSTRAINT "Idea_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "BusinessPage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "IdeaInvite" ADD CONSTRAINT "IdeaInvite_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ContactRequest" ADD CONSTRAINT "ContactRequest_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ContactRequest" ADD CONSTRAINT "ContactRequest_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IdeaDisclosure" ADD CONSTRAINT "IdeaDisclosure_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ContactRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "IdeaDocument" ADD CONSTRAINT "IdeaDocument_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DocumentAccess" ADD CONSTRAINT "DocumentAccess_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ContactRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DocumentAccess" ADD CONSTRAINT "DocumentAccess_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "IdeaDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One open contact request per person per idea, and one current document per idea.
CREATE UNIQUE INDEX "one_open_contact_request" ON "ContactRequest"("ideaId", "requesterId") WHERE "status" IN ('PENDING', 'ACCEPTED');
CREATE UNIQUE INDEX "one_current_idea_document" ON "IdeaDocument"("ideaId") WHERE "replacedAt" IS NULL;
ALTER TABLE "Idea" ADD CONSTRAINT "idea_amount_range" CHECK ("amountMinEur" IS NULL OR "amountMaxEur" IS NULL OR "amountMinEur" <= "amountMaxEur");
