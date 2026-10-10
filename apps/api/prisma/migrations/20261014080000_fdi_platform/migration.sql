-- CreateEnum
CREATE TYPE "TrustTier" AS ENUM ('DIAMOND', 'GOLD', 'SILVER', 'BRONZE', 'UNRATED');

-- CreateEnum
CREATE TYPE "FactSource" AS ENUM ('REGISTRY', 'REKVIZITAI', 'ADMIN', 'ORG');

-- CreateEnum
CREATE TYPE "IdeaSectionKind" AS ENUM ('PROBLEM', 'SOLUTION', 'MONETIZATION', 'MARKET_RESEARCH', 'DESIGN_DOC', 'FINANCIALS', 'PORTFOLIO', 'PITCH_VIDEO');

-- CreateEnum
CREATE TYPE "GovLevel" AS ENUM ('LEAD', 'MEMBER', 'PARTNER', 'REGIONAL', 'IT_ADMIN');

-- CreateEnum
CREATE TYPE "VisitSector" AS ENUM ('FINTECH', 'LIFESCI', 'GBS', 'VC', 'OTHER');

-- CreateEnum
CREATE TYPE "VisitorType" AS ENUM ('COMPANY', 'CONSULTANT', 'INVESTOR');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('RFI_RECEIVED', 'PLANNED', 'IN_PROGRESS', 'AWAITING_FEEDBACK', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgendaKind" AS ENUM ('MEETING', 'ACTIVITY', 'FLIGHT', 'HOTEL', 'TRANSPORT', 'MEAL');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('NOT_REQUESTED', 'REQUESTED', 'CONFIRMED');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CostCategory" AS ENUM ('HOTEL', 'MEALS', 'TRANSPORT', 'VENUE', 'GIFTS', 'OTHER');

-- CreateEnum
CREATE TYPE "RfiStatus" AS ENUM ('NEW', 'ANSWERED', 'CLOSED');

-- CreateEnum
CREATE TYPE "GapCoverage" AS ENUM ('YES', 'PARTIAL', 'NO');

-- CreateEnum
CREATE TYPE "IssueStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'RESOLVED');

-- Business pages become organizations: COMPANY is renamed in place, so existing pages keep their category.
ALTER TYPE "PageKind" RENAME VALUE 'COMPANY' TO 'BUSINESS';
ALTER TYPE "PageKind" ADD VALUE IF NOT EXISTS 'GOVERNMENT_AGENCY';
ALTER TYPE "PageKind" ADD VALUE IF NOT EXISTS 'STARTUP_HUB';

-- AlterTable
ALTER TABLE "BusinessPage" ADD COLUMN     "address" TEXT,
ADD COLUMN     "companyCode" TEXT,
ADD COLUMN     "competitors" TEXT,
ADD COLUMN     "employees" INTEGER,
ADD COLUMN     "eventsVisibleTo" "AccountType"[] DEFAULT ARRAY['INVESTOR', 'BUSINESS', 'STARTUP', 'ENTREPRENEUR', 'GENERAL']::"AccountType"[],
ADD COLUMN     "foundedAt" TIMESTAMP(3),
ADD COLUMN     "isSample" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "legalForm" TEXT,
ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "marketResearch" TEXT,
ADD COLUMN     "naceCode" TEXT,
ADD COLUMN     "traction" TEXT,
ADD COLUMN     "trustComputedAt" TIMESTAMP(3),
ADD COLUMN     "trustScore" INTEGER,
ADD COLUMN     "trustTier" "TrustTier" NOT NULL DEFAULT 'UNRATED',
ADD COLUMN     "vatCode" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3),
ADD COLUMN     "verifiedBy" TEXT;

-- AlterTable
ALTER TABLE "ContactRequest" ADD COLUMN     "withConnection" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "verifiedInvestorAt" TIMESTAMP(3),
ADD COLUMN     "verifiedInvestorBy" TEXT;

-- CreateTable
CREATE TABLE "OrgFact" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "source" "FactSource" NOT NULL,
    "sourceUrl" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgFact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrgFinancial" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "revenueEur" INTEGER,
    "profitEur" INTEGER,
    "employees" INTEGER,
    "source" "FactSource" NOT NULL,
    "sourceUrl" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgFinancial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrustAssessment" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "tier" "TrustTier" NOT NULL,
    "breakdown" JSONB NOT NULL,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrustAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HubMembership" (
    "hubOrgId" TEXT NOT NULL,
    "startupOrgId" TEXT NOT NULL,
    "requestedById" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HubMembership_pkey" PRIMARY KEY ("hubOrgId","startupOrgId")
);

-- CreateTable
CREATE TABLE "OrgDocument" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdeaSection" (
    "id" TEXT NOT NULL,
    "ideaId" TEXT NOT NULL,
    "kind" "IdeaSectionKind" NOT NULL,
    "body" TEXT,
    "url" TEXT,
    "documentKey" TEXT,
    "documentName" TEXT,
    "locked" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdeaSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SectionAccess" (
    "requestId" TEXT NOT NULL,
    "kind" "IdeaSectionKind" NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SectionAccess_pkey" PRIMARY KEY ("requestId","kind")
);

-- CreateTable
CREATE TABLE "GovAccess" (
    "userId" TEXT NOT NULL,
    "level" "GovLevel" NOT NULL,
    "orgId" TEXT NOT NULL,
    "grantedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GovAccess_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "sector" "VisitSector" NOT NULL,
    "visitorType" "VisitorType" NOT NULL DEFAULT 'COMPANY',
    "goals" TEXT,
    "consultant" TEXT,
    "consultantFirm" TEXT,
    "location" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "VisitStatus" NOT NULL DEFAULT 'PLANNED',
    "rfiId" TEXT,
    "leadUserId" TEXT,
    "agendaFinalAt" TIMESTAMP(3),
    "shareTokenHash" TEXT,
    "npsScore" INTEGER,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitInstitution" (
    "visitId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "timePlaceConfirmedAt" TIMESTAMP(3),
    "timePlaceConfirmedBy" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitInstitution_pkey" PRIMARY KEY ("visitId","orgId")
);

-- CreateTable
CREATE TABLE "VisitDelegate" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "title" TEXT,
    "organization" TEXT,
    "userId" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitDelegate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgendaItem" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "startTime" TEXT,
    "endTime" TEXT,
    "kind" "AgendaKind" NOT NULL DEFAULT 'MEETING',
    "title" TEXT NOT NULL,
    "location" TEXT,
    "ownerOrgId" TEXT,
    "details" JSONB,
    "linkedOrgId" TEXT,
    "linkedUserId" TEXT,
    "linkedEventId" TEXT,
    "bookingStatus" "BookingStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
    "publicNote" TEXT,
    "internalNote" TEXT,
    "vipVisible" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgendaItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgendaProposal" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "proposedById" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "startTime" TEXT,
    "title" TEXT NOT NULL,
    "location" TEXT,
    "note" TEXT,
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "agendaItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgendaProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitEmail" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "recipients" TEXT[],
    "sentById" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitTask" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "assigneeId" TEXT,
    "assigneeLabel" TEXT,
    "dueDate" DATE,
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitDocument" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitCost" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "category" "CostCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "amountEur" INTEGER NOT NULL,
    "paidBy" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitHours" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "hours" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitHours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitStatusEvent" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "status" "VisitStatus" NOT NULL,
    "byId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitStatusEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgendaTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sector" "VisitSector" NOT NULL,
    "days" JSONB NOT NULL,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgendaTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rfi" (
    "id" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "contact" TEXT,
    "sector" "VisitSector" NOT NULL,
    "receivedAt" DATE NOT NULL,
    "questions" TEXT,
    "answer" TEXT,
    "status" "RfiStatus" NOT NULL DEFAULT 'NEW',
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Rfi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataHubSection" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "scope" TEXT,
    "completeness" INTEGER NOT NULL DEFAULT 0,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataHubSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataGap" (
    "id" TEXT NOT NULL,
    "need" TEXT NOT NULL,
    "coverage" "GapCoverage" NOT NULL,
    "priority" TEXT NOT NULL,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataGap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitSurvey" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "delegateId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "nps" INTEGER,
    "comment" TEXT,
    "respondedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitSurvey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstitutionFeedback" (
    "id" TEXT NOT NULL,
    "visitId" TEXT,
    "orgId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstitutionFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataIssue" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "reportedById" TEXT,
    "reportedBy" TEXT,
    "status" "IssueStatus" NOT NULL DEFAULT 'NEW',
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DataIssue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrgFact_orgId_field_observedAt_idx" ON "OrgFact"("orgId", "field", "observedAt");

-- CreateIndex
CREATE INDEX "OrgFinancial_orgId_year_observedAt_idx" ON "OrgFinancial"("orgId", "year", "observedAt");

-- CreateIndex
CREATE INDEX "TrustAssessment_orgId_computedAt_idx" ON "TrustAssessment"("orgId", "computedAt");

-- CreateIndex
CREATE UNIQUE INDEX "IdeaSection_ideaId_kind_key" ON "IdeaSection"("ideaId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_refNo_key" ON "Visit"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "Visit_shareTokenHash_key" ON "Visit"("shareTokenHash");

-- CreateIndex
CREATE INDEX "Visit_status_startDate_idx" ON "Visit"("status", "startDate");

-- CreateIndex
CREATE INDEX "VisitInstitution_orgId_idx" ON "VisitInstitution"("orgId");

-- CreateIndex
CREATE INDEX "VisitDelegate_visitId_idx" ON "VisitDelegate"("visitId");

-- CreateIndex
CREATE INDEX "VisitDelegate_userId_idx" ON "VisitDelegate"("userId");

-- CreateIndex
CREATE INDEX "AgendaItem_visitId_date_startTime_idx" ON "AgendaItem"("visitId", "date", "startTime");

-- CreateIndex
CREATE INDEX "AgendaProposal_visitId_status_idx" ON "AgendaProposal"("visitId", "status");

-- CreateIndex
CREATE INDEX "VisitTask_visitId_idx" ON "VisitTask"("visitId");

-- CreateIndex
CREATE INDEX "VisitStatusEvent_visitId_createdAt_idx" ON "VisitStatusEvent"("visitId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Rfi_refNo_key" ON "Rfi"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "VisitSurvey_tokenHash_key" ON "VisitSurvey"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessPage_companyCode_key" ON "BusinessPage"("companyCode");

-- AddForeignKey
ALTER TABLE "OrgFact" ADD CONSTRAINT "OrgFact_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgFinancial" ADD CONSTRAINT "OrgFinancial_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrustAssessment" ADD CONSTRAINT "TrustAssessment_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HubMembership" ADD CONSTRAINT "HubMembership_hubOrgId_fkey" FOREIGN KEY ("hubOrgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HubMembership" ADD CONSTRAINT "HubMembership_startupOrgId_fkey" FOREIGN KEY ("startupOrgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgDocument" ADD CONSTRAINT "OrgDocument_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IdeaSection" ADD CONSTRAINT "IdeaSection_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "Idea"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SectionAccess" ADD CONSTRAINT "SectionAccess_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ContactRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GovAccess" ADD CONSTRAINT "GovAccess_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GovAccess" ADD CONSTRAINT "GovAccess_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_rfiId_fkey" FOREIGN KEY ("rfiId") REFERENCES "Rfi"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitInstitution" ADD CONSTRAINT "VisitInstitution_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitInstitution" ADD CONSTRAINT "VisitInstitution_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "BusinessPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitDelegate" ADD CONSTRAINT "VisitDelegate_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaItem" ADD CONSTRAINT "AgendaItem_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaProposal" ADD CONSTRAINT "AgendaProposal_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitEmail" ADD CONSTRAINT "VisitEmail_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitTask" ADD CONSTRAINT "VisitTask_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitDocument" ADD CONSTRAINT "VisitDocument_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitCost" ADD CONSTRAINT "VisitCost_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitHours" ADD CONSTRAINT "VisitHours_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitStatusEvent" ADD CONSTRAINT "VisitStatusEvent_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitSurvey" ADD CONSTRAINT "VisitSurvey_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitSurvey" ADD CONSTRAINT "VisitSurvey_delegateId_fkey" FOREIGN KEY ("delegateId") REFERENCES "VisitDelegate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstitutionFeedback" ADD CONSTRAINT "InstitutionFeedback_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Checks the application relies on.
ALTER TABLE "BusinessPage" ADD CONSTRAINT "org_trust_score_range" CHECK ("trustScore" IS NULL OR "trustScore" BETWEEN 0 AND 100);
ALTER TABLE "Visit" ADD CONSTRAINT "visit_dates_order" CHECK ("endDate" >= "startDate");
ALTER TABLE "Visit" ADD CONSTRAINT "visit_nps_range" CHECK ("npsScore" IS NULL OR "npsScore" BETWEEN -100 AND 100);
ALTER TABLE "VisitSurvey" ADD CONSTRAINT "survey_nps_range" CHECK ("nps" IS NULL OR "nps" BETWEEN 0 AND 10);
ALTER TABLE "VisitCost" ADD CONSTRAINT "cost_amount_positive" CHECK ("amountEur" >= 0);
ALTER TABLE "VisitHours" ADD CONSTRAINT "hours_positive" CHECK ("hours" > 0 AND "hours" <= 24);
ALTER TABLE "DataHubSection" ADD CONSTRAINT "datahub_completeness_range" CHECK ("completeness" BETWEEN 0 AND 100);
ALTER TABLE "User" ADD CONSTRAINT "user_locale" CHECK ("locale" IN ('en', 'lt'));
