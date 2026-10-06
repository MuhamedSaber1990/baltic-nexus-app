-- CreateEnum
CREATE TYPE "AuthProvider" AS ENUM ('GOOGLE', 'MICROSOFT', 'DEMO');

-- CreateEnum
CREATE TYPE "PlatformRole" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'REVIEW', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "Country" AS ENUM ('EE', 'LV', 'LT', 'FI', 'SE', 'NO', 'DK', 'PL', 'DE', 'GB', 'US', 'OTHER');

-- CreateEnum
CREATE TYPE "Sector" AS ENUM ('AI_DATA', 'SOFTWARE_SAAS', 'FINTECH', 'HEALTH_LIFE_SCIENCES', 'CLIMATE_ENERGY', 'MANUFACTURING_HARDWARE', 'MOBILITY_LOGISTICS', 'CONSUMER_RETAIL', 'FOOD_AGRICULTURE', 'CYBERSECURITY', 'OTHER');

-- CreateEnum
CREATE TYPE "FundingStage" AS ENUM ('IDEA', 'PRE_SEED', 'SEED', 'SERIES_A', 'SERIES_B_PLUS', 'OTHER');

-- CreateEnum
CREATE TYPE "VisibilityStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'REMOVED');

-- CreateEnum
CREATE TYPE "FundraisingStatus" AS ENUM ('CURRENTLY_FUNDRAISING', 'NOT_CURRENTLY_FUNDRAISING');

-- CreateEnum
CREATE TYPE "AmountMode" AS ENUM ('EXACT', 'RANGE');

-- CreateEnum
CREATE TYPE "OpportunityStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "MembershipRole" AS ENUM ('ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('INVITED', 'ACTIVE', 'REMOVED');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'CLOSED_BY_STARTUP');

-- CreateEnum
CREATE TYPE "FollowUpChannel" AS ENUM ('EMAIL', 'PHONE', 'VIRTUAL_MEETING', 'IN_PERSON_MEETING');

-- CreateEnum
CREATE TYPE "GrantStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "ProspectStatus" AS ENUM ('UNCLAIMED', 'INVITED', 'CLAIMED', 'DECLINED', 'DO_NOT_CONTACT', 'EXPIRED');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('ICAL', 'RSS', 'API', 'PARTNER_FEED', 'ORGANIZER_SUBMISSION', 'MANUAL');

-- CreateEnum
CREATE TYPE "SourceStatus" AS ENUM ('CANDIDATE', 'APPROVED', 'PAUSED', 'REJECTED');

-- CreateEnum
CREATE TYPE "RawStatus" AS ENUM ('PUBLISHED', 'MERGED', 'HELD', 'REVIEW');

-- CreateEnum
CREATE TYPE "EventFormat" AS ENUM ('IN_PERSON', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "PriceType" AS ENUM ('FREE', 'PAID', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('PENDING_REVIEW', 'PUBLISHED', 'UNPUBLISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DuplicateStatus" AS ENUM ('PENDING', 'MERGED', 'NOT_DUPLICATE');

-- CreateEnum
CREATE TYPE "DigestFrequency" AS ENUM ('NONE', 'WEEKLY');

-- CreateEnum
CREATE TYPE "ReportReason" AS ENUM ('WRONG_DETAILS', 'CHANGED', 'CANCELLED', 'DUPLICATE', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "HostRole" AS ENUM ('COORDINATOR', 'HOST_ADMIN');

-- CreateEnum
CREATE TYPE "PartnerType" AS ENUM ('UNIVERSITY', 'AGENCY', 'VC', 'ACCELERATOR', 'CORPORATE', 'STARTUP', 'PUBLIC_SECTOR', 'OTHER');

-- CreateEnum
CREATE TYPE "GuestType" AS ENUM ('INVESTOR', 'CONSULTANT', 'DELEGATION', 'OTHER');

-- CreateEnum
CREATE TYPE "VisitStatus" AS ENUM ('INTAKE', 'PLANNING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AgendaItemType" AS ENUM ('MEETING', 'SITE_VISIT', 'EVENT', 'TRANSFER', 'MEAL', 'FREE');

-- CreateEnum
CREATE TYPE "AgendaStatus" AS ENUM ('PROPOSED', 'SENT', 'CONFIRMED', 'CHANGE_REQUESTED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ChangeStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LinkAudience" AS ENUM ('GUEST', 'PARTNER');

-- CreateEnum
CREATE TYPE "DocVisibility" AS ENUM ('INTERNAL', 'PARTNERS', 'GUEST');

-- CreateEnum
CREATE TYPE "FeedbackAuthor" AS ENUM ('GUEST', 'PARTNER', 'COORDINATOR');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "authProvider" "AuthProvider" NOT NULL,
    "providerSubject" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerifiedAt" TIMESTAMP(3),
    "displayName" TEXT NOT NULL,
    "platformRole" "PlatformRole" NOT NULL DEFAULT 'USER',
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthState" (
    "id" TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "provider" "AuthProvider" NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "returnTo" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StartupProfile" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "shortSummary" TEXT NOT NULL,
    "fullDescription" TEXT NOT NULL,
    "website" TEXT NOT NULL,
    "linkedinCompanyUrl" TEXT,
    "contactPhone" TEXT,
    "companyContactEmail" TEXT NOT NULL,
    "incorporationCountry" "Country" NOT NULL,
    "headquartersCountry" "Country" NOT NULL,
    "primarySector" "Sector" NOT NULL,
    "sectorTags" "Sector"[],
    "visibilityStatus" "VisibilityStatus" NOT NULL DEFAULT 'DRAFT',
    "optedInAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StartupProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FundraisingOpportunity" (
    "id" TEXT NOT NULL,
    "startupProfileId" TEXT NOT NULL,
    "stage" "FundingStage" NOT NULL,
    "fundraisingStatus" "FundraisingStatus" NOT NULL,
    "amountMode" "AmountMode",
    "amountMinEur" INTEGER,
    "amountMaxEur" INTEGER,
    "plannedUseOfFunds" TEXT,
    "tractionSummary" TEXT,
    "tractionMetricLabel" TEXT,
    "tractionMetricValue" TEXT,
    "tractionPeriod" TEXT,
    "tractionVerified" BOOLEAN NOT NULL DEFAULT false,
    "teamSize" INTEGER,
    "status" "OpportunityStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FundraisingOpportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestorFirm" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "investorType" TEXT NOT NULL,
    "focusCountries" "Country"[],
    "focusSectors" "Sector"[],
    "focusStages" "FundingStage"[],
    "checkSizeMinEur" INTEGER,
    "checkSizeMaxEur" INTEGER,
    "leadPreference" TEXT,
    "investmentThesis" TEXT,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvestorFirm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvestorMembership" (
    "id" TEXT NOT NULL,
    "investorFirmId" TEXT NOT NULL,
    "userId" TEXT,
    "invitedEmail" TEXT,
    "role" "MembershipRole" NOT NULL DEFAULT 'MEMBER',
    "status" "MembershipStatus" NOT NULL DEFAULT 'INVITED',
    "inviteTokenHash" TEXT,
    "invitedAt" TIMESTAMP(3),
    "inviteExpiresAt" TIMESTAMP(3),
    "joinedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "InvestorMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FirmDailyRequestCount" (
    "investorFirmId" TEXT NOT NULL,
    "localDate" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FirmDailyRequestCount_pkey" PRIMARY KEY ("investorFirmId","localDate")
);

-- CreateTable
CREATE TABLE "IntroductionRequest" (
    "id" TEXT NOT NULL,
    "startupProfileId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "investorFirmId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "note" TEXT,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntroductionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Disclosure" (
    "id" TEXT NOT NULL,
    "introductionRequestId" TEXT NOT NULL,
    "companyName" BOOLEAN NOT NULL DEFAULT false,
    "website" BOOLEAN NOT NULL DEFAULT false,
    "contactEmail" BOOLEAN NOT NULL DEFAULT false,
    "contactPhone" BOOLEAN NOT NULL DEFAULT false,
    "linkedinCompanyUrl" BOOLEAN NOT NULL DEFAULT false,
    "preferredFollowUp" "FollowUpChannel" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Disclosure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PitchDeck" (
    "id" TEXT NOT NULL,
    "startupProfileId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replacedAt" TIMESTAMP(3),

    CONSTRAINT "PitchDeck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeckAccess" (
    "id" TEXT NOT NULL,
    "introductionRequestId" TEXT NOT NULL,
    "pitchDeckId" TEXT NOT NULL,
    "status" "GrantStatus" NOT NULL DEFAULT 'ACTIVE',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeckAccess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CandidateProspect" (
    "id" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "country" "Country" NOT NULL,
    "website" TEXT,
    "publicDescription" TEXT,
    "sourceUrl" TEXT NOT NULL,
    "dateChecked" TIMESTAMP(3) NOT NULL,
    "outreachChannel" TEXT,
    "outreachOutcome" TEXT,
    "status" "ProspectStatus" NOT NULL DEFAULT 'UNCLAIMED',
    "claimedStartupId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CandidateProspect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimInvitation" (
    "id" TEXT NOT NULL,
    "prospectId" TEXT NOT NULL,
    "sentTo" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "claimedAt" TIMESTAMP(3),
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "ClaimInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventSource" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "SourceType" NOT NULL,
    "adapter" TEXT NOT NULL DEFAULT 'generic',
    "url" TEXT,
    "termsUrl" TEXT,
    "termsCheckedAt" TIMESTAMP(3),
    "termsNote" TEXT,
    "attributionText" TEXT,
    "status" "SourceStatus" NOT NULL DEFAULT 'CANDIDATE',
    "fetchIntervalMinutes" INTEGER NOT NULL DEFAULT 1440,
    "lastFetchedAt" TIMESTAMP(3),
    "lastFetchStatus" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RawEventRecord" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payloadHash" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "venueName" TEXT,
    "city" TEXT,
    "country" TEXT,
    "organizerName" TEXT,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "textExcerpt" TEXT,
    "status" "RawStatus" NOT NULL DEFAULT 'REVIEW',
    "holdReason" TEXT,
    "processedAt" TIMESTAMP(3),
    "canonicalEventId" TEXT,

    CONSTRAINT "RawEventRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Vilnius',
    "city" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "venueName" TEXT,
    "address" TEXT,
    "format" "EventFormat" NOT NULL DEFAULT 'IN_PERSON',
    "priceType" "PriceType" NOT NULL DEFAULT 'UNKNOWN',
    "language" TEXT NOT NULL DEFAULT 'en',
    "audienceTags" TEXT[],
    "topicTags" TEXT[],
    "organizerName" TEXT,
    "canonicalUrl" TEXT,
    "status" "EventStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "publishedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" TEXT,
    "submitterEmail" TEXT,
    "mergedIntoId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventSourceLink" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "rawEventRecordId" TEXT,
    "sourceUrl" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventSourceLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DuplicateCandidate" (
    "id" TEXT NOT NULL,
    "eventAId" TEXT NOT NULL,
    "eventBId" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "matchReasons" JSONB NOT NULL,
    "status" "DuplicateStatus" NOT NULL DEFAULT 'PENDING',
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DuplicateCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventInterestProfile" (
    "userId" TEXT NOT NULL,
    "cities" TEXT[],
    "audienceTags" TEXT[],
    "topicTags" TEXT[],
    "formats" "EventFormat"[],
    "languages" TEXT[],
    "digestFrequency" "DigestFrequency" NOT NULL DEFAULT 'NONE',
    "digestLastSentAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventInterestProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "EventSave" (
    "userId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventSave_pkey" PRIMARY KEY ("userId","eventId")
);

-- CreateTable
CREATE TABLE "EventReport" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "reporterEmail" TEXT,
    "reporterUserId" TEXT,
    "reason" "ReportReason" NOT NULL,
    "message" TEXT,
    "status" "ReportStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "EventReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HostOrganization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HostOrganization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HostMembership" (
    "id" TEXT NOT NULL,
    "hostOrganizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "HostRole" NOT NULL DEFAULT 'COORDINATOR',
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "HostMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerOrganization" (
    "id" TEXT NOT NULL,
    "hostOrganizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "PartnerType" NOT NULL,
    "website" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerOrganization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerContact" (
    "id" TEXT NOT NULL,
    "partnerOrganizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PartnerContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visit" (
    "id" TEXT NOT NULL,
    "hostOrganizationId" TEXT NOT NULL,
    "leadCoordinatorUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "purpose" TEXT,
    "guestType" "GuestType" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Vilnius',
    "status" "VisitStatus" NOT NULL DEFAULT 'INTAKE',
    "interestSectors" "Sector"[],
    "interestStages" "FundingStage"[],
    "requestedMeetingTypes" TEXT[],
    "coordinatorSummary" TEXT,
    "closedAt" TIMESTAMP(3),
    "anonymizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Visit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitGuest" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "organization" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "country" TEXT,
    "publicProfileUrl" TEXT,

    CONSTRAINT "VisitGuest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitAgendaItem" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "type" "AgendaItemType" NOT NULL,
    "title" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "partnerOrganizationId" TEXT,
    "partnerContactId" TEXT,
    "startupProfileId" TEXT,
    "eventId" TEXT,
    "status" "AgendaStatus" NOT NULL DEFAULT 'PROPOSED',
    "notes" TEXT,
    "internalNotes" TEXT,
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VisitAgendaItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgendaChangeRequest" (
    "id" TEXT NOT NULL,
    "agendaItemId" TEXT NOT NULL,
    "requestedByAccessLinkId" TEXT NOT NULL,
    "proposedStartsAt" TIMESTAMP(3) NOT NULL,
    "proposedEndsAt" TIMESTAMP(3) NOT NULL,
    "message" TEXT,
    "status" "ChangeStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgendaChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StartupMeetingInvitation" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "agendaItemId" TEXT NOT NULL,
    "startupProfileId" TEXT,
    "inviteeCompanyName" TEXT,
    "inviteeEmail" TEXT,
    "tokenHash" TEXT,
    "note" TEXT,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "profileOfferSentAt" TIMESTAMP(3),

    CONSTRAINT "StartupMeetingInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitAccessLink" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "audience" "LinkAudience" NOT NULL,
    "partnerOrganizationId" TEXT,
    "visitGuestId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitAccessLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitDocument" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "agendaItemId" TEXT,
    "storageKey" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "visibility" "DocVisibility" NOT NULL,
    "uploadedByUserId" TEXT,
    "uploadedByAccessLinkId" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "VisitDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitFeedback" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "agendaItemId" TEXT,
    "authorType" "FeedbackAuthor" NOT NULL,
    "authorKey" TEXT NOT NULL,
    "rating" INTEGER,
    "comments" TEXT,
    "followUpNeeded" BOOLEAN NOT NULL DEFAULT false,
    "followUpNotes" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VisitHistory" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "detail" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VisitHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailNotification" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "relatedType" TEXT,
    "relatedId" TEXT,
    "status" "EmailStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "EmailNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "recordType" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "context" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "User_email_idx" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_authProvider_providerSubject_key" ON "User"("authProvider", "providerSubject");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthState_stateHash_key" ON "OAuthState"("stateHash");

-- CreateIndex
CREATE INDEX "StartupProfile_ownerUserId_idx" ON "StartupProfile"("ownerUserId");

-- CreateIndex
CREATE INDEX "FundraisingOpportunity_startupProfileId_idx" ON "FundraisingOpportunity"("startupProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "InvestorMembership_inviteTokenHash_key" ON "InvestorMembership"("inviteTokenHash");

-- CreateIndex
CREATE INDEX "InvestorMembership_investorFirmId_idx" ON "InvestorMembership"("investorFirmId");

-- CreateIndex
CREATE INDEX "InvestorMembership_userId_idx" ON "InvestorMembership"("userId");

-- CreateIndex
CREATE INDEX "IntroductionRequest_startupProfileId_status_idx" ON "IntroductionRequest"("startupProfileId", "status");

-- CreateIndex
CREATE INDEX "IntroductionRequest_investorFirmId_status_idx" ON "IntroductionRequest"("investorFirmId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Disclosure_introductionRequestId_key" ON "Disclosure"("introductionRequestId");

-- CreateIndex
CREATE INDEX "DeckAccess_introductionRequestId_idx" ON "DeckAccess"("introductionRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "ClaimInvitation_tokenHash_key" ON "ClaimInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "RawEventRecord_status_idx" ON "RawEventRecord"("status");

-- CreateIndex
CREATE UNIQUE INDEX "RawEventRecord_sourceId_externalId_key" ON "RawEventRecord"("sourceId", "externalId");

-- CreateIndex
CREATE INDEX "Event_status_startsAt_idx" ON "Event"("status", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "EventSourceLink_eventId_sourceId_sourceUrl_key" ON "EventSourceLink"("eventId", "sourceId", "sourceUrl");

-- CreateIndex
CREATE UNIQUE INDEX "DuplicateCandidate_eventAId_eventBId_key" ON "DuplicateCandidate"("eventAId", "eventBId");

-- CreateIndex
CREATE UNIQUE INDEX "HostMembership_hostOrganizationId_userId_key" ON "HostMembership"("hostOrganizationId", "userId");

-- CreateIndex
CREATE INDEX "VisitAgendaItem_visitId_startsAt_idx" ON "VisitAgendaItem"("visitId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "StartupMeetingInvitation_agendaItemId_key" ON "StartupMeetingInvitation"("agendaItemId");

-- CreateIndex
CREATE UNIQUE INDEX "StartupMeetingInvitation_tokenHash_key" ON "StartupMeetingInvitation"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "VisitAccessLink_tokenHash_key" ON "VisitAccessLink"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "VisitFeedback_visitId_agendaItemId_authorKey_key" ON "VisitFeedback"("visitId", "agendaItemId", "authorKey");

-- CreateIndex
CREATE INDEX "VisitHistory_visitId_createdAt_idx" ON "VisitHistory"("visitId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailNotification_idempotencyKey_key" ON "EmailNotification"("idempotencyKey");

-- CreateIndex
CREATE INDEX "AuditEvent_recordType_recordId_idx" ON "AuditEvent"("recordType", "recordId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StartupProfile" ADD CONSTRAINT "StartupProfile_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FundraisingOpportunity" ADD CONSTRAINT "FundraisingOpportunity_startupProfileId_fkey" FOREIGN KEY ("startupProfileId") REFERENCES "StartupProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestorMembership" ADD CONSTRAINT "InvestorMembership_investorFirmId_fkey" FOREIGN KEY ("investorFirmId") REFERENCES "InvestorFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvestorMembership" ADD CONSTRAINT "InvestorMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FirmDailyRequestCount" ADD CONSTRAINT "FirmDailyRequestCount_investorFirmId_fkey" FOREIGN KEY ("investorFirmId") REFERENCES "InvestorFirm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntroductionRequest" ADD CONSTRAINT "IntroductionRequest_startupProfileId_fkey" FOREIGN KEY ("startupProfileId") REFERENCES "StartupProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntroductionRequest" ADD CONSTRAINT "IntroductionRequest_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "FundraisingOpportunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntroductionRequest" ADD CONSTRAINT "IntroductionRequest_investorFirmId_fkey" FOREIGN KEY ("investorFirmId") REFERENCES "InvestorFirm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntroductionRequest" ADD CONSTRAINT "IntroductionRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Disclosure" ADD CONSTRAINT "Disclosure_introductionRequestId_fkey" FOREIGN KEY ("introductionRequestId") REFERENCES "IntroductionRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PitchDeck" ADD CONSTRAINT "PitchDeck_startupProfileId_fkey" FOREIGN KEY ("startupProfileId") REFERENCES "StartupProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PitchDeck" ADD CONSTRAINT "PitchDeck_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "FundraisingOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeckAccess" ADD CONSTRAINT "DeckAccess_introductionRequestId_fkey" FOREIGN KEY ("introductionRequestId") REFERENCES "IntroductionRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeckAccess" ADD CONSTRAINT "DeckAccess_pitchDeckId_fkey" FOREIGN KEY ("pitchDeckId") REFERENCES "PitchDeck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimInvitation" ADD CONSTRAINT "ClaimInvitation_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "CandidateProspect"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawEventRecord" ADD CONSTRAINT "RawEventRecord_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "EventSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RawEventRecord" ADD CONSTRAINT "RawEventRecord_canonicalEventId_fkey" FOREIGN KEY ("canonicalEventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventSourceLink" ADD CONSTRAINT "EventSourceLink_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventSourceLink" ADD CONSTRAINT "EventSourceLink_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "EventSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventInterestProfile" ADD CONSTRAINT "EventInterestProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventSave" ADD CONSTRAINT "EventSave_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventSave" ADD CONSTRAINT "EventSave_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventReport" ADD CONSTRAINT "EventReport_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HostMembership" ADD CONSTRAINT "HostMembership_hostOrganizationId_fkey" FOREIGN KEY ("hostOrganizationId") REFERENCES "HostOrganization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HostMembership" ADD CONSTRAINT "HostMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerOrganization" ADD CONSTRAINT "PartnerOrganization_hostOrganizationId_fkey" FOREIGN KEY ("hostOrganizationId") REFERENCES "HostOrganization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerContact" ADD CONSTRAINT "PartnerContact_partnerOrganizationId_fkey" FOREIGN KEY ("partnerOrganizationId") REFERENCES "PartnerOrganization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visit" ADD CONSTRAINT "Visit_hostOrganizationId_fkey" FOREIGN KEY ("hostOrganizationId") REFERENCES "HostOrganization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitGuest" ADD CONSTRAINT "VisitGuest_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAgendaItem" ADD CONSTRAINT "VisitAgendaItem_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAgendaItem" ADD CONSTRAINT "VisitAgendaItem_partnerOrganizationId_fkey" FOREIGN KEY ("partnerOrganizationId") REFERENCES "PartnerOrganization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAgendaItem" ADD CONSTRAINT "VisitAgendaItem_partnerContactId_fkey" FOREIGN KEY ("partnerContactId") REFERENCES "PartnerContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAgendaItem" ADD CONSTRAINT "VisitAgendaItem_startupProfileId_fkey" FOREIGN KEY ("startupProfileId") REFERENCES "StartupProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAgendaItem" ADD CONSTRAINT "VisitAgendaItem_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgendaChangeRequest" ADD CONSTRAINT "AgendaChangeRequest_agendaItemId_fkey" FOREIGN KEY ("agendaItemId") REFERENCES "VisitAgendaItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StartupMeetingInvitation" ADD CONSTRAINT "StartupMeetingInvitation_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StartupMeetingInvitation" ADD CONSTRAINT "StartupMeetingInvitation_agendaItemId_fkey" FOREIGN KEY ("agendaItemId") REFERENCES "VisitAgendaItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StartupMeetingInvitation" ADD CONSTRAINT "StartupMeetingInvitation_startupProfileId_fkey" FOREIGN KEY ("startupProfileId") REFERENCES "StartupProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAccessLink" ADD CONSTRAINT "VisitAccessLink_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAccessLink" ADD CONSTRAINT "VisitAccessLink_partnerOrganizationId_fkey" FOREIGN KEY ("partnerOrganizationId") REFERENCES "PartnerOrganization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitAccessLink" ADD CONSTRAINT "VisitAccessLink_visitGuestId_fkey" FOREIGN KEY ("visitGuestId") REFERENCES "VisitGuest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitDocument" ADD CONSTRAINT "VisitDocument_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitDocument" ADD CONSTRAINT "VisitDocument_agendaItemId_fkey" FOREIGN KEY ("agendaItemId") REFERENCES "VisitAgendaItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitFeedback" ADD CONSTRAINT "VisitFeedback_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitFeedback" ADD CONSTRAINT "VisitFeedback_agendaItemId_fkey" FOREIGN KEY ("agendaItemId") REFERENCES "VisitAgendaItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VisitHistory" ADD CONSTRAINT "VisitHistory_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
