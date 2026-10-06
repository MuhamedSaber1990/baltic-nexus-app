import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { StorageService } from '../storage/storage.service.js';
import { AuditService } from '../common/audit.service.js';
import { hashToken, newToken } from '../common/tokens.js';
import { addDays } from '../common/time.js';
import { config } from '../config.js';
import { presentItem, type Audience } from './visits.present.js';
import type { AuthUser } from '../common/auth.js';
import type { Prisma, VisitStatus } from '../generated/prisma/client.js';
import { formatInTimeZone } from 'date-fns-tz';

export const ITEM_INCLUDE = {
  partner: { select: { id: true, name: true } },
  partnerContact: { select: { name: true, role: true } },
  startup: { select: { companyName: true, shortSummary: true, primarySector: true, headquartersCountry: true } },
  event: { select: { id: true, title: true } },
  invitation: { select: { id: true, status: true, inviteeCompanyName: true, startupProfileId: true, expiresAt: true } },
  changeRequests: { orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.VisitAgendaItemInclude;

const TRANSITIONS: Record<VisitStatus, VisitStatus[]> = {
  INTAKE: ['PLANNING', 'CANCELLED'], PLANNING: ['CONFIRMED', 'CANCELLED'], CONFIRMED: ['IN_PROGRESS', 'PLANNING', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'], COMPLETED: ['CLOSED'], CLOSED: [], CANCELLED: [],
};

const when = (d: Date) => formatInTimeZone(d, 'Europe/Vilnius', 'EEE d MMM, HH:mm');
const actor = (u: AuthUser) => `user:${u.id}`;

@Injectable()
export class VisitsService {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly storage: StorageService, private readonly audit: AuditService) {}

  history(visitId: string, who: string, action: string, detail?: Prisma.InputJsonValue, db: Pick<PrismaService, 'visitHistory'> | Prisma.TransactionClient = this.prisma) {
    return db.visitHistory.create({ data: { visitId, actor: who, action, detail } });
  }

  // ------------------------------------------------------------------ coordinator views
  async coordinatorView(visitId: string) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: {
      guests: true, agendaItems: { include: ITEM_INCLUDE, orderBy: { startsAt: 'asc' } },
      accessLinks: { include: { partner: { select: { name: true } }, guest: { select: { name: true } } }, orderBy: { createdAt: 'desc' } },
      documents: { where: { deletedAt: null }, orderBy: { uploadedAt: 'desc' } }, history: { orderBy: { createdAt: 'desc' }, take: 40 },
    } });
    return {
      ...v,
      agendaItems: v.agendaItems.map((i) => presentItem(i, 'COORDINATOR')),
      accessLinks: v.accessLinks.map((l) => ({ id: l.id, audience: l.audience, partner: l.partner?.name, guest: l.guest?.name, expiresAt: l.expiresAt, revokedAt: l.revokedAt, lastUsedAt: l.lastUsedAt, createdAt: l.createdAt })),
      documents: v.documents.map(({ storageKey: _k, ...d }) => d),
    };
  }

  assertWithinVisit(v: { startDate: Date; endDate: Date }, startsAt: Date, endsAt: Date) {
    if (endsAt <= startsAt) throw new BadRequestException('End must be after start.');
    const first = formatInTimeZone(v.startDate, 'UTC', 'yyyy-MM-dd'), last = formatInTimeZone(v.endDate, 'UTC', 'yyyy-MM-dd');
    const s = formatInTimeZone(startsAt, 'Europe/Vilnius', 'yyyy-MM-dd'), e = formatInTimeZone(endsAt, 'Europe/Vilnius', 'yyyy-MM-dd');
    if (s < first || e > last) throw new BadRequestException(`Agenda items must fall within the visit dates (${first} to ${last}).`);
  }

  async setStatus(u: AuthUser, visitId: string, to: VisitStatus) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId } });
    if (!TRANSITIONS[v.status].includes(to)) throw new BadRequestException(`A visit cannot move from ${v.status} to ${to}.`);
    if (to === 'CLOSED' && !v.coordinatorSummary) throw new BadRequestException('Write the coordinator summary before closing the visit.');
    const updated = await this.prisma.visit.update({ where: { id: visitId }, data: { status: to, ...(to === 'CLOSED' ? { closedAt: new Date() } : {}) } });
    if (to === 'CANCELLED') await this.prisma.visitAccessLink.updateMany({ where: { visitId, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.history(visitId, actor(u), 'status', { from: v.status, to });
    return updated;
  }

  // ------------------------------------------------------------------ change requests
  async decideChange(u: AuthUser, visitId: string, crId: string, accept: boolean) {
    const cr = await this.prisma.agendaChangeRequest.findUnique({ where: { id: crId }, include: { agendaItem: true } });
    if (!cr || cr.agendaItem.visitId !== visitId || cr.status !== 'PENDING') throw new NotFoundException();
    await this.prisma.$transaction(async (tx) => {
      await tx.agendaChangeRequest.update({ where: { id: crId }, data: { status: accept ? 'ACCEPTED' : 'REJECTED', decidedAt: new Date(), decidedByUserId: u.id } });
      await tx.visitAgendaItem.update({ where: { id: cr.agendaItemId }, data: accept
        ? { startsAt: cr.proposedStartsAt, endsAt: cr.proposedEndsAt, status: 'CONFIRMED' }
        : { status: 'SENT' } });
      await this.history(visitId, actor(u), accept ? 'change.accepted' : 'change.rejected', { item: cr.agendaItem.title, proposed: `${when(cr.proposedStartsAt)}` }, tx);
    });
    const contacts = cr.agendaItem.partnerOrganizationId ? await this.prisma.partnerContact.findMany({ where: { partnerOrganizationId: cr.agendaItem.partnerOrganizationId, active: true } }) : [];
    for (const c of contacts) await this.mail.send({ key: `change-decision:${crId}:${c.id}`, type: 'visit.change_decision', to: c.email,
      subject: `Your proposed time was ${accept ? 'accepted' : 'not accepted'}`, text: `Hello ${c.name},\n\nYour proposal for "${cr.agendaItem.title}" (${when(cr.proposedStartsAt)}) was ${accept ? 'accepted. The agenda is updated.' : 'not accepted. The original time stays.'}\n` });
  }

  // ------------------------------------------------------------------ startup invitations
  async inviteStartup(u: AuthUser, visitId: string, b: { startupProfileId?: string; inviteeCompanyName?: string; inviteeEmail?: string; startsAt: Date; endsAt: Date; location?: string; note?: string }) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { guests: true } });
    this.assertWithinVisit(v, b.startsAt, b.endsAt);
    const onPlatform = !!b.startupProfileId;
    if (onPlatform === !!b.inviteeEmail) throw new BadRequestException('Invite either a startup on Baltic Nexus or one by name and email.');
    let ownerEmail: string | undefined;
    if (onPlatform) {
      const s = await this.prisma.startupProfile.findUnique({ where: { id: b.startupProfileId }, include: { owner: true } });
      if (!s || s.visibilityStatus !== 'ACTIVE' || !s.optedInAt) throw new BadRequestException('Only opted-in startups can be invited.');
      ownerEmail = s.owner.email;
    } else if (!b.inviteeCompanyName) throw new BadRequestException('Company name is required.');
    const token = onPlatform ? undefined : newToken();
    const expiresAt = new Date(Math.min(addDays(new Date(), 14).getTime(), new Date(v.startDate).getTime()));
    const guest = v.guests[0];
    const inv = await this.prisma.$transaction(async (tx) => {
      const item = await tx.visitAgendaItem.create({ data: { visitId, type: 'MEETING', title: 'Startup meeting', startsAt: b.startsAt, endsAt: b.endsAt, location: b.location, status: 'PROPOSED', startupProfileId: b.startupProfileId } });
      const created = await tx.startupMeetingInvitation.create({ data: { visitId, agendaItemId: item.id, startupProfileId: b.startupProfileId, inviteeCompanyName: b.inviteeCompanyName, inviteeEmail: b.inviteeEmail, tokenHash: token ? hashToken(token) : null, note: b.note, expiresAt } });
      await this.history(visitId, actor(u), 'startup.invited', { offPlatform: !onPlatform, company: onPlatform ? undefined : b.inviteeCompanyName }, tx);
      return created;
    });
    const who = guest ? `${guest.name} (${guest.role ? guest.role + ', ' : ''}${guest.organization})` : 'a visiting investor';
    const link = onPlatform ? `${config().WEB_ORIGIN}/deals/inbox` : `${config().WEB_ORIGIN}/invite/${token}`;
    await this.mail.send({ key: `startup-invite:${inv.id}`, type: 'visit.startup_invitation', to: (ownerEmail ?? b.inviteeEmail)!,
      subject: `Meeting request from ${guest?.organization ?? 'a visiting investor'} in Vilnius`,
      text: `Hello,\n\nGo Vilnius is organizing a visit by ${who} and would like to arrange a meeting with your company.\n\nProposed time: ${when(b.startsAt)}–${formatInTimeZone(b.endsAt, 'Europe/Vilnius', 'HH:mm')}\n${b.note ? `Note: ${b.note}\n` : ''}\nAccept or decline here (valid until ${when(expiresAt)}): ${link}\n\nYour company name is shared with the visitor and partners only if you accept.\n` });
    return { invitationId: inv.id, ...(token && config().DEMO_MODE ? { demoLink: link } : {}) };
  }

  /** Accept or decline an invitation. Called by the startup owner (on-platform) or through the invite link. */
  async answerInvitation(invitationId: string, accept: boolean, by: string) {
    const inv = await this.prisma.startupMeetingInvitation.findUniqueOrThrow({ where: { id: invitationId }, include: { agendaItem: true } });
    if (inv.status !== 'PENDING') throw new BadRequestException(`This invitation is already ${inv.status.toLowerCase()}.`);
    if (inv.expiresAt < new Date()) { await this.prisma.startupMeetingInvitation.update({ where: { id: inv.id }, data: { status: 'EXPIRED' } }); throw new BadRequestException('This invitation has expired.'); }
    await this.prisma.$transaction(async (tx) => {
      await tx.startupMeetingInvitation.update({ where: { id: inv.id }, data: { status: accept ? 'ACCEPTED' : 'DECLINED', respondedAt: new Date() } });
      await tx.visitAgendaItem.update({ where: { id: inv.agendaItemId }, data: { status: accept ? 'CONFIRMED' : 'DECLINED' } });
      await this.history(inv.visitId, by, accept ? 'startup.accepted' : 'startup.declined', undefined, tx);
    });
    if (accept && !inv.startupProfileId && inv.inviteeEmail) {
      await this.mail.send({ key: `profile-offer:${inv.id}`, type: 'visit.profile_offer', to: inv.inviteeEmail, subject: 'Your free Baltic Nexus profile',
        text: `Thank you for accepting the meeting.\n\nBaltic Nexus helps Baltic startups meet investors on their own terms: your profile stays anonymous until you accept an introduction. Create a free profile any time: ${config().WEB_ORIGIN}/deals/startups\n\nAccepting this meeting did not create a profile or list your company anywhere.\n` });
      await this.prisma.startupMeetingInvitation.update({ where: { id: inv.id }, data: { profileOfferSentAt: new Date() } });
    }
  }

  // ------------------------------------------------------------------ links
  async createLink(u: AuthUser, visitId: string, b: { audience: 'PARTNER' | 'GUEST'; partnerOrganizationId?: string; visitGuestId?: string }) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: { guests: true } });
    const token = newToken();
    const expiresAt = new Date(Math.max(addDays(new Date(), 30).getTime(), addDays(new Date(v.endDate), 14).getTime()));
    const url = `${config().WEB_ORIGIN}/l/${token}`;
    let recipients: { email: string; name: string }[] = [];
    if (b.audience === 'PARTNER') {
      const p = await this.prisma.partnerOrganization.findFirst({ where: { id: b.partnerOrganizationId, hostOrganizationId: v.hostOrganizationId }, include: { contacts: { where: { active: true } } } });
      if (!p) throw new BadRequestException('Partner not found for this host organization.');
      const items = await this.prisma.visitAgendaItem.count({ where: { visitId, partnerOrganizationId: p.id } });
      if (!items) throw new BadRequestException('Add an agenda item for this partner first.');
      recipients = p.contacts.map((c) => ({ email: c.email, name: c.name }));
      await this.prisma.visitAgendaItem.updateMany({ where: { visitId, partnerOrganizationId: p.id, status: 'PROPOSED' }, data: { status: 'SENT' } });
    } else {
      const g = v.guests.find((x) => x.id === b.visitGuestId) ?? v.guests[0];
      if (!g) throw new BadRequestException('The visit has no guest.');
      b.visitGuestId = g.id; recipients = [{ email: g.email, name: g.name }];
    }
    const link = await this.prisma.visitAccessLink.create({ data: { visitId, audience: b.audience, partnerOrganizationId: b.partnerOrganizationId, visitGuestId: b.visitGuestId, tokenHash: hashToken(token), expiresAt, createdByUserId: u.id } });
    for (const r of recipients) await this.mail.send({ key: `link:${link.id}:${r.email}`, type: `visit.${b.audience.toLowerCase()}_link`, to: r.email,
      subject: b.audience === 'PARTNER' ? `Please confirm your meeting slot: ${v.title}` : `Your Vilnius programme: ${v.title}`,
      text: `Hello ${r.name},\n\n${b.audience === 'PARTNER' ? 'Please confirm, decline or propose a new time for your part of the programme' : 'Here is your up-to-date programme, documents and the feedback form'}:\n${url}\n\nThis personal link expires on ${when(expiresAt)}. Please do not forward it.\n` });
    await this.history(visitId, actor(u), 'link.created', { audience: b.audience });
    return { id: link.id, expiresAt, ...(config().DEMO_MODE ? { demoLink: url } : {}) };
  }

  // ------------------------------------------------------------------ link views (partner and guest)
  async linkView(l: Awaited<ReturnType<import('./visits.access.js').VisitAccess['link']>>) {
    const audience: Audience = l.audience === 'PARTNER' ? 'PARTNER' : 'GUEST';
    const v = l.visit;
    const where: Prisma.VisitAgendaItemWhereInput = audience === 'PARTNER'
      ? { visitId: v.id, partnerOrganizationId: l.partnerOrganizationId }
      : { visitId: v.id, status: { notIn: ['DECLINED', 'CANCELLED'] } };
    const [items, guests, docs, feedback] = await Promise.all([
      this.prisma.visitAgendaItem.findMany({ where, include: ITEM_INCLUDE, orderBy: { startsAt: 'asc' } }),
      this.prisma.visitGuest.findMany({ where: { visitId: v.id }, select: { name: true, organization: true, role: true } }), // no email or phone
      this.prisma.visitDocument.findMany({ where: { visitId: v.id, deletedAt: null, visibility: audience === 'PARTNER' ? 'PARTNERS' : 'GUEST',
        ...(audience === 'PARTNER' ? { OR: [{ agendaItemId: null }, { agendaItem: { partnerOrganizationId: l.partnerOrganizationId } }] } : {}) }, orderBy: { uploadedAt: 'desc' } }),
      this.prisma.visitFeedback.findMany({ where: { visitId: v.id, authorKey: l.id } }),
    ]);
    return {
      audience, expiresAt: l.expiresAt,
      visit: { title: v.title, startDate: v.startDate, endDate: v.endDate, status: v.status, purpose: audience === 'PARTNER' ? v.purpose : undefined },
      partner: l.partner ? { name: l.partner.name } : null, guest: l.guest ? { name: l.guest.name } : null, guests,
      items: items.map((i) => presentItem(i, audience)),
      documents: docs.map((d) => ({ id: d.id, originalFilename: d.originalFilename, sizeBytes: d.sizeBytes, agendaItemId: d.agendaItemId })),
      feedback: feedback.map((f) => ({ agendaItemId: f.agendaItemId, rating: f.rating, comments: f.comments, followUpNeeded: f.followUpNeeded, followUpNotes: f.followUpNotes })),
      feedbackOpen: ['IN_PROGRESS', 'COMPLETED', 'CONFIRMED'].includes(v.status),
    };
  }

  async partnerItem(l: { id: string; audience: string; visitId: string; partnerOrganizationId: string | null }, itemId: string) {
    if (l.audience !== 'PARTNER') throw new ForbiddenException('Guests cannot change the agenda.');
    const item = await this.prisma.visitAgendaItem.findUnique({ where: { id: itemId } });
    if (!item || item.visitId !== l.visitId || item.partnerOrganizationId !== l.partnerOrganizationId) throw new NotFoundException();
    return item;
  }

  async notifyCoordinator(visitId: string, key: string, subject: string, text: string) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId } });
    const lead = await this.prisma.user.findUnique({ where: { id: v.leadCoordinatorUserId } });
    if (lead) await this.mail.send({ key, type: 'visit.coordinator_update', to: lead.email, subject: `${v.title}: ${subject}`, text: `${text}\n\nOpen the programme: ${config().WEB_ORIGIN}/visits/${visitId}\n`, relatedType: 'Visit', relatedId: visitId });
  }

  // ------------------------------------------------------------------ feedback and report
  async saveFeedback(visitId: string, author: { type: 'GUEST' | 'PARTNER' | 'COORDINATOR'; key: string }, b: { agendaItemId?: string | null; rating?: number; comments?: string; followUpNeeded?: boolean; followUpNotes?: string }) {
    const existing = await this.prisma.visitFeedback.findFirst({ where: { visitId, agendaItemId: b.agendaItemId ?? null, authorKey: author.key } });
    const data = { rating: b.rating ?? null, comments: b.comments ?? null, followUpNeeded: !!b.followUpNeeded, followUpNotes: b.followUpNotes ?? null, submittedAt: new Date() };
    return existing
      ? this.prisma.visitFeedback.update({ where: { id: existing.id }, data })
      : this.prisma.visitFeedback.create({ data: { visitId, agendaItemId: b.agendaItemId ?? null, authorType: author.type, authorKey: author.key, ...data } });
  }

  async report(visitId: string) {
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id: visitId }, include: {
      guests: { select: { name: true, organization: true } }, agendaItems: { include: ITEM_INCLUDE, orderBy: { startsAt: 'asc' } },
      feedback: { include: { agendaItem: { select: { title: true } } } }, accessLinks: { include: { partner: { select: { name: true } }, guest: { select: { name: true } } } },
    } });
    const meetings = v.agendaItems.filter((i) => ['MEETING', 'SITE_VISIT'].includes(i.type) && !['DECLINED', 'CANCELLED'].includes(i.status));
    const changes = v.agendaItems.flatMap((i) => i.changeRequests ?? []);
    const ratings = v.feedback.filter((f) => f.rating != null && f.authorType !== 'COORDINATOR').map((f) => f.rating!);
    const linkName = new Map(v.accessLinks.map((l) => [l.id, l.partner?.name ?? l.guest?.name ?? 'Link']));
    const authorName = (f: { authorType: string; authorKey: string }) => f.authorType === 'COORDINATOR' ? 'Coordinator' : linkName.get(f.authorKey) ?? f.authorType;
    return {
      visit: { id: v.id, title: v.title, status: v.status, startDate: v.startDate, endDate: v.endDate, coordinatorSummary: v.coordinatorSummary, guests: v.guests },
      metrics: {
        meetings: meetings.length, confirmed: meetings.filter((i) => i.status === 'CONFIRMED').length, agendaItems: v.agendaItems.length,
        changeRequests: changes.length, changesAccepted: changes.filter((c) => c.status === 'ACCEPTED').length,
        averageRating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null, ratingsCount: ratings.length,
      },
      feedback: v.feedback.map((f) => ({ author: authorName(f), authorType: f.authorType, item: f.agendaItem?.title ?? 'Overall visit', rating: f.rating, comments: f.comments, followUpNeeded: f.followUpNeeded, followUpNotes: f.followUpNotes })),
      followUps: v.feedback.filter((f) => f.followUpNeeded).map((f) => ({ by: authorName(f), notes: f.followUpNotes ?? f.comments ?? '' })),
      agenda: v.agendaItems.map((i) => presentItem(i, 'COORDINATOR')),
    };
  }

  // ------------------------------------------------------------------ documents
  async upload(visitId: string, file: Express.Multer.File | undefined, visibility: 'INTERNAL' | 'PARTNERS' | 'GUEST', agendaItemId: string | undefined, by: { userId?: string; linkId?: string }) {
    if (!file) throw new BadRequestException('Choose a file.');
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'];
    if (!allowed.includes(file.mimetype)) throw new BadRequestException('Allowed: PDF, DOCX, XLSX, PPTX, PNG, JPG.');
    if (file.size > 25 * 1024 * 1024) throw new BadRequestException('Maximum file size is 25 MB.');
    if (agendaItemId && !(await this.prisma.visitAgendaItem.findFirst({ where: { id: agendaItemId, visitId } }))) throw new BadRequestException('Unknown agenda item.');
    const storageKey = await this.storage.put(`visits/${visitId}`, file.buffer, file.mimetype);
    const d = await this.prisma.visitDocument.create({ data: { visitId, agendaItemId, storageKey, originalFilename: file.originalname, mimeType: file.mimetype, sizeBytes: file.size, visibility, uploadedByUserId: by.userId, uploadedByAccessLinkId: by.linkId } });
    await this.history(visitId, by.userId ? `user:${by.userId}` : `link:${by.linkId}`, 'document.uploaded', { name: file.originalname, visibility });
    const { storageKey: _k, ...rest } = d; return rest;
  }

  async downloadUrl(docId: string, visitId: string, allowed: (d: { visibility: string; agendaItemId: string | null }) => Promise<boolean> | boolean) {
    const d = await this.prisma.visitDocument.findUnique({ where: { id: docId } });
    if (!d || d.visitId !== visitId || d.deletedAt || !(await allowed(d))) throw new NotFoundException();
    return { url: await this.storage.downloadUrl(d.storageKey, d.originalFilename, d.mimeType) };
  }
}
