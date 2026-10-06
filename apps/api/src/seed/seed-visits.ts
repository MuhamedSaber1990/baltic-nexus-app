import type { Db, Personas } from './seed.js';
import { day } from './seed.js';
import { hashToken, newToken } from '../common/tokens.js';
import { addDays } from '../common/time.js';

const dateOnly = (n: number) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return new Date(d.toISOString().slice(0, 10) + 'T00:00:00Z'); };

export async function seedVisits(prisma: Db, people: Personas, startups: Record<string, string>) {
  const host = await prisma.hostOrganization.create({ data: { name: 'Go Vilnius' } });
  await prisma.hostMembership.create({ data: { hostOrganizationId: host.id, userId: people.coordinator.id, role: 'HOST_ADMIN' } });
  const P = async (name: string, type: any, contact: [string, string, string]) => prisma.partnerOrganization.create({ data: { hostOrganizationId: host.id, name, type,
    contacts: { create: { name: contact[0], role: contact[1], email: contact[2] } } } });
  const uni = await P('Demo University Innovation Office', 'UNIVERSITY', ['Dr. Ieva K.', 'Head of tech transfer', 'tto@demo-university.example']);
  const hub = await P('Demo Fintech Hub', 'ACCELERATOR', ['Mantas P.', 'Programme lead', 'mantas@demo-fintech-hub.example']);
  const angels = await P('Demo Angel Network', 'VC', ['Rūta S.', 'Network manager', 'ruta@demo-angels.example']);
  await P('Demo Science Park', 'OTHER', ['Jonas L.', 'Partnerships', 'jonas@demo-science-park.example']);

  // ---- Visit 1: being planned now (days +15 and +16)
  const v1 = await prisma.visit.create({ data: { hostOrganizationId: host.id, leadCoordinatorUserId: people.coordinator.id, title: 'Alex Rivera · Harbor Point Capital (fictional)',
    purpose: 'Explore seed-stage climate and fintech companies in Lithuania and meet ecosystem partners before opening a Baltic allocation.', guestType: 'INVESTOR', status: 'PLANNING',
    startDate: dateOnly(15), endDate: dateOnly(16), interestSectors: ['CLIMATE_ENERGY', 'FINTECH'], interestStages: ['PRE_SEED', 'SEED'], requestedMeetingTypes: ['Startups', 'Investors', 'Universities', 'Site visits'],
    guests: { create: { name: 'Alex Rivera', organization: 'Harbor Point Capital (fictional)', role: 'Partner', email: 'alex@example.com', phone: '+1 555 0100', country: 'United States' } } } });
  const I = (d: number, h: number, m: number, mins: number, x: object) => prisma.visitAgendaItem.create({ data: { visitId: v1.id, startsAt: day(d, h, m), endsAt: new Date(day(d, h, m).getTime() + mins * 60_000), ...x } as any });
  await I(15, 9, 0, 60, { type: 'MEETING', title: 'Welcome and ecosystem briefing', location: 'Go Vilnius office', status: 'CONFIRMED', internalNotes: 'Bring the investment-climate one-pager.' });
  await I(15, 10, 30, 60, { type: 'MEETING', title: 'Research commercialization meeting', location: 'University innovation office', status: 'SENT', partnerOrganizationId: uni.id, notes: 'Please prepare spin-outs that could be seed-ready within 12 months.' });
  await I(15, 12, 0, 90, { type: 'MEAL', title: 'Lunch with ecosystem partners', location: 'Old Town', status: 'CONFIRMED' });
  const sItem = await I(15, 14, 0, 60, { type: 'MEETING', title: 'Startup meeting', location: 'Startup office or video call', status: 'PROPOSED', startupProfileId: startups.GridFlex });
  await prisma.startupMeetingInvitation.create({ data: { visitId: v1.id, agendaItemId: sItem.id, startupProfileId: startups.GridFlex, note: 'Seed investor interested in grid software.', expiresAt: addDays(new Date(), 13) } });
  const fintechEvent = await prisma.event.findFirst({ where: { title: 'Fintech Regulation Briefing' } });
  await I(15, 18, 0, 90, { type: 'EVENT', title: 'Fintech Regulation Briefing', location: 'Demo Fintech Hub', status: 'CONFIRMED', eventId: fintechEvent?.id });
  const tour = await I(16, 9, 30, 90, { type: 'SITE_VISIT', title: 'Demo Fintech Hub tour', location: 'Demo Fintech Hub', status: 'CHANGE_REQUESTED', partnerOrganizationId: hub.id });
  await I(16, 11, 45, 60, { type: 'MEETING', title: 'Angel network roundtable', location: 'Demo Coworking Hub', status: 'CONFIRMED', partnerOrganizationId: angels.id });
  await I(16, 16, 30, 45, { type: 'TRANSFER', title: 'Transfer to the airport', location: 'Hotel lobby', status: 'CONFIRMED' });

  const links: Record<string, string> = {};
  const L = async (audience: 'PARTNER' | 'GUEST', key: string, x: object, visitId = v1.id) => {
    const token = newToken();
    const l = await prisma.visitAccessLink.create({ data: { visitId, audience, tokenHash: hashToken(token), expiresAt: addDays(new Date(), 45), createdByUserId: people.coordinator.id, ...x } });
    links[key] = `/l/${token}`; return l;
  };
  const hubLink = await L('PARTNER', 'Demo Fintech Hub (partner)', { partnerOrganizationId: hub.id });
  await L('PARTNER', 'Demo University Innovation Office (partner)', { partnerOrganizationId: uni.id });
  const guest1 = await prisma.visitGuest.findFirstOrThrow({ where: { visitId: v1.id } });
  await L('GUEST', 'Alex Rivera (guest)', { visitGuestId: guest1.id });
  await prisma.agendaChangeRequest.create({ data: { agendaItemId: tour.id, requestedByAccessLinkId: hubLink.id, proposedStartsAt: day(16, 10), proposedEndsAt: day(16, 11, 30), message: 'Our demo lab is booked until 10:00.' } });
  await prisma.visitHistory.createMany({ data: [
    { visitId: v1.id, actor: `user:${people.coordinator.id}`, action: 'visit.created' },
    { visitId: v1.id, actor: `link:${hubLink.id}`, action: 'partner.proposed', detail: { partner: 'Demo Fintech Hub', item: 'Demo Fintech Hub tour' } },
  ] });

  // ---- Visit 2: completed, with feedback for the report (days -10 and -9)
  const v2 = await prisma.visit.create({ data: { hostOrganizationId: host.id, leadCoordinatorUserId: people.coordinator.id, title: 'Nordic pension fund delegation (fictional)', guestType: 'DELEGATION', status: 'COMPLETED',
    purpose: 'Understand the Lithuanian venture market and meet fund managers.', startDate: dateOnly(-10), endDate: dateOnly(-9), interestSectors: ['SOFTWARE_SAAS', 'FINTECH'], interestStages: ['SERIES_A'],
    guests: { create: { name: 'Sofia Lind', organization: 'Nordic Pension Fund (fictional)', role: 'Head of private markets', email: 'sofia@example.com', country: 'Sweden' } } } });
  const a1 = await prisma.visitAgendaItem.create({ data: { visitId: v2.id, type: 'MEETING', title: 'Market briefing', startsAt: day(-10, 9), endsAt: day(-10, 10), status: 'CONFIRMED', location: 'Go Vilnius office' } });
  const a2 = await prisma.visitAgendaItem.create({ data: { visitId: v2.id, type: 'MEETING', title: 'Angel network roundtable', startsAt: day(-10, 11), endsAt: day(-10, 12, 30), status: 'CONFIRMED', partnerOrganizationId: angels.id } });
  const a3 = await prisma.visitAgendaItem.create({ data: { visitId: v2.id, type: 'SITE_VISIT', title: 'Fintech Hub visit', startsAt: day(-9, 10), endsAt: day(-9, 11, 30), status: 'CONFIRMED', partnerOrganizationId: hub.id } });
  const g2 = await prisma.visitGuest.findFirstOrThrow({ where: { visitId: v2.id } });
  const gl = await L('GUEST', 'Sofia Lind (guest, completed visit)', { visitGuestId: g2.id }, v2.id);
  const al = await L('PARTNER', 'Demo Angel Network (partner, completed visit)', { partnerOrganizationId: angels.id }, v2.id);
  const F = (author: any, key: string, item: string | null, rating: number | null, comments: string | null, fu = false, notes: string | null = null) =>
    prisma.visitFeedback.create({ data: { visitId: v2.id, agendaItemId: item, authorType: author, authorKey: key, rating, comments, followUpNeeded: fu, followUpNotes: notes } });
  await F('GUEST', gl.id, a1.id, 5, 'Clear overview of the market.');
  await F('GUEST', gl.id, a2.id, 4, 'Useful, would like more fund managers next time.');
  await F('GUEST', gl.id, a3.id, 5, null);
  await F('GUEST', gl.id, null, 5, 'Very well organized. I would like more time with startups on a second visit.');
  await F('PARTNER', al.id, a2.id, 5, 'Strong interest in co-investing.', true, 'Send the list of active Lithuanian seed funds.');
  await F('COORDINATOR', `user:${people.coordinator.id}:0`, null, null, null, true, 'Plan a startup-focused second visit in spring.');
  await prisma.visit.update({ where: { id: v2.id }, data: { coordinatorSummary: 'Good fit with SaaS and fintech. Guest asked for a startup-focused second visit.' } });

  // ---- Visit 3: just entered (days +28 to +30)
  await prisma.visit.create({ data: { hostOrganizationId: host.id, leadCoordinatorUserId: people.coordinator.id, title: 'Scale-up advisory consultant (fictional)', guestType: 'CONSULTANT', status: 'INTAKE',
    startDate: dateOnly(28), endDate: dateOnly(30), interestSectors: ['AI_DATA'], interestStages: ['SERIES_A'],
    guests: { create: { name: 'Daniel Okafor', organization: 'Scaleway Advisory (fictional)', role: 'Managing partner', email: 'daniel@example.com', country: 'United Kingdom' } } } });

  console.log('Visit demo links (open in the web app):');
  for (const [k, v] of Object.entries(links)) console.log(`  ${k}: http://localhost:3000${v}`);
}
