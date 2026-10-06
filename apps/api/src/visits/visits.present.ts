/** Response shapes. Records are never serialized directly to partner or guest views. */
type Item = {
  id: string; type: string; title: string; startsAt: Date; endsAt: Date; location: string | null; status: string; notes: string | null; internalNotes: string | null;
  partnerOrganizationId: string | null; partner?: { id: string; name: string } | null; partnerContact?: { name: string; role: string | null } | null;
  startupProfileId: string | null; startup?: { companyName: string; shortSummary: string; primarySector: string; headquartersCountry: string } | null;
  eventId: string | null; event?: { id: string; title: string } | null;
  invitation?: { id: string; status: string; inviteeCompanyName: string | null; startupProfileId: string | null; expiresAt: Date } | null;
  changeRequests?: { id: string; proposedStartsAt: Date; proposedEndsAt: Date; message: string | null; status: string; createdAt: Date }[];
};

export type Audience = 'COORDINATOR' | 'PARTNER' | 'GUEST';

/** Title and participant text for an agenda item, applying the startup consent rule. */
export function presentItem(i: Item, audience: Audience) {
  const inv = i.invitation;
  const accepted = !inv || inv.status === 'ACCEPTED';
  let title = i.title;
  let startup: { name?: string; anonymous?: string; offPlatform: boolean } | null = null;
  if (inv) {
    const off = !inv.startupProfileId;
    if (accepted) {
      const name = off ? inv.inviteeCompanyName! : i.startup?.companyName;
      title = `Startup meeting · ${name}`; startup = { name, offPlatform: off };
    } else if (audience === 'COORDINATOR') {
      // Coordinators typed off-platform names themselves; on-platform startups stay anonymous until they accept.
      const anon = i.startup ? `${i.startup.primarySector.replace(/_/g, ' ').toLowerCase()} startup, ${i.startup.headquartersCountry}` : undefined;
      title = off ? `Startup meeting · ${inv.inviteeCompanyName} (not on Baltic Nexus)` : `Startup meeting · ${anon}`;
      startup = off ? { name: inv.inviteeCompanyName!, offPlatform: true } : { anonymous: i.startup?.shortSummary, offPlatform: false };
    } else {
      title = 'Startup meeting (to be confirmed)';
    }
  }
  return {
    id: i.id, type: i.type, title, startsAt: i.startsAt, endsAt: i.endsAt, location: i.location, status: i.status, notes: i.notes,
    ...(audience === 'COORDINATOR' ? { internalNotes: i.internalNotes, partnerOrganizationId: i.partnerOrganizationId, eventId: i.eventId, invitation: inv ? { id: inv.id, status: inv.status, expiresAt: inv.expiresAt } : null,
      changeRequests: i.changeRequests?.map((c) => ({ id: c.id, proposedStartsAt: c.proposedStartsAt, proposedEndsAt: c.proposedEndsAt, message: c.message, status: c.status, createdAt: c.createdAt })) } : {}),
    partner: i.partner ? { id: i.partner.id, name: i.partner.name } : null,
    contact: i.partnerContact ? { name: i.partnerContact.name, role: i.partnerContact.role } : null,
    startup,
    event: i.event ? { id: i.event.id, title: i.event.title } : null,
  };
}
