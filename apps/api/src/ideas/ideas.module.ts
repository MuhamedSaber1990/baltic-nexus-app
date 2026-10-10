import { BadRequestException, Body, Controller, Delete, Get, Module, NotFoundException, OnApplicationBootstrap, Param, Patch, Post, Put, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { Can, can } from '../common/permissions.js';
import { Limit } from '../common/rate-limit.js';
import { AuditService } from '../common/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { QueueService } from '../queue/queue.service.js';
import { NotificationService } from '../network/notifications.js';
import { hashToken, newToken } from '../common/tokens.js';
import { config } from '../config.js';
import { ideaCard, identifyingProblems, IdeasService, type DisclosureInput } from './ideas.service.js';
import { authorSections, DOCUMENT_KINDS, isVideoUrl, SECTION_KINDS } from './sections.js';
import type { IdeaSectionKind } from '../generated/prisma/client.js';

const SECTORS = ['AI_DATA', 'SOFTWARE_SAAS', 'FINTECH', 'HEALTH_LIFE_SCIENCES', 'CLIMATE_ENERGY', 'MANUFACTURING_HARDWARE', 'MOBILITY_LOGISTICS', 'CONSUMER_RETAIL', 'FOOD_AGRICULTURE', 'CYBERSECURITY', 'OTHER'] as const;
const COUNTRIES = ['EE', 'LV', 'LT', 'FI', 'SE', 'NO', 'DK', 'PL', 'DE', 'GB', 'US', 'OTHER'] as const;
const STAGES = ['IDEA', 'PRE_SEED', 'SEED', 'SERIES_A', 'SERIES_B_PLUS', 'OTHER'] as const;

const ideaFields = z.object({
  kind: z.enum(['PITCH', 'PATENT', 'CONCEPT']),
  summary: z.string().trim().min(20).max(280),
  sector: z.enum(SECTORS),
  sectorTags: z.array(z.enum(SECTORS)).max(4).default([]),
  country: z.enum(COUNTRIES),
  stage: z.enum(STAGES).nullable().optional(),
  raising: z.boolean().default(false),
  amountMinEur: z.number().int().min(0).nullable().optional(),
  amountMaxEur: z.number().int().min(0).nullable().optional(),
  useOfFunds: z.string().trim().max(500).nullable().optional(),
  tractionSummary: z.string().trim().max(500).nullable().optional(),
  teamSize: z.number().int().min(1).max(10_000).nullable().optional(),
  patentStatus: z.enum(['NONE', 'FILED', 'GRANTED']).nullable().optional(),
  title: z.string().trim().min(3).max(160),
  fullDescription: z.string().trim().min(20).max(5000),
  companyName: z.string().trim().max(160).nullable().optional(),
  website: z.string().trim().url().max(300).nullable().optional(),
  contactEmail: z.string().trim().toLowerCase().email(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
  linkedinUrl: z.string().trim().url().max(300).nullable().optional(),
  patentNumber: z.string().trim().max(60).nullable().optional(),
  pageId: z.string().uuid().nullable().optional(),
});
const disclosure = z.object({
  title: z.boolean(), fullDescription: z.boolean(), companyName: z.boolean(), website: z.boolean(), contactEmail: z.boolean(), contactPhone: z.boolean(),
  linkedinUrl: z.boolean(), patentNumber: z.boolean(), authorProfile: z.boolean(), document: z.boolean(),
  preferredFollowUp: z.enum(['EMAIL', 'PHONE', 'VIRTUAL_MEETING', 'IN_PERSON_MEETING']),
  sections: z.array(z.enum(SECTION_KINDS)).max(SECTION_KINDS.length).optional(),
});
const kindParam = new ZodPipe(z.enum(SECTION_KINDS));
const sectionBody = z.object({
  body: z.string().trim().max(10_000).nullable().optional(),
  url: z.string().trim().max(500).nullable().optional(),
  locked: z.boolean().optional(),
});
const browseQuery = z.object({ q: z.string().max(100).optional(), sector: z.enum(SECTORS).optional(), kind: z.enum(['PITCH', 'PATENT', 'CONCEPT']).optional(),
  stage: z.enum(STAGES).optional(), country: z.enum(COUNTRIES).optional(), raising: z.enum(['true', 'false']).optional() });

function checkAmounts(b: { raising?: boolean; amountMinEur?: number | null; amountMaxEur?: number | null }) {
  if (b.amountMinEur != null && b.amountMaxEur != null && b.amountMinEur > b.amountMaxEur) throw new BadRequestException('The minimum amount is above the maximum.');
}

/** Startups and Entrepreneurs post and manage their ideas. */
@Controller('ideas')
@UseGuards(RequireUser)
export class IdeasController {
  constructor(private readonly prisma: PrismaService, private readonly ideas: IdeasService, private readonly audit: AuditService, private readonly storage: StorageService,
    private readonly notify: NotificationService) {}

  // --------------------------------------------------------------- browsing (Investors, Businesses)

  @Get()
  @Can('ideas.browse')
  async browse(@CurrentUser() u: AuthUser, @Query(new ZodPipe(browseQuery)) q: z.infer<typeof browseQuery>) {
    const invited = (await this.prisma.ideaInvite.findMany({ where: { userId: u.id }, select: { ideaId: true } })).map((i) => i.ideaId);
    const rows = await this.prisma.idea.findMany({ where: {
      status: 'ACTIVE', authorUserId: { not: u.id },
      AND: [{ OR: [{ visibility: 'PUBLIC' }, { visibility: 'PRIVATE', id: { in: invited } }] }, ...(q.sector ? [{ OR: [{ sector: q.sector }, { sectorTags: { has: q.sector } }] }] : [])],
      ...(q.kind ? { kind: q.kind } : {}), ...(q.stage ? { stage: q.stage } : {}), ...(q.country ? { country: q.country } : {}),
      ...(q.raising ? { raising: q.raising === 'true' } : {}),
      // Search covers the public summary only, so it can't be used to probe for a company name.
      ...(q.q ? { summary: { contains: q.q, mode: 'insensitive' } } : {}),
    }, orderBy: { publishedAt: 'desc' }, take: 100 });
    return rows.map(ideaCard);
  }

  /** Ideas the signed-in person authored. Declared before the :id route. */
  @Get('mine')
  async mine(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.idea.findMany({ where: { authorUserId: u.id, status: { not: 'REMOVED' } }, orderBy: { createdAt: 'desc' },
      include: { _count: { select: { requests: { where: { status: 'PENDING' } } } } } });
    return rows.map(({ _count, ...i }) => ({ ...ideaCard(i), title: i.title, status: i.status, pendingRequests: _count.requests }));
  }

  /** Contact requests on my ideas, with who is asking. */
  @Get('inbox')
  async inbox(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.contactRequest.findMany({ where: { idea: { authorUserId: u.id } }, orderBy: { createdAt: 'desc' }, take: 200,
      include: { idea: { select: { id: true, title: true, summary: true, companyName: true, website: true, contactPhone: true, linkedinUrl: true, patentNumber: true, documents: { where: { replacedAt: null }, select: { id: true } },
        sections: { where: { locked: true }, select: { kind: true } } } },
        disclosure: true, documentAccess: { select: { status: true } }, sectionAccess: { select: { kind: true } },
        requester: { select: { id: true, displayName: true, accountType: true, profile: { select: { headline: true } }, pageMemberships: { where: { status: 'ACTIVE' }, select: { page: { select: { name: true, slug: true } } } } } } } });
    return rows.map((r) => ({ id: r.id, status: r.status, note: r.note, withConnection: r.withConnection, createdAt: r.createdAt, expiresAt: r.expiresAt,
      sections: r.sectionAccess.map((a) => a.kind),
      idea: { id: r.idea.id, title: r.idea.title, summary: r.idea.summary, lockedSections: r.idea.sections.map((x) => x.kind).sort((a, b) => SECTION_KINDS.indexOf(a) - SECTION_KINDS.indexOf(b)), has: { companyName: !!r.idea.companyName, website: !!r.idea.website, contactPhone: !!r.idea.contactPhone, linkedinUrl: !!r.idea.linkedinUrl, patentNumber: !!r.idea.patentNumber, document: !!r.idea.documents.length } },
      requester: r.requester, disclosure: r.disclosure, documentShared: r.documentAccess.some((g) => g.status === 'ACTIVE'), documentRevoked: r.documentAccess.some((g) => g.status === 'REVOKED') }));
  }

  /** Requests the signed-in person sent. */
  @Get('requests/sent')
  async sent(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.contactRequest.findMany({ where: { requesterId: u.id }, orderBy: { createdAt: 'desc' }, include: { idea: true, disclosure: { select: { companyName: true, title: true } } } });
    return rows.map((r) => ({ id: r.id, status: r.status, createdAt: r.createdAt, card: ideaCard(r.idea), companyName: r.status === 'ACCEPTED' && r.disclosure?.companyName ? r.idea.companyName : null, title: r.status === 'ACCEPTED' && r.disclosure?.title ? r.idea.title : null }));
  }

  @Get('requests/:id')
  requesterView(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.ideas.requesterView(u, id); }

  @Get('requests/:id/document')
  document(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.ideas.documentUrl(u, id); }

  @Post('requests/:id/accept')
  accept(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(disclosure)) d: DisclosureInput) { return this.ideas.decide(u, id, true, d); }

  @Post('requests/:id/decline')
  decline(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.ideas.decide(u, id, false); }

  @Patch('requests/:id/disclosure')
  updateDisclosure(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(disclosure)) d: DisclosureInput) { return this.ideas.updateDisclosure(u, id, d); }

  /** An unlisted idea opened from its private link. */
  @Get('u/:token')
  @Limit.tokenLink()
  async unlisted(@CurrentUser() u: AuthUser, @Param('token') token: string) {
    const i = await this.prisma.idea.findUnique({ where: { unlistedTokenHash: hashToken(token) } });
    if (!i || i.status !== 'ACTIVE' || i.visibility !== 'UNLISTED') throw new NotFoundException('This link is not valid.');
    const mine = await this.prisma.contactRequest.findFirst({ where: { ideaId: i.id, requesterId: u.id }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true } });
    return { ...ideaCard(i), myRequest: mine, canRequest: can(u, 'ideas.requestContact') && i.authorUserId !== u.id, sections: await this.ideas.sectionsFor(u, i.id) };
  }

  @Get(':id')
  async view(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const i = await this.prisma.idea.findUnique({ where: { id } });
    if (!i || !(await this.ideas.canSee(u, i))) throw new NotFoundException('This idea is not available.');
    const mine = await this.prisma.contactRequest.findFirst({ where: { ideaId: id, requesterId: u.id }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true } });
    const sections = i.authorUserId === u.id ? authorSections(await this.prisma.ideaSection.findMany({ where: { ideaId: id } })) : await this.ideas.sectionsFor(u, id);
    return { ...ideaCard(i), isAuthor: i.authorUserId === u.id, myRequest: mine, canRequest: can(u, 'ideas.requestContact') && i.authorUserId !== u.id, sections };
  }

  @Post(':id/request')
  @Can('ideas.requestContact')
  @Limit.introRequest()
  request(@CurrentUser() u: AuthUser, @Param('id') id: string,
    @Body(new ZodPipe(z.object({ note: z.string().trim().max(600).optional(), token: z.string().max(100).optional(), withConnection: z.boolean().optional() }))) b: { note?: string; token?: string; withConnection?: boolean }) {
    return (async () => {
      const viaToken = !!b.token && !!(await this.prisma.idea.findFirst({ where: { id, unlistedTokenHash: hashToken(b.token) }, select: { id: true } }));
      return this.ideas.requestContact(u, id, b.note, viaToken, b.withConnection ?? false);
    })();
  }

  // --------------------------------------------------------------- authoring (Startups, Entrepreneurs)

  @Post()
  @Can('ideas.create')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(ideaFields)) b: z.infer<typeof ideaFields>) {
    checkAmounts(b);
    if (b.pageId && !(await this.prisma.organizationMember.findFirst({ where: { pageId: b.pageId, userId: u.id, status: 'ACTIVE' } }))) throw new BadRequestException('You can only link a page you belong to.');
    const i = await this.prisma.idea.create({ data: { ...b, authorUserId: u.id } });
    await this.audit.record(`user:${u.id}`, 'idea.create', 'Idea', i.id, { kind: b.kind });
    return this.manageView(u, i.id);
  }

  @Get(':id/manage')
  manage(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.manageView(u, id); }

  private async manageView(u: AuthUser, id: string) {
    const i = await this.ideas.own(u, id);
    const [doc, invites, pending, sections] = await Promise.all([
      this.prisma.ideaDocument.findFirst({ where: { ideaId: id, replacedAt: null }, select: { filename: true, version: true, uploadedAt: true, sizeBytes: true } }),
      this.prisma.ideaInvite.findMany({ where: { ideaId: id }, select: { userId: true } }),
      this.prisma.contactRequest.count({ where: { ideaId: id, status: 'PENDING' } }),
      this.prisma.ideaSection.findMany({ where: { ideaId: id } }),
    ]);
    const invited = await this.prisma.user.findMany({ where: { id: { in: invites.map((x) => x.userId) } }, select: { id: true, displayName: true, accountType: true } });
    const { unlistedTokenHash, ...rest } = i;
    return { ...rest, hasUnlistedLink: !!unlistedTokenHash, document: doc, invited, pendingRequests: pending, preview: ideaCard(i), identifyingWarnings: identifyingProblems(i), sections: authorSections(sections) };
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(ideaFields.partial())) b: Partial<z.infer<typeof ideaFields>>) {
    const i = await this.ideas.own(u, id);
    checkAmounts({ ...i, ...b });
    const next = { ...i, ...b };
    // A published idea must stay anonymous after edits too.
    if (i.status === 'ACTIVE' && identifyingProblems(next).length) throw new BadRequestException(identifyingProblems(next).join(' '));
    const { pageId: _ignored, ...data } = b;
    await this.prisma.idea.update({ where: { id }, data });
    return this.manageView(u, id);
  }

  /** Publishes (or re-publishes) with a visibility. Refused while the public text could identify the author. */
  @Post(':id/publish')
  async publish(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ visibility: z.enum(['PUBLIC', 'PRIVATE', 'UNLISTED']), confirmed: z.literal(true) }))) b: { visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED' }) {
    const i = await this.ideas.own(u, id);
    const problems = identifyingProblems(i);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    let link: string | undefined;
    const data: { status: 'ACTIVE'; visibility: typeof b.visibility; publishedAt: Date; unlistedTokenHash?: string } = { status: 'ACTIVE', visibility: b.visibility, publishedAt: new Date() };
    if (b.visibility === 'UNLISTED' && !i.unlistedTokenHash) { const t = newToken(); data.unlistedTokenHash = hashToken(t); link = `${config().WEB_ORIGIN}/ideas/u/${t}`; }
    await this.prisma.idea.update({ where: { id }, data });
    await this.audit.record(`user:${u.id}`, 'idea.publish', 'Idea', id, { visibility: b.visibility });
    return { ok: true, unlistedLink: link };
  }

  /** Makes a new unlisted link; the old one stops working. */
  @Post(':id/unlisted-link')
  async newLink(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.ideas.own(u, id);
    const t = newToken();
    await this.prisma.idea.update({ where: { id }, data: { unlistedTokenHash: hashToken(t) } });
    return { unlistedLink: `${config().WEB_ORIGIN}/ideas/u/${t}` };
  }

  @Post(':id/pause')
  pause(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.ideas.close(u, id, 'PAUSED'); }

  @Post(':id/remove')
  remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.ideas.close(u, id, 'REMOVED'); }

  /** Invites Investors and Businesses by email to see a private idea. Unknown addresses are reported as not found. */
  @Post(':id/invites')
  async invite(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ emails: z.array(z.string().trim().toLowerCase().email()).min(1).max(50) }))) b: { emails: string[] }) {
    await this.ideas.own(u, id);
    const users = await this.prisma.user.findMany({ where: { email: { in: b.emails }, status: 'ACTIVE', accountType: { in: ['INVESTOR', 'BUSINESS'] }, id: { not: u.id } }, select: { id: true } });
    await this.prisma.ideaInvite.createMany({ data: users.map((x) => ({ ideaId: id, userId: x.id })), skipDuplicates: true });
    for (const x of users) await this.notify.notify(x.id, 'idea.invited', 'You were invited to see a private idea', { link: `/ideas/${id}` });
    return { invited: users.length, notFound: b.emails.length - users.length };
  }

  @Delete(':id/invites/:userId')
  async uninvite(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('userId') userId: string) {
    await this.ideas.own(u, id);
    await this.prisma.ideaInvite.deleteMany({ where: { ideaId: id, userId } });
    return { ok: true };
  }

  // --------------------------------------------------------------- sections

  /** Creates or changes one section. Unlocked sections are shown with the card, so they must not identify the author either. */
  @Put(':id/sections/:kind')
  async putSection(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('kind', kindParam) kind: IdeaSectionKind, @Body(new ZodPipe(sectionBody)) b: z.infer<typeof sectionBody>) {
    const i = await this.ideas.own(u, id);
    const current = await this.prisma.ideaSection.findUnique({ where: { ideaId_kind: { ideaId: id, kind } } });
    const url = b.url === undefined ? current?.url ?? null : b.url || null;
    if (kind === 'PITCH_VIDEO') { if (url && !isVideoUrl(url)) throw new BadRequestException('Use a YouTube, Vimeo or Loom link starting with https://.'); }
    else if (url) throw new BadRequestException('Only the pitch video takes a link.');
    const body = b.body === undefined ? current?.body ?? null : b.body || null;
    const locked = b.locked ?? current?.locked ?? true;
    if (!locked && body) {
      const problems = identifyingProblems({ ...i, summary: body, tractionSummary: null, useOfFunds: null });
      if (problems.length) throw new BadRequestException(`An unlocked section is shown with the anonymous card. ${problems.join(' ')}`);
    }
    await this.prisma.ideaSection.upsert({ where: { ideaId_kind: { ideaId: id, kind } }, update: { body, url, locked }, create: { ideaId: id, kind, body, url, locked } });
    await this.audit.record(`user:${u.id}`, 'idea.section_save', 'Idea', id, { kind, locked });
    return this.manageView(u, id);
  }

  @Delete(':id/sections/:kind')
  async deleteSection(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('kind', kindParam) kind: IdeaSectionKind) {
    await this.ideas.own(u, id);
    await this.prisma.ideaSection.deleteMany({ where: { ideaId: id, kind } });
    await this.audit.record(`user:${u.id}`, 'idea.section_delete', 'Idea', id, { kind });
    return this.manageView(u, id);
  }

  /** Attaches a PDF to a section (business design doc, financials, market research, portfolio). */
  @Post(':id/sections/:kind/document')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async sectionUpload(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('kind', kindParam) kind: IdeaSectionKind, @UploadedFile() file?: Express.Multer.File) {
    await this.ideas.own(u, id);
    if (!DOCUMENT_KINDS.includes(kind)) throw new BadRequestException('This section does not take a document.');
    if (!file) throw new BadRequestException('Choose a PDF file.');
    if (!file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Documents must be PDF files.');
    const documentKey = await this.storage.put(`ideas/${id}/sections`, file.buffer, 'application/pdf');
    const documentName = file.originalname.replace(/[\r\n"]/g, '').slice(0, 200) || 'document.pdf';
    await this.prisma.ideaSection.upsert({ where: { ideaId_kind: { ideaId: id, kind } }, update: { documentKey, documentName }, create: { ideaId: id, kind, documentKey, documentName } });
    await this.audit.record(`user:${u.id}`, 'idea.section_document_upload', 'Idea', id, { kind });
    return this.manageView(u, id);
  }

  @Delete(':id/sections/:kind/document')
  async sectionDocumentDelete(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('kind', kindParam) kind: IdeaSectionKind) {
    await this.ideas.own(u, id);
    await this.prisma.ideaSection.updateMany({ where: { ideaId: id, kind }, data: { documentKey: null, documentName: null } });
    return this.manageView(u, id);
  }

  /** A two-minute download link; access is checked again every time. */
  @Get(':id/sections/:kind/document')
  async sectionDocument(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('kind', kindParam) kind: IdeaSectionKind, @Query('token') token?: string) {
    const viaToken = !!token && !!(await this.prisma.idea.findFirst({ where: { id, unlistedTokenHash: hashToken(token) }, select: { id: true } }));
    return this.ideas.sectionDocumentUrl(u, id, kind, viaToken);
  }

  /** Uploads or replaces the PDF document. Active grants follow the new version; revoked ones stay revoked. */
  @Post(':id/document')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    await this.ideas.own(u, id);
    if (!file) throw new BadRequestException('Choose a PDF file.');
    if (!file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Documents must be PDF files.');
    const key = await this.storage.put(`ideas/${id}`, file.buffer, 'application/pdf');
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.ideaDocument.findFirst({ where: { ideaId: id, replacedAt: null } });
      if (current) await tx.ideaDocument.update({ where: { id: current.id }, data: { replacedAt: new Date() } });
      const doc = await tx.ideaDocument.create({ data: { ideaId: id, storageKey: key, filename: file.originalname.replace(/[\r\n"]/g, '').slice(0, 200), mimeType: 'application/pdf', sizeBytes: file.size, version: (current?.version ?? 0) + 1 } });
      if (current) await tx.documentAccess.updateMany({ where: { documentId: current.id, status: 'ACTIVE' }, data: { documentId: doc.id } });
      await this.audit.record(`user:${u.id}`, current ? 'idea.document_replace' : 'idea.document_upload', 'IdeaDocument', doc.id, { version: doc.version }, tx);
    });
    return this.manageView(u, id);
  }
}

@Module({ controllers: [IdeasController], providers: [IdeasService] })
export class IdeasModule implements OnApplicationBootstrap {
  constructor(private readonly queue: QueueService) {}
  async onApplicationBootstrap() { await this.queue.every('ideas-expire', 'ideas.expire', 3600_000); }
}
