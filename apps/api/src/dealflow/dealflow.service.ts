import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { QueueService } from '../queue/queue.service.js';
import { AuditService } from '../common/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { addDays, vilniusDate } from '../common/time.js';
import { config } from '../config.js';
import type { AuthUser } from '../common/auth.js';
import type { FollowUpChannel, Prisma } from '../generated/prisma/client.js';

export const DAILY_LIMIT = 3;
const REQUEST_DAYS = 14;

export interface DisclosureInput { companyName: boolean; website: boolean; contactEmail: boolean; contactPhone: boolean; linkedinCompanyUrl: boolean; deck: boolean; preferredFollowUp: FollowUpChannel }

@Injectable()
export class DealflowService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly queue: QueueService, private readonly audit: AuditService, private readonly storage: StorageService) {}
  onModuleInit() { this.queue.register('deals.expire', () => this.expireRequests()); }

  /** The signed-in user's active firm membership (one per user in the MVP). */
  async membership(u: AuthUser) {
    const m = await this.prisma.investorMembership.findFirst({ where: { userId: u.id, status: 'ACTIVE' }, include: { firm: true } });
    if (!m) throw new ForbiddenException('Join or create an investor firm first.');
    return m;
  }

  private async recipientsFor(firmId: string, senderId: string) {
    const admins = await this.prisma.investorMembership.findMany({ where: { investorFirmId: firmId, role: 'ADMIN', status: 'ACTIVE' }, include: { user: true } });
    const sender = await this.prisma.user.findUnique({ where: { id: senderId } });
    return [...new Map([...(sender ? [sender] : []), ...admins.flatMap((a) => (a.user ? [a.user] : []))].map((x) => [x.email, x])).values()];
  }

  // ------------------------------------------------------------------ requests
  async createRequest(u: AuthUser, startupId: string, note?: string) {
    if (!u.emailVerified) throw new ForbiddenException('Verify your email before requesting introductions.');
    if (u.status !== 'ACTIVE') throw new ForbiddenException('Your account is held for review. An admin will contact you.');
    const m = await this.membership(u);
    if (m.firm.status !== 'ACTIVE') throw new ForbiddenException('Your firm is held for review.');
    const s = await this.prisma.startupProfile.findUnique({ where: { id: startupId }, include: { opportunities: { where: { status: 'ACTIVE' }, take: 1 }, owner: true } });
    if (!s || s.visibilityStatus !== 'ACTIVE' || !s.optedInAt || !s.opportunities[0]) throw new NotFoundException('This opportunity is not available.');
    const today = vilniusDate();
    try {
      const req = await this.prisma.$transaction(async (tx) => {
        // Atomic per-firm daily limit in Europe/Vilnius: insert-if-missing, then a conditional increment.
        await tx.firmDailyRequestCount.createMany({ data: [{ investorFirmId: m.investorFirmId, localDate: today, count: 0 }], skipDuplicates: true });
        const bumped = await tx.$executeRaw`UPDATE "FirmDailyRequestCount" SET count = count + 1 WHERE "investorFirmId" = ${m.investorFirmId} AND "localDate" = ${today} AND count < ${DAILY_LIMIT}`;
        if (bumped === 0) throw new HttpException(`Your firm has used today's ${DAILY_LIMIT} introduction requests. The limit resets at midnight Vilnius time.`, 429);
        return tx.introductionRequest.create({ data: { startupProfileId: s.id, opportunityId: s.opportunities[0]!.id, investorFirmId: m.investorFirmId, requestedByUserId: u.id, note: note || null, expiresAt: addDays(new Date(), REQUEST_DAYS) } });
      });
      await this.audit.record(`user:${u.id}`, 'request.create', 'IntroductionRequest', req.id, { firm: m.investorFirmId });
      await this.mail.send({ key: `request-new:${req.id}`, type: 'deals.request_new', to: s.owner.email, subject: 'New introduction request on Baltic Nexus',
        text: `Hello,\n\n${u.displayName} (${m.firm.name}, ${m.firm.investorType}) would like an introduction to ${s.companyName}.\n${note ? `\nTheir note: "${note}"\n` : ''}\nYour identity stays hidden unless you accept and choose what to share. Respond within ${REQUEST_DAYS} days: ${config().WEB_ORIGIN}/deals/inbox\n` });
      return req;
    } catch (e: any) {
      if (e?.code === 'P2002' || /one_open_request_per_firm/.test(String(e?.message))) throw new ConflictException('Your firm already has an open request with this startup.');
      throw e;
    }
  }

  async decide(u: AuthUser, requestId: string, accept: boolean, d?: DisclosureInput) {
    const r = await this.prisma.introductionRequest.findUnique({ where: { id: requestId }, include: { startup: { include: { decks: { where: { replacedAt: null } } } }, firm: true } });
    if (!r || r.startup.ownerUserId !== u.id) throw new NotFoundException();
    if (r.status !== 'PENDING') throw new BadRequestException(`This request is already ${r.status.toLowerCase()}.`);
    if (accept) {
      if (!d) throw new BadRequestException('Choose what to share.');
      const missing = ([['contactPhone', r.startup.contactPhone], ['linkedinCompanyUrl', r.startup.linkedinCompanyUrl]] as const).filter(([k, v]) => d[k] && !v).map(([k]) => k);
      if (missing.length) throw new BadRequestException(`Add ${missing.join(' and ')} to your profile before sharing it.`);
      if (d.deck && !r.startup.decks[0]) throw new BadRequestException('Upload a pitch deck before sharing it.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.introductionRequest.update({ where: { id: r.id }, data: { status: accept ? 'ACCEPTED' : 'DECLINED', respondedAt: new Date() } });
      if (accept && d) {
        const { deck, ...fields } = d;
        await tx.disclosure.create({ data: { introductionRequestId: r.id, ...fields } });
        if (deck) await tx.deckAccess.create({ data: { introductionRequestId: r.id, pitchDeckId: r.startup.decks[0]!.id } });
      }
      await this.audit.record(`user:${u.id}`, accept ? 'request.accept' : 'request.decline', 'IntroductionRequest', r.id, accept ? { disclosed: Object.entries(d!).filter(([, v]) => v === true).map(([k]) => k) } : undefined, tx);
    });
    for (const to of await this.recipientsFor(r.investorFirmId, r.requestedByUserId)) {
      await this.mail.send({ key: `request-decision:${r.id}:${to.email}`, type: 'deals.request_decision', to: to.email,
        subject: accept ? 'Your introduction request was accepted' : 'Your introduction request was declined',
        text: accept ? `Good news: the startup accepted your firm's request and shared selected details.\nOpen the introduction: ${config().WEB_ORIGIN}/deals/requests/${r.id}\n`
          : `The startup declined your firm's introduction request. Its identity stays private.\n` });
    }
  }

  /** Change what an accepted introduction shows. Details already seen or downloaded cannot be recalled. */
  async updateDisclosure(u: AuthUser, requestId: string, d: DisclosureInput) {
    const r = await this.prisma.introductionRequest.findUnique({ where: { id: requestId }, include: { startup: { include: { decks: { where: { replacedAt: null } } } }, disclosure: true, deckAccess: true } });
    if (!r || r.startup.ownerUserId !== u.id || r.status !== 'ACCEPTED' || !r.disclosure) throw new NotFoundException();
    const { deck, ...fields } = d;
    await this.prisma.$transaction(async (tx) => {
      await tx.disclosure.update({ where: { id: r.disclosure!.id }, data: fields });
      const active = r.deckAccess.find((g) => g.status === 'ACTIVE');
      if (deck && !active && r.startup.decks[0]) {
        const revoked = r.deckAccess.length > 0;
        if (revoked) throw new BadRequestException('Deck access was revoked for this investor and cannot be restored.');
        await tx.deckAccess.create({ data: { introductionRequestId: r.id, pitchDeckId: r.startup.decks[0].id } });
      }
      if (!deck && active) await tx.deckAccess.update({ where: { id: active.id }, data: { status: 'REVOKED', revokedAt: new Date() } });
      await this.audit.record(`user:${u.id}`, 'disclosure.update', 'IntroductionRequest', r.id, { fields: Object.entries(d).filter(([, v]) => v === true).map(([k]) => k) }, tx);
    });
  }

  /** Pause or remove a listing: close pending requests and tell those investors. Accepted introductions stay. */
  async closeListing(startupId: string, to: 'PAUSED' | 'REMOVED', actor: string) {
    const pending = await this.prisma.introductionRequest.findMany({ where: { startupProfileId: startupId, status: 'PENDING' } });
    await this.prisma.$transaction([
      this.prisma.startupProfile.update({ where: { id: startupId }, data: { visibilityStatus: to } }),
      this.prisma.introductionRequest.updateMany({ where: { startupProfileId: startupId, status: 'PENDING' }, data: { status: 'CLOSED_BY_STARTUP', respondedAt: new Date() } }),
    ]);
    await this.audit.record(actor, to === 'PAUSED' ? 'startup.pause' : 'startup.remove', 'StartupProfile', startupId, { closedRequests: pending.length });
    for (const r of pending) for (const to2 of await this.recipientsFor(r.investorFirmId, r.requestedByUserId))
      await this.mail.send({ key: `request-closed:${r.id}:${to2.email}`, type: 'deals.request_closed', to: to2.email, subject: 'An introduction request was closed',
        text: 'The startup paused its listing, so your pending introduction request was closed. Its identity stays private.\n' });
  }

  async expireRequests(now = new Date()) {
    const due = await this.prisma.introductionRequest.findMany({ where: { status: 'PENDING', expiresAt: { lt: now } } });
    for (const r of due) {
      const res = await this.prisma.introductionRequest.updateMany({ where: { id: r.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      if (!res.count) continue;
      for (const to of await this.recipientsFor(r.investorFirmId, r.requestedByUserId))
        await this.mail.send({ key: `request-expired:${r.id}:${to.email}`, type: 'deals.request_expired', to: to.email, subject: 'An introduction request expired',
          text: `Your firm's introduction request received no answer within ${REQUEST_DAYS} days and has expired. The startup's identity stays private.\n` });
    }
    return due.length;
  }

  // ------------------------------------------------------------------ investor view of a request
  async firmRequestView(u: AuthUser, requestId: string) {
    const m = await this.membership(u);
    const r = await this.prisma.introductionRequest.findUnique({ where: { id: requestId }, include: {
      startup: { include: { opportunities: { where: { status: 'ACTIVE' }, take: 1 }, decks: { where: { replacedAt: null } } } }, disclosure: true,
      deckAccess: { where: { status: 'ACTIVE' }, include: { deck: true } }, requestedBy: { select: { displayName: true } } } });
    if (!r || r.investorFirmId !== m.investorFirmId) throw new NotFoundException(); // scoped to the firm on the request
    const d = r.disclosure;
    const s = r.startup;
    const disclosed = r.status === 'ACCEPTED' && d ? {
      // Latest values, only for the fields granted on this request.
      companyName: d.companyName ? s.companyName : undefined, website: d.website ? s.website : undefined, contactEmail: d.contactEmail ? s.companyContactEmail : undefined,
      contactPhone: d.contactPhone ? s.contactPhone : undefined, linkedinCompanyUrl: d.linkedinCompanyUrl ? s.linkedinCompanyUrl : undefined, preferredFollowUp: d.preferredFollowUp,
      deck: r.deckAccess[0] ? { filename: r.deckAccess[0].deck.originalFilename, version: r.deckAccess[0].deck.version } : null,
    } : null;
    const { anonymousCard } = await import('./present.js');
    return { id: r.id, status: r.status, note: r.note, createdAt: r.createdAt, expiresAt: r.expiresAt, respondedAt: r.respondedAt, requestedBy: r.requestedBy.displayName,
      card: anonymousCard(s, s.opportunities[0]), disclosed };
  }

  async deckUrl(u: AuthUser, requestId: string) {
    const m = await this.membership(u);
    const r = await this.prisma.introductionRequest.findUnique({ where: { id: requestId }, include: { deckAccess: { where: { status: 'ACTIVE' }, include: { deck: true } } } });
    // Every condition is re-checked on each download: firm membership, accepted request, active grant, current deck.
    if (!r || r.investorFirmId !== m.investorFirmId || r.status !== 'ACCEPTED' || !r.deckAccess[0] || r.deckAccess[0].deck.replacedAt) throw new NotFoundException();
    const deck = r.deckAccess[0].deck;
    await this.audit.record(`user:${u.id}`, 'deck.download', 'PitchDeck', deck.id, { request: r.id });
    return { url: await this.storage.downloadUrl(deck.storageKey, deck.originalFilename, deck.mimeType) };
  }
}

export type DisclosureShape = Prisma.DisclosureCreateInput;
