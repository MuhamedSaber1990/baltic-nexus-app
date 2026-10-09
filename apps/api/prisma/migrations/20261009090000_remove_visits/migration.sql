-- Removes Visit Management. The investor visit report is now computed from event attendance and meetings.
-- Refuses to run if any visit exists, so real visit data is never dropped by accident.
DO $$
BEGIN
  IF (SELECT count(*) FROM "Visit") > 0 THEN
    RAISE EXCEPTION 'Visits exist; export or delete them before removing Visit Management';
  END IF;
END $$;

ALTER TABLE "HostInvite" DROP CONSTRAINT "HostInvite_hostOrganizationId_fkey";

ALTER TABLE "HostMembership" DROP CONSTRAINT "HostMembership_hostOrganizationId_fkey";

ALTER TABLE "HostMembership" DROP CONSTRAINT "HostMembership_userId_fkey";

ALTER TABLE "PartnerOrganization" DROP CONSTRAINT "PartnerOrganization_hostOrganizationId_fkey";

ALTER TABLE "PartnerContact" DROP CONSTRAINT "PartnerContact_partnerOrganizationId_fkey";

ALTER TABLE "Visit" DROP CONSTRAINT "Visit_hostOrganizationId_fkey";

ALTER TABLE "VisitGuest" DROP CONSTRAINT "VisitGuest_visitId_fkey";

ALTER TABLE "VisitAgendaItem" DROP CONSTRAINT "VisitAgendaItem_visitId_fkey";

ALTER TABLE "VisitAgendaItem" DROP CONSTRAINT "VisitAgendaItem_partnerOrganizationId_fkey";

ALTER TABLE "VisitAgendaItem" DROP CONSTRAINT "VisitAgendaItem_partnerContactId_fkey";

ALTER TABLE "VisitAgendaItem" DROP CONSTRAINT "VisitAgendaItem_startupProfileId_fkey";

ALTER TABLE "VisitAgendaItem" DROP CONSTRAINT "VisitAgendaItem_eventId_fkey";

ALTER TABLE "AgendaChangeRequest" DROP CONSTRAINT "AgendaChangeRequest_agendaItemId_fkey";

ALTER TABLE "StartupMeetingInvitation" DROP CONSTRAINT "StartupMeetingInvitation_visitId_fkey";

ALTER TABLE "StartupMeetingInvitation" DROP CONSTRAINT "StartupMeetingInvitation_agendaItemId_fkey";

ALTER TABLE "StartupMeetingInvitation" DROP CONSTRAINT "StartupMeetingInvitation_startupProfileId_fkey";

ALTER TABLE "VisitAccessLink" DROP CONSTRAINT "VisitAccessLink_visitId_fkey";

ALTER TABLE "VisitAccessLink" DROP CONSTRAINT "VisitAccessLink_partnerOrganizationId_fkey";

ALTER TABLE "VisitAccessLink" DROP CONSTRAINT "VisitAccessLink_visitGuestId_fkey";

ALTER TABLE "VisitDocument" DROP CONSTRAINT "VisitDocument_visitId_fkey";

ALTER TABLE "VisitDocument" DROP CONSTRAINT "VisitDocument_agendaItemId_fkey";

ALTER TABLE "VisitFeedback" DROP CONSTRAINT "VisitFeedback_visitId_fkey";

ALTER TABLE "VisitFeedback" DROP CONSTRAINT "VisitFeedback_agendaItemId_fkey";

ALTER TABLE "VisitHistory" DROP CONSTRAINT "VisitHistory_visitId_fkey";

DROP TABLE "HostOrganization";

DROP TABLE "HostInvite";

DROP TABLE "HostMembership";

DROP TABLE "PartnerOrganization";

DROP TABLE "PartnerContact";

DROP TABLE "Visit";

DROP TABLE "VisitGuest";

DROP TABLE "VisitAgendaItem";

DROP TABLE "AgendaChangeRequest";

DROP TABLE "StartupMeetingInvitation";

DROP TABLE "VisitAccessLink";

DROP TABLE "VisitDocument";

DROP TABLE "VisitFeedback";

DROP TABLE "VisitHistory";

DROP TYPE "HostRole";

DROP TYPE "PartnerType";

DROP TYPE "GuestType";

DROP TYPE "VisitStatus";

DROP TYPE "AgendaItemType";

DROP TYPE "AgendaStatus";

DROP TYPE "ChangeStatus";

DROP TYPE "LinkAudience";

DROP TYPE "DocVisibility";

DROP TYPE "FeedbackAuthor";

