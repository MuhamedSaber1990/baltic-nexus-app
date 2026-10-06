-- Rules Prisma cannot express in schema.prisma (see MVP_BUILD_PLAN.md "Relationships and database invariants").
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- At most one active fundraising opportunity per startup
CREATE UNIQUE INDEX one_active_opportunity ON "FundraisingOpportunity" ("startupProfileId") WHERE status = 'ACTIVE';

-- At most one pending or accepted request per startup and investor firm
CREATE UNIQUE INDEX one_open_request_per_firm ON "IntroductionRequest" ("startupProfileId", "investorFirmId")
  WHERE status IN ('PENDING', 'ACCEPTED');

-- At most one active investor membership per user (MVP rule)
CREATE UNIQUE INDEX one_active_membership_per_user ON "InvestorMembership" ("userId") WHERE status = 'ACTIVE';

-- At most one current deck per opportunity
CREATE UNIQUE INDEX one_current_deck ON "PitchDeck" ("opportunityId") WHERE "replacedAt" IS NULL;

-- Amounts are non-negative and ranges are ordered
ALTER TABLE "FundraisingOpportunity" ADD CONSTRAINT amount_non_negative
  CHECK (("amountMinEur" IS NULL OR "amountMinEur" >= 0) AND ("amountMaxEur" IS NULL OR "amountMaxEur" >= 0));
ALTER TABLE "FundraisingOpportunity" ADD CONSTRAINT amount_range_ordered
  CHECK ("amountMinEur" IS NULL OR "amountMaxEur" IS NULL OR "amountMinEur" <= "amountMaxEur");

-- A startup meeting invitation targets either a platform startup or an off-platform invitee, never both
ALTER TABLE "StartupMeetingInvitation" ADD CONSTRAINT invitation_target_xor
  CHECK (("startupProfileId" IS NOT NULL) <> ("inviteeEmail" IS NOT NULL));

-- Agenda items end after they start
ALTER TABLE "VisitAgendaItem" ADD CONSTRAINT agenda_time_order CHECK ("endsAt" > "startsAt");

-- Ratings are 1..5
ALTER TABLE "VisitFeedback" ADD CONSTRAINT rating_range CHECK (rating IS NULL OR rating BETWEEN 1 AND 5);

-- One feedback row per author and agenda item, treating "overall visit" (NULL item) as a value
DROP INDEX IF EXISTS "VisitFeedback_visitId_agendaItemId_authorKey_key";
CREATE UNIQUE INDEX "VisitFeedback_visitId_agendaItemId_authorKey_key"
  ON "VisitFeedback" ("visitId", "agendaItemId", "authorKey") NULLS NOT DISTINCT;

-- Duplicate pairs stored in a fixed order
ALTER TABLE "DuplicateCandidate" ADD CONSTRAINT duplicate_pair_ordered CHECK ("eventAId" < "eventBId");

-- Trigram index for duplicate detection on event titles
CREATE INDEX event_title_trgm ON "Event" USING gin (lower(title) gin_trgm_ops);
