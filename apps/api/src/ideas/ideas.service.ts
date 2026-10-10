import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { QueueService } from '../queue/queue.service.js';
import { AuditService } from '../common/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { NotificationService } from '../network/notifications.js';
import { addDays, vilniusDate } from '../common/time.js';
import { can } from '../common/permissions.js';
import { config } from '../config.js';
import { tr } from '../common/i18n.js';
import { viewerSections } from './sections.js';
import type { AuthUser } from '../common/auth.js';
import type { FollowUpChannel, Idea, IdeaSectionKind } from '../generated/prisma/client.js';

export const DAILY_LIMIT = 3;
const REQUEST_DAYS = 14;

export interface DisclosureInput {
  title: boolean; fullDescription: boolean; companyName: boolean; website: boolean; contactEmail: boolean; contactPhone: boolean;
  linkedinUrl: boolean; patentNumber: boolean; authorProfile: boolean; document: boolean; preferredFollowUp: FollowUpChannel;
  /** Locked sections unlocked for this requester. */
  sections?: IdeaSectionKind[];
}
const FIELDS = ['title', 'fullDescription', 'companyName', 'website', 'contactEmail', 'contactPhone', 'linkedinUrl', 'patentNumber'] as const;

/**
 * The anonymous card: the only shape of an idea that Investors and Businesses see before an accepted request.
 * Never add the title, description, company, website, contact details, patent number, author or documents here.
 */
export function ideaCard(i: Idea) {
  return {
    id: i.id, kind: i.kind, visibility: i.visibility, summary: i.summary, sector: i.sector, sectorTags: i.sectorTags, country: i.country, stage: i.stage,
    raising: i.raising, amount: i.raising ? { minEur: i.amountMinEur, maxEur: i.amountMaxEur } : null, useOfFunds: i.raising ? i.useOfFunds : null,
    tractionSummary: i.tractionSummary, teamSize: i.teamSize, patentStatus: i.patentStatus, publishedAt: i.publishedAt,
  };
}

/** Words in the public text that could reveal who is behind the idea. Publishing is refused while any remain. */
export function identifyingProblems(i: Pick<Idea, 'companyName' | 'website' | 'patentNumber' | 'summary' | 'tractionSummary' | 'useOfFunds'>): string[] {
  const out: string[] = [];
  const text = [i.summary, i.tractionSummary, i.useOfFunds].filter(Boolean).join(' ').toLowerCase();
  const words = (i.companyName ?? '').toLowerCase().replace(/\b(uab|oü|ou|sia|as|ab|ltd|inc|gmbh|mb|vsi)\b|\(.*?\)/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter((w) => w.length > 3);
  for (const w of words) if (text.includes(w)) out.push(`The public text mentions "${w}", which may identify the company.`);
  if (i.website) {
    try {
      const host = new URL(i.website).hostname.replace(/^www\./, '').split('.')[0]!;
      if (host.length > 3 && text.includes(host)) out.push(`The public text mentions "${host}" from the website address.`);
    } catch { /* validated on input */ }
  }
  if (i.patentNumber && text.replace(/\s/g, '').includes(i.patentNumber.toLowerCase().replace(/\s/g, ''))) out.push('The public text contains the patent number.');
  return out;
}

@Injectable()
export class IdeasService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly queue: QueueService,
    private readonly audit: AuditService, private readonly storage: StorageService, private readonly notify: NotificationService) {}

  onModuleInit() { this.queue.register('ideas.expire', () => this.expireRequests()); }

  async own(u: AuthUser, id: string) {
    const i = await this.prisma.idea.findUnique({ where: { id } });
    if (!i || i.authorUserId !== u.id || i.status === 'REMOVED') throw new NotFoundException();
    return i;
  }

  /** Whether this person may see the idea's card: public ideas, private ideas they are invited to, or an unlisted link. */
  async canSee(u: AuthUser, i: Idea, viaToken = false) {
    if (i.authorUserId === u.id) return true;
    if (i.status !== 'ACTIVE') return false;
    if (i.visibility === 'UNLISTED') return viaToken || !!(await this.prisma.contactRequest.findFirst({ where: { ideaId: i.id, requesterId: u.id }, select: { id: true } }));
    if (!can(u, 'ideas.browse')) return false;
    if (i.visibility === 'PUBLIC') return true;
    return !!(await this.prisma.ideaInvite.findUnique({ where: { ideaId_userId: { ideaId: i.id, userId: u.id } } }));
  }

  /** Locked sections the author unlocked for this person through an accepted request. */
  async grantedKinds(userId: string, ideaId: string) {
    const rows = await this.prisma.sectionAccess.findMany({ where: { request: { ideaId, requesterId: userId, status: 'ACCEPTED' } }, select: { kind: true } });
    return new Set(rows.map((r) => r.kind));
  }

  /** Sections as this person may see them (never the bodies of sections still locked for them). */
  async sectionsFor(u: AuthUser, ideaId: string) {
    const [rows, granted] = await Promise.all([this.prisma.ideaSection.findMany({ where: { ideaId } }), this.grantedKinds(u.id, ideaId)]);
    return viewerSections(rows, granted);
  }

  /**
   * A two-minute link to a section's PDF: for the author, for anyone who may see the card when the section is
   * unlocked, and for requesters the author unlocked it for. Checked again on every download.
   */
  async sectionDocumentUrl(u: AuthUser, ideaId: string, kind: IdeaSectionKind, viaToken = false) {
    const i = await this.prisma.idea.findUnique({ where: { id: ideaId } });
    const s = i ? await this.prisma.ideaSection.findUnique({ where: { ideaId_kind: { ideaId, kind } } }) : null;
    if (!i || !s?.documentKey || !(await this.canSee(u, i, viaToken))) throw new NotFoundException('No document is shared with you.');
    const allowed = i.authorUserId === u.id || !s.locked || (await this.grantedKinds(u.id, ideaId)).has(kind);
    if (!allowed) throw new NotFoundException('No document is shared with you.');
    await this.audit.record(`user:${u.id}`, 'idea.section_document_download', 'Idea', ideaId, { kind });
    return { url: await this.storage.downloadUrl(s.documentKey, s.documentName ?? 'document.pdf', 'application/pdf') };
  }

  /** Keeps exactly the chosen locked sections unlocked for one request. */
  private async setSectionAccess(tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0], ideaId: string, requestId: string, kinds: IdeaSectionKind[]) {
    const lockedKinds = (await tx.ideaSection.findMany({ where: { ideaId, locked: true, kind: { in: kinds } }, select: { kind: true } })).map((s) => s.kind);
    await tx.sectionAccess.deleteMany({ where: { requestId, kind: { notIn: lockedKinds } } });
    await tx.sectionAccess.createMany({ data: lockedKinds.map((kind) => ({ requestId, kind })), skipDuplicates: true });
  }

  async requestContact(u: AuthUser, ideaId: string, note: string | undefined, viaToken: boolean, withConnection = false) {
    if (u.status !== 'ACTIVE') throw new ForbiddenException('Your account is held for review.');
    const i = await this.prisma.idea.findUnique({ where: { id: ideaId }, include: { author: { select: { email: true, displayName: true, locale: true } } } });
    if (!i || i.authorUserId === u.id || !(await this.canSee(u, i, viaToken))) throw new NotFoundException('This idea is not available.');
    const today = vilniusDate();
    try {
      const req = await this.prisma.$transaction(async (tx) => {
        // Atomic per-person daily limit (Vilnius day): insert-if-missing, then a conditional increment.
        await tx.contactRequestDay.createMany({ data: [{ userId: u.id, localDate: today, count: 0 }], skipDuplicates: true });
        const bumped = await tx.$executeRaw`UPDATE "ContactRequestDay" SET count = count + 1 WHERE "userId" = ${u.id} AND "localDate" = ${today} AND count < ${DAILY_LIMIT}`;
        if (bumped === 0) throw new HttpException(`You have used today's ${DAILY_LIMIT} contact requests. The limit resets at midnight Vilnius time.`, 429);
        return tx.contactRequest.create({ data: { ideaId, requesterId: u.id, note: note || null, withConnection, expiresAt: addDays(new Date(), REQUEST_DAYS) } });
      });
      await this.audit.record(`user:${u.id}`, 'idea.contact_request', 'ContactRequest', req.id, { ideaId, withConnection });
      const loc = i.author.locale;
      await this.notify.notify(i.authorUserId, 'idea.request', withConnection ? tr(loc, { en: `${u.displayName} asked for details about your idea`, lt: `${u.displayName} paprašė išsamesnės informacijos apie jūsų idėją` })
        : tr(loc, { en: 'Someone asked to contact you about your idea', lt: 'Kažkas nori su jumis susisiekti dėl jūsų idėjos' }), { body: note, link: '/ideas/inbox' });
      const summary = i.summary.slice(0, 80);
      await this.mail.send({ key: `idea-request:${req.id}`, type: 'idea.request', to: i.author.email,
        subject: tr(loc, { en: withConnection ? 'New request for details about your idea on Baltic Nexus' : 'New contact request for your idea on Baltic Nexus', lt: withConnection ? 'Nauja užklausa dėl jūsų idėjos detalių Baltic Nexus' : 'Nauja kontakto užklausa dėl jūsų idėjos Baltic Nexus' }),
        text: tr(loc, {
          en: `Hello ${i.author.displayName},\n\n${u.displayName} would like ${withConnection ? 'more details about' : 'to get in touch about'} your idea “${summary}”.${note ? `\n\nTheir note: “${note}”` : ''}\n\nYou stay anonymous unless you accept and choose what to share.${withConnection ? ' Accepting also connects you, so you can message and meet.' : ''} Answer within ${REQUEST_DAYS} days: ${config().WEB_ORIGIN}/ideas/inbox\n`,
          lt: `Sveiki, ${i.author.displayName},\n\n${u.displayName} ${withConnection ? 'norėtų sužinoti daugiau apie' : 'norėtų susisiekti dėl'} jūsų idėjos „${summary}“.${note ? `\n\nŽinutė: „${note}“` : ''}\n\nLiekate anonimiški, kol nepriimate ir nepasirenkate, ką parodyti.${withConnection ? ' Priėmus jūs taip pat susijungsite, todėl galėsite rašyti žinutes ir susitikti.' : ''} Atsakykite per ${REQUEST_DAYS} d.: ${config().WEB_ORIGIN}/ideas/inbox\n`,
        }) });
      return req;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You already have an open request for this idea.');
      throw e;
    }
  }

  async decide(u: AuthUser, requestId: string, accept: boolean, d?: DisclosureInput) {
    const r = await this.prisma.contactRequest.findUnique({ where: { id: requestId }, include: { idea: { include: { documents: { where: { replacedAt: null } } } }, requester: { select: { id: true, email: true, displayName: true } } } });
    if (!r || r.idea.authorUserId !== u.id) throw new NotFoundException();
    if (r.status !== 'PENDING') throw new BadRequestException('This request was already answered.');
    const doc = r.idea.documents[0];
    if (accept && d) {
      if (d.companyName && !r.idea.companyName) throw new BadRequestException('Add the company name before sharing it.');
      if (d.website && !r.idea.website) throw new BadRequestException('Add a website before sharing it.');
      if (d.contactPhone && !r.idea.contactPhone) throw new BadRequestException('Add a phone number before sharing it.');
      if (d.linkedinUrl && !r.idea.linkedinUrl) throw new BadRequestException('Add a LinkedIn link before sharing it.');
      if (d.patentNumber && !r.idea.patentNumber) throw new BadRequestException('Add the patent number before sharing it.');
      if (d.document && !doc) throw new BadRequestException('Upload a document before sharing it.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.contactRequest.update({ where: { id: requestId }, data: { status: accept ? 'ACCEPTED' : 'DECLINED', respondedAt: new Date() } });
      if (accept && d) {
        const { document, sections, ...flags } = d;
        await tx.ideaDisclosure.create({ data: { requestId, ...flags } });
        if (document && doc) await tx.documentAccess.create({ data: { requestId, documentId: doc.id } });
        await this.setSectionAccess(tx, r.ideaId, requestId, sections ?? []);
        if (d.authorProfile || r.withConnection) await this.connect(tx, u.id, r.requester.id);
      }
      await this.audit.record(`user:${u.id}`, accept ? 'idea.request_accept' : 'idea.request_decline', 'ContactRequest', requestId,
        accept && d ? { shared: Object.entries(d).filter(([k, v]) => v === true && k !== 'preferredFollowUp').map(([k]) => k), sections: d.sections ?? [] } : undefined, tx);
    });
    await this.notify.notify(r.requester.id, accept ? 'idea.accepted' : 'idea.declined', accept ? 'Your contact request was accepted' : 'Your contact request was declined', { link: accept ? `/ideas/requests/${requestId}` : '/ideas/requests' });
    await this.mail.send({ key: `idea-decision:${requestId}`, type: 'idea.decision', to: r.requester.email, subject: accept ? 'Your contact request was accepted' : 'Your contact request was declined',
      text: accept ? `Hello ${r.requester.displayName},\n\nThe author accepted your request and shared some details: ${config().WEB_ORIGIN}/ideas/requests/${requestId}\n`
        : `Hello ${r.requester.displayName},\n\nThe author declined your contact request this time. Their identity stays private.\n` });
    return { ok: true };
  }

  /** Revealing the author's profile connects the two people, so they can message and meet. */
  private async connect(tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0], authorId: string, requesterId: string) {
    const [low, high] = authorId < requesterId ? [authorId, requesterId] : [requesterId, authorId];
    const open = await tx.connection.findFirst({ where: { userLowId: low, userHighId: high, status: { in: ['PENDING', 'ACCEPTED'] } } });
    if (open) { if (open.status === 'PENDING') await tx.connection.update({ where: { id: open.id }, data: { status: 'ACCEPTED', respondedAt: new Date() } }); }
    else await tx.connection.create({ data: { requesterId, addresseeId: authorId, userLowId: low, userHighId: high, status: 'ACCEPTED', origin: 'IDEA', respondedAt: new Date() } });
    await tx.conversation.upsert({ where: { userLowId_userHighId: { userLowId: low, userHighId: high } }, update: {},
      create: { userLowId: low, userHighId: high, members: { create: [{ userId: low }, { userId: high }] } } });
  }

  /** Changes what one requester can see. Turning a field off hides it from now on; a revoked document cannot be shared again. */
  async updateDisclosure(u: AuthUser, requestId: string, d: DisclosureInput) {
    const r = await this.prisma.contactRequest.findUnique({ where: { id: requestId }, include: { idea: { include: { documents: { where: { replacedAt: null } } } }, disclosure: true, documentAccess: true } });
    if (!r || r.idea.authorUserId !== u.id) throw new NotFoundException();
    if (r.status !== 'ACCEPTED' || !r.disclosure) throw new BadRequestException('Only accepted requests have shared details.');
    const active = r.documentAccess.find((g) => g.status === 'ACTIVE');
    if (d.document && !active && r.documentAccess.length) throw new BadRequestException('Document access was revoked and cannot be restored.');
    const { document, sections, ...flags } = d;
    await this.prisma.$transaction(async (tx) => {
      await tx.ideaDisclosure.update({ where: { requestId }, data: flags });
      if (sections) await this.setSectionAccess(tx, r.ideaId, requestId, sections);
      if (!document && active) await tx.documentAccess.update({ where: { id: active.id }, data: { status: 'REVOKED', revokedAt: new Date() } });
      if (document && !active && r.idea.documents[0]) await tx.documentAccess.create({ data: { requestId, documentId: r.idea.documents[0].id } });
      if (flags.authorProfile && !r.disclosure!.authorProfile) await this.connect(tx, u.id, r.requesterId);
      await this.audit.record(`user:${u.id}`, 'idea.disclosure_update', 'ContactRequest', requestId, undefined, tx);
    });
    return { ok: true };
  }

  /** The requester's view: the card plus only the fields the author shares now, read live. */
  async requesterView(u: AuthUser, requestId: string) {
    const r = await this.prisma.contactRequest.findUnique({ where: { id: requestId }, include: { idea: { include: { author: { select: { id: true, displayName: true, accountType: true } } } }, disclosure: true,
      documentAccess: { where: { status: 'ACTIVE' }, include: { document: true } } } });
    if (!r || r.requesterId !== u.id) throw new NotFoundException();
    const d = r.status === 'ACCEPTED' ? r.disclosure : null;
    const disclosed = d ? {
      ...Object.fromEntries(FIELDS.filter((f) => d[f]).map((f) => [f, r.idea[f]])),
      author: d.authorProfile || r.withConnection ? r.idea.author : null,
      document: r.documentAccess[0] && !r.documentAccess[0].document.replacedAt ? { filename: r.documentAccess[0].document.filename, version: r.documentAccess[0].document.version } : null,
      preferredFollowUp: d.preferredFollowUp,
    } : null;
    const [rows, access] = await Promise.all([this.prisma.ideaSection.findMany({ where: { ideaId: r.ideaId } }),
      r.status === 'ACCEPTED' ? this.prisma.sectionAccess.findMany({ where: { requestId }, select: { kind: true } }) : []]);
    const sections = viewerSections(rows, new Set(access.map((a) => a.kind)));
    return { id: r.id, status: r.status, note: r.note, withConnection: r.withConnection, createdAt: r.createdAt, respondedAt: r.respondedAt, expiresAt: r.expiresAt, card: ideaCard(r.idea), disclosed, sections };
  }

  /** Every download re-checks the requester, acceptance and an active grant to the current document. */
  async documentUrl(u: AuthUser, requestId: string) {
    const r = await this.prisma.contactRequest.findUnique({ where: { id: requestId }, include: { documentAccess: { where: { status: 'ACTIVE' }, include: { document: true } } } });
    const g = r?.documentAccess[0];
    if (!r || r.requesterId !== u.id || r.status !== 'ACCEPTED' || !g || g.document.replacedAt) throw new NotFoundException('No document is shared with you.');
    await this.audit.record(`user:${u.id}`, 'idea.document_download', 'IdeaDocument', g.documentId, { requestId });
    return { url: await this.storage.downloadUrl(g.document.storageKey, g.document.filename, g.document.mimeType) };
  }

  /** Pausing or removing an idea closes its open requests and tells the requesters. Accepted contacts stay. */
  async close(u: AuthUser, id: string, status: 'PAUSED' | 'REMOVED') {
    await this.own(u, id);
    const open = await this.prisma.contactRequest.findMany({ where: { ideaId: id, status: 'PENDING' }, include: { requester: { select: { email: true, displayName: true } } } });
    await this.prisma.$transaction([
      this.prisma.idea.update({ where: { id }, data: { status } }),
      this.prisma.contactRequest.updateMany({ where: { ideaId: id, status: 'PENDING' }, data: { status: 'CLOSED_BY_AUTHOR', respondedAt: new Date() } }),
    ]);
    for (const r of open) await this.mail.send({ key: `idea-closed:${r.id}`, type: 'idea.closed', to: r.requester.email, subject: 'An idea you asked about is no longer available',
      text: `Hello ${r.requester.displayName},\n\nThe author ${status === 'PAUSED' ? 'paused' : 'removed'} an idea you asked about, so your request was closed.\n` });
    await this.audit.record(`user:${u.id}`, status === 'PAUSED' ? 'idea.pause' : 'idea.remove', 'Idea', id);
    return { ok: true, closed: open.length };
  }

  async expireRequests(now = new Date()) {
    const due = await this.prisma.contactRequest.findMany({ where: { status: 'PENDING', expiresAt: { lt: now } }, include: { requester: { select: { id: true, email: true, displayName: true } } } });
    for (const r of due) {
      const done = await this.prisma.contactRequest.updateMany({ where: { id: r.id, status: 'PENDING' }, data: { status: 'EXPIRED' } });
      if (!done.count) continue;
      await this.mail.send({ key: `idea-expired:${r.id}`, type: 'idea.expired', to: r.requester.email, subject: 'A contact request expired',
        text: `Hello ${r.requester.displayName},\n\nThe author didn't answer your contact request within ${REQUEST_DAYS} days, so it expired. Their identity stays private.\n` });
    }
    return due.length;
  }
}
