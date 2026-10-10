import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, RequireUser, type AuthUser } from '../common/auth.js';
import { Can, can } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';
import { tr } from '../common/i18n.js';
import { MailService } from '../mail/mail.service.js';
import { StorageService } from '../storage/storage.service.js';
import { NotificationService } from '../network/notifications.js';
import { TrustService } from '../trust/trust.service.js';
import { FACT_FIELDS, resolveFacts, resolveFinancials } from '../trust/scoring.js';
import { config } from '../config.js';

export const SIZE_BUCKETS = ['1-10', '11-50', '51-200', '201-1000', '1000+'] as const;
export const REVENUE_BUCKETS = ['<1M', '1-10M', '10-50M', '50M+', 'undisclosed'] as const;
export const CATEGORIES = ['BUSINESS', 'STARTUP', 'INVESTOR_FIRM', 'GOVERNMENT_AGENCY', 'STARTUP_HUB'] as const;
/** Only platform admins create these. */
export const ADMIN_CATEGORIES: readonly string[] = ['GOVERNMENT_AGENCY', 'STARTUP_HUB'];
const ACCOUNT_TYPES = ['GENERAL', 'INVESTOR', 'BUSINESS', 'STARTUP', 'ENTREPRENEUR'] as const;
const TIERS = ['DIAMOND', 'GOLD', 'SILVER', 'BRONZE', 'UNRATED'] as const;

const text = (max: number) => z.string().trim().max(max).nullable().optional();
const orgFields = z.object({
  kind: z.enum(CATEGORIES),
  name: z.string().trim().min(2).max(120),
  website: z.string().trim().url().max(300).nullable().optional(),
  description: text(2000),
  industry: text(80),
  sizeBucket: z.enum(SIZE_BUCKETS).nullable().optional(),
  revenueBucket: z.enum(REVENUE_BUCKETS).nullable().optional(),
  city: text(80),
  country: text(80),
});

/** Registry facts a person may enter. Each becomes an OrgFact observation; the newest value per field wins. */
export const factInput = z.object({
  legalName: z.string().trim().min(2).max(200),
  companyCode: z.string().trim().regex(/^\d{7,9}$/, 'A Lithuanian company code has 7 to 9 digits.'),
  vatCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}\d{5,12}$/, 'VAT code like LT100001234567.'),
  address: z.string().trim().min(3).max(300),
  foundedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date as YYYY-MM-DD.'),
  legalForm: z.string().trim().min(2).max(120),
  employees: z.coerce.number().int().min(0).max(1_000_000),
  naceCode: z.string().trim().min(1).max(120),
}).partial();
export const financialInput = z.object({
  year: z.coerce.number().int().min(1990).max(2100),
  revenueEur: z.coerce.number().int().nullable().optional(),
  profitEur: z.coerce.number().int().nullable().optional(),
  employees: z.coerce.number().int().min(0).nullable().optional(),
  proofDocumentId: z.string().uuid().optional(),
});

const createBody = orgFields.extend({ facts: factInput.optional() });
const updateBody = orgFields.partial().extend({
  marketResearch: text(8000), competitors: text(8000), traction: text(8000),
  eventsVisibleTo: z.array(z.enum(ACCOUNT_TYPES)).max(5).optional(),
  facts: factInput.optional(),
  proofDocumentId: z.string().uuid().optional(),
});
const join = z.object({ title: z.string().trim().max(100).optional(), message: z.string().trim().max(500).optional() });
const memberAction = z.enum(['approve', 'decline', 'remove', 'make-admin', 'make-member']);
const docBody = z.object({ title: z.string().trim().min(1).max(200), isPublic: z.preprocess((v) => v === true || v === 'true' || v === '1', z.boolean()).default(false) });
const hubBody = z.object({ hubId: z.string().uuid() });

const MAX_DOC = 25 * 1024 * 1024;
const DOC_TYPES: { mime: string; ext: string[]; magic: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: ['pdf'], magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', ext: ['png'], magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: ['jpg', 'jpeg'], magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', ext: ['webp'], magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];

const slugify = (name: string) => name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'organization';

/** Turns entered facts into observation rows. */
export function factEntries(facts: Record<string, unknown> | undefined) {
  return Object.entries(facts ?? {}).filter(([, v]) => v !== undefined && v !== null).map(([field, v]) => ({ field, value: String(v) }));
}

/**
 * Organizations (formerly Business Pages): companies, startups, investment firms, government agencies and startup hubs.
 * Each has an open CV: registry facts with their sources, revenue history, market research, documents, people and events.
 * The old /pages routes answer the same way so older clients keep working.
 */
@Controller(['organizations', 'pages'])
@UseGuards(RequireUser)
export class OrganizationsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService,
    private readonly storage: StorageService, private readonly notes: NotificationService, private readonly trust: TrustService) {}

  /** Search by name, category, industry, city, trust tier and verification. */
  @Get()
  @Can('pages.search')
  async search(@Query('q') q = '', @Query('kind') kind?: string, @Query('category') category?: string, @Query('industry') industry?: string,
    @Query('city') city?: string, @Query('tier') tier?: string, @Query('verified') verified?: string) {
    const term = q.trim().slice(0, 80);
    const cat = category ?? kind ?? '';
    const orgs = await this.prisma.organization.findMany({
      where: { status: 'ACTIVE', ...((CATEGORIES as readonly string[]).includes(cat) ? { kind: cat as 'BUSINESS' } : {}),
        ...(industry ? { industry: { equals: industry, mode: 'insensitive' } } : {}),
        ...(city ? { city: { equals: city.trim(), mode: 'insensitive' } } : {}),
        ...((TIERS as readonly string[]).includes(tier ?? '') ? { trustTier: tier as 'GOLD' } : {}),
        ...(verified === '1' || verified === 'true' ? { verifiedAt: { not: null } } : {}),
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { legalName: { contains: term, mode: 'insensitive' } }, { companyCode: term },
          { description: { contains: term, mode: 'insensitive' } }, { industry: { contains: term, mode: 'insensitive' } }] } : {}) },
      orderBy: [{ name: 'asc' }], take: 100,
      include: { _count: { select: { members: { where: { status: 'ACTIVE' } } } }, members: { where: { status: 'ACTIVE', role: 'ADMIN' }, select: { id: true }, take: 1 } },
    });
    return orgs.map(({ _count, members, marketResearch: _m, competitors: _c, traction: _t, ...p }) => ({ ...p, memberCount: _count.members, unclaimed: members.length === 0 }));
  }

  /** Organizations the signed-in person belongs to or has asked to join. */
  @Get('mine')
  mine(@CurrentUser() u: AuthUser) {
    return this.prisma.organizationMember.findMany({ where: { userId: u.id, status: { in: ['REQUESTED', 'ACTIVE'] } }, orderBy: { requestedAt: 'asc' },
      include: { page: { select: { id: true, slug: true, name: true, kind: true, status: true, trustTier: true, trustScore: true, verifiedAt: true } } } });
  }

  /** The open CV. Private documents and the events list depend on who is looking. */
  @Get(':slug')
  async view(@CurrentUser() u: AuthUser, @Param('slug') slug: string) {
    const org = await this.prisma.organization.findUnique({ where: { slug }, include: {
      members: { where: { status: { in: ['ACTIVE', 'REQUESTED'] } }, orderBy: { requestedAt: 'asc' },
        include: { user: { select: { id: true, displayName: true, accountType: true, verifiedInvestorAt: true, profile: { select: { headline: true } } } } } },
      facts: true, financials: true,
      documents: { orderBy: { createdAt: 'desc' }, select: { id: true, title: true, filename: true, mimeType: true, sizeBytes: true, isPublic: true, createdAt: true } },
      hubs: { include: { hub: { select: { id: true, slug: true, name: true } } } },
      hubStartups: { include: { startup: { select: { id: true, slug: true, name: true, trustTier: true } } } },
    } });
    const manager = org ? await this.canManage(u, org.id) : false;
    if (!org || (org.status !== 'ACTIVE' && !manager)) throw new NotFoundException('This organization does not exist or is suspended.');
    const mine = org.members.find((m) => m.userId === u.id);
    const insider = manager || mine?.status === 'ACTIVE';
    const { facts, financials, documents, hubs, hubStartups, members, ...rest } = org;
    const current = resolveFacts(facts);
    const proof = (url: string | null) => (url?.startsWith('doc:') ? url.slice(4) : null);
    const link = (url: string | null) => (url?.startsWith('http') ? url : null);
    const eventsVisible = insider || org.eventsVisibleTo.includes(u.accountType);
    return {
      ...rest,
      facts: Object.fromEntries([...FACT_FIELDS, 'status', 'flags'].filter((f) => current[f]).map((f) => {
        const r = current[f];
        return [f, { value: r.value, source: r.source, sourceUrl: link(r.sourceUrl), proofDocumentId: proof(r.sourceUrl), observedAt: r.observedAt }];
      })),
      financials: resolveFinancials(financials).map((r) => ({ year: r.year, revenueEur: r.revenueEur, profitEur: r.profitEur, employees: r.employees, source: r.source,
        sourceUrl: link(r.sourceUrl), proofDocumentId: proof(r.sourceUrl), observedAt: r.observedAt })),
      documents: documents.filter((d) => d.isPublic || insider),
      members: members.filter((m) => m.status === 'ACTIVE' || manager).map((m) => ({ id: m.id, userId: m.userId, name: m.user.displayName, headline: m.user.profile?.headline ?? null,
        accountType: m.user.accountType, verifiedInvestor: !!m.user.verifiedInvestorAt, role: m.role, status: m.status, title: m.title, ...(manager ? { message: m.message, requestedAt: m.requestedAt } : {}) })),
      hubs: hubs.filter((h) => h.confirmedAt || manager).map((h) => ({ ...h.hub, confirmedAt: h.confirmedAt })),
      hubStartups: hubStartups.filter((h) => h.confirmedAt || manager).map((h) => ({ ...h.startup, confirmedAt: h.confirmedAt })),
      events: eventsVisible ? { visible: true, items: await this.events(org.id) } : { visible: false, items: [] },
      myMembership: mine ? { id: mine.id, role: mine.role, status: mine.status } : null,
      canManage: manager,
      // Pages created from imported events have no admin until someone from the organization claims them.
      unclaimed: !members.some((m) => m.status === 'ACTIVE' && m.role === 'ADMIN'),
    };
  }

  /** Published public events this organization runs or its people attend, from 90 days ago on. */
  private async events(orgId: string) {
    const since = new Date(Date.now() - 90 * 24 * 3600_000);
    const attending: Prisma.EventAttendanceWhereInput = { listed: true, status: { in: ['GOING', 'REGISTERED', 'CHECKED_IN'] }, user: { pageMemberships: { some: { pageId: orgId, status: 'ACTIVE' } } } };
    const events = await this.prisma.event.findMany({
      where: { status: 'PUBLISHED', visibility: 'PUBLIC', startsAt: { gte: since }, OR: [{ organizerPageId: orgId }, { attendance: { some: attending } }] },
      orderBy: { startsAt: 'asc' }, take: 30,
      select: { id: true, title: true, startsAt: true, city: true, organizerPageId: true, attendance: { where: attending, select: { user: { select: { id: true, displayName: true } } } } },
    });
    return events.map(({ attendance, organizerPageId, ...e }) => ({ ...e, organizer: organizerPageId === orgId, people: attendance.map((a) => a.user) }));
  }

  /** Creates an organization; the creator becomes its first admin. Government agencies and startup hubs are created by platform admins. */
  @Post()
  @Can('pages.create')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createBody)) b: z.infer<typeof createBody>) {
    if (ADMIN_CATEGORIES.includes(b.kind) && !can(u, 'admin')) throw new ForbiddenException('Only Baltic Nexus admins create government agencies and startup hubs.');
    const { facts, ...fields } = b;
    const base = slugify(b.name);
    let slug = base;
    for (let i = 2; await this.prisma.organization.findUnique({ where: { slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
    const org = await this.prisma.$transaction(async (tx) => {
      const p = await tx.organization.create({ data: { ...fields, slug, createdById: u.id } });
      await tx.organizationMember.create({ data: { pageId: p.id, userId: u.id, role: 'ADMIN', status: 'ACTIVE', decidedAt: new Date(), decidedById: u.id } });
      await this.audit.record(`user:${u.id}`, 'page.create', 'BusinessPage', p.id, { kind: b.kind }, tx);
      return p;
    });
    await this.trust.record(org.id, { source: 'ORG', sourceUrl: null, facts: factEntries(facts), financials: [] });
    return this.prisma.organization.findUniqueOrThrow({ where: { id: org.id } });
  }

  /** Org admins edit the profile, market research and event visibility. Facts entered here are recorded as the organization's own observations. */
  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(updateBody)) b: z.infer<typeof updateBody>) {
    const org = await this.requireManager(u, id);
    const { facts, proofDocumentId, ...fields } = b;
    if (fields.kind && fields.kind !== org.kind && (ADMIN_CATEGORIES.includes(fields.kind) || ADMIN_CATEGORIES.includes(org.kind)) && !can(u, 'admin'))
      throw new ForbiddenException('Only Baltic Nexus admins create government agencies and startup hubs.');
    if (proofDocumentId) await this.requireDocument(id, proofDocumentId);
    if (Object.keys(fields).length) await this.prisma.organization.update({ where: { id }, data: fields });
    const entries = factEntries(facts);
    if (entries.length) {
      const source = !(await this.isOrgAdmin(u, id)) && can(u, 'admin') ? 'ADMIN' : 'ORG';
      await this.trust.record(id, { source, sourceUrl: proofDocumentId ? `doc:${proofDocumentId}` : null, facts: entries, financials: [] });
    }
    await this.audit.record(`user:${u.id}`, 'page.edit', 'BusinessPage', id, { fields: [...Object.keys(fields), ...entries.map((e) => `fact.${e.field}`)] });
    return this.prisma.organization.findUniqueOrThrow({ where: { id } });
  }

  /** Org admins add a year of revenue, profit and employees, optionally with a proof document. */
  @Post(':id/financials')
  async addFinancial(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(financialInput)) b: z.infer<typeof financialInput>) {
    await this.requireManager(u, id);
    if (b.proofDocumentId) await this.requireDocument(id, b.proofDocumentId);
    const a = await this.trust.record(id, { source: 'ORG', sourceUrl: b.proofDocumentId ? `doc:${b.proofDocumentId}` : null, facts: [],
      financials: [{ year: b.year, revenueEur: b.revenueEur ?? null, profitEur: b.profitEur ?? null, employees: b.employees ?? null }] });
    await this.audit.record(`user:${u.id}`, 'org.financial', 'BusinessPage', id, { year: b.year });
    return { score: a.score, tier: a.tier };
  }

  // ------------------------------------------------------------------ documents

  /** Upload a PDF or image (25 MB). Public documents show on the open CV; private ones only to members and admins. */
  @Post(':id/documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DOC } }))
  async upload(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() raw: unknown, @UploadedFile() file?: Express.Multer.File) {
    await this.requireManager(u, id);
    const b = docBody.safeParse(raw ?? {});
    if (!b.success) throw new BadRequestException('Give the document a title.');
    if (!file) throw new BadRequestException('Choose a file.');
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    const t = DOC_TYPES.find((f) => f.ext.includes(ext) && f.magic(file.buffer));
    if (!t) throw new BadRequestException('Upload a PDF, PNG, JPEG or WebP file up to 25 MB.');
    const key = await this.storage.put(`orgs/${id}`, file.buffer, t.mime);
    const doc = await this.prisma.orgDocument.create({ data: { orgId: id, title: b.data.title, storageKey: key, filename: file.originalname.replace(/[\r\n"/\\]/g, '').slice(0, 200), mimeType: t.mime,
      sizeBytes: file.size, isPublic: b.data.isPublic, uploadedById: u.id }, select: { id: true, title: true, filename: true, mimeType: true, sizeBytes: true, isPublic: true, createdAt: true } });
    await this.audit.record(`user:${u.id}`, 'org.document_upload', 'OrgDocument', doc.id, { orgId: id });
    return doc;
  }

  /** A two-minute download link. Private documents only for members and admins. */
  @Get(':id/documents/:docId/download')
  async download(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string) {
    const doc = await this.prisma.orgDocument.findFirst({ where: { id: docId, orgId: id }, include: { org: { select: { status: true } } } });
    if (!doc) throw new NotFoundException();
    const insider = (await this.canManage(u, id)) || !!(await this.prisma.organizationMember.findFirst({ where: { pageId: id, userId: u.id, status: 'ACTIVE' }, select: { id: true } }));
    if (!insider && (!doc.isPublic || doc.org.status !== 'ACTIVE')) throw new ForbiddenException('This document is shared only with the organization’s members.');
    return { url: await this.storage.downloadUrl(doc.storageKey, doc.filename, doc.mimeType) };
  }

  @Patch(':id/documents/:docId')
  async editDocument(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string, @Body(new ZodPipe(docBody.partial())) b: Partial<z.infer<typeof docBody>>) {
    await this.requireManager(u, id);
    await this.requireDocument(id, docId);
    return this.prisma.orgDocument.update({ where: { id: docId }, data: b, select: { id: true, title: true, isPublic: true } });
  }

  @Delete(':id/documents/:docId')
  async deleteDocument(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string) {
    await this.requireManager(u, id);
    await this.requireDocument(id, docId);
    await this.prisma.orgDocument.delete({ where: { id: docId } });
    await this.audit.record(`user:${u.id}`, 'org.document_delete', 'OrgDocument', docId, { orgId: id });
    return { ok: true };
  }

  // ------------------------------------------------------------------ startup hubs

  /** A startup's admin asks a startup hub to confirm the startup as its member. */
  @Post(':id/hubs')
  async requestHub(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(hubBody)) b: z.infer<typeof hubBody>) {
    const startup = await this.requireManager(u, id);
    if (startup.kind !== 'STARTUP') throw new BadRequestException('Only startups can be confirmed by a startup hub.');
    const hub = await this.prisma.organization.findFirst({ where: { id: b.hubId, kind: 'STARTUP_HUB', status: 'ACTIVE' },
      include: { members: { where: { status: 'ACTIVE', role: 'ADMIN' }, select: { userId: true } } } });
    if (!hub) throw new NotFoundException('Startup hub not found.');
    try {
      await this.prisma.hubMembership.create({ data: { hubOrgId: hub.id, startupOrgId: id, requestedById: u.id } });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('This hub already has your request.');
      throw e;
    }
    for (const a of hub.members) await this.notes.notify(a.userId, 'org.hub_request', `${startup.name} asked ${hub.name} to confirm it as a member startup`, { link: `/organizations/${hub.slug}/manage` });
    await this.audit.record(`user:${u.id}`, 'org.hub_request', 'BusinessPage', id, { hubId: hub.id });
    return { ok: true };
  }

  /** A hub's admin confirms a startup. The startup becomes verified, which adds to its trust score. */
  @Post(':id/hub-startups/:startupId/confirm')
  async confirmHub(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('startupId') startupId: string) {
    const hub = await this.requireManager(u, id);
    const key = { hubOrgId_startupOrgId: { hubOrgId: id, startupOrgId: startupId } };
    const m = await this.prisma.hubMembership.findUnique({ where: key });
    if (!m || hub.kind !== 'STARTUP_HUB') throw new NotFoundException('No request from this startup.');
    await this.prisma.hubMembership.update({ where: key, data: { confirmedAt: new Date(), confirmedById: u.id } });
    const startup = await this.prisma.organization.findUniqueOrThrow({ where: { id: startupId }, select: { verifiedAt: true, slug: true, name: true } });
    if (!startup.verifiedAt) await this.trust.setVerified(startupId, `hub:${id}`);
    if (m.requestedById) await this.notes.notify(m.requestedById, 'org.hub_confirmed', `${hub.name} confirmed ${startup.name} as a member startup`, { link: `/organizations/${startup.slug}` });
    await this.audit.record(`user:${u.id}`, 'org.hub_confirm', 'BusinessPage', startupId, { hubId: id });
    return { ok: true };
  }

  /** Either side ends the hub membership. Verification that came only from this hub is removed. */
  @Delete(':id/hubs/:otherId')
  async removeHub(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('otherId') otherId: string) {
    await this.requireManager(u, id);
    const m = await this.prisma.hubMembership.findFirst({ where: { OR: [{ hubOrgId: id, startupOrgId: otherId }, { hubOrgId: otherId, startupOrgId: id }] } });
    if (!m) throw new NotFoundException();
    await this.prisma.hubMembership.delete({ where: { hubOrgId_startupOrgId: { hubOrgId: m.hubOrgId, startupOrgId: m.startupOrgId } } });
    const startup = await this.prisma.organization.findUniqueOrThrow({ where: { id: m.startupOrgId }, select: { verifiedBy: true } });
    if (startup.verifiedBy === `hub:${m.hubOrgId}`) {
      const other = await this.prisma.hubMembership.findFirst({ where: { startupOrgId: m.startupOrgId, confirmedAt: { not: null } } });
      await this.trust.setVerified(m.startupOrgId, other ? `hub:${other.hubOrgId}` : null);
    }
    await this.audit.record(`user:${u.id}`, 'org.hub_remove', 'BusinessPage', m.startupOrgId, { hubId: m.hubOrgId });
    return { ok: true };
  }

  // ------------------------------------------------------------------ members

  /** Asks to link one's profile to an organization. Its admins approve. */
  @Post(':id/join')
  async join(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(join)) b: z.infer<typeof join>) {
    if (!u.onboarded) throw new ForbiddenException('Finish setting up your account first.');
    const org = await this.prisma.organization.findFirst({ where: { id, status: 'ACTIVE' }, include: { members: { where: { status: 'ACTIVE', role: 'ADMIN' }, include: { user: { select: { email: true, locale: true } } } } } });
    if (!org) throw new NotFoundException('This organization does not exist or is suspended.');
    try {
      const m = await this.prisma.organizationMember.create({ data: { pageId: id, userId: u.id, title: b.title, message: b.message } });
      for (const a of org.members) {
        const l = a.user.locale;
        await this.mail.send({ key: `page-request:${m.id}:${a.user.email}`, type: 'page.join_request', to: a.user.email,
          subject: tr(l, { en: `${u.displayName} asked to join ${org.name} on Baltic Nexus`, lt: `${u.displayName} nori prisijungti prie ${org.name} Baltic Nexus platformoje` }),
          text: tr(l, { en: `${u.displayName}${b.title ? ` (${b.title})` : ''} asked to link their profile to ${org.name}.`, lt: `${u.displayName}${b.title ? ` (${b.title})` : ''} nori susieti savo profilį su ${org.name}.` })
            + (b.message ? `\n\n${tr(l, { en: 'Message', lt: 'Žinutė' })}: ${b.message}` : '')
            + `\n\n${tr(l, { en: 'Approve or decline', lt: 'Patvirtinkite arba atmeskite' })}: ${config().WEB_ORIGIN}/organizations/${org.slug}/manage\n` });
      }
      return { id: m.id, status: m.status };
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You already belong to this organization or have asked to join it.');
      throw e;
    }
  }

  /** Asks to become the first admin of a page nobody manages yet. Platform admins check and approve it. */
  @Post(':id/claim')
  async claim(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(join)) b: z.infer<typeof join>) {
    if (!u.onboarded) throw new ForbiddenException('Finish setting up your account first.');
    const org = await this.prisma.organization.findFirst({ where: { id, status: 'ACTIVE' }, include: { members: { where: { status: 'ACTIVE', role: 'ADMIN' }, select: { id: true } } } });
    if (!org) throw new NotFoundException('This organization does not exist or is suspended.');
    if (org.members.length) throw new ConflictException('This page already has an admin. Ask to join it instead.');
    try {
      const m = await this.prisma.organizationMember.create({ data: { pageId: id, userId: u.id, role: 'ADMIN', title: b.title, message: b.message } });
      await this.audit.record(`user:${u.id}`, 'org.claim_request', 'Organization', id);
      await this.mail.alertAdmins(`org-claim-${m.id}`, 'Someone claimed an organization page',
        `${u.displayName} (${u.email}) asked to manage ${org.name}${b.title ? ` as ${b.title}` : ''}.${b.message ? `\n\nMessage: ${b.message}` : ''}\n\nCheck and approve: ${config().WEB_ORIGIN}/admin/organizations`);
      return { id: m.id, status: m.status };
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You already belong to this organization or have asked to join it.');
      throw e;
    }
  }

  /** Approve, decline or remove a member, or change their role. An organization always keeps at least one admin. */
  @Post(':id/members/:memberId/:action')
  async member(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('memberId') memberId: string, @Param('action', new ZodPipe(memberAction)) action: z.infer<typeof memberAction>) {
    await this.requireManager(u, id);
    const m = await this.prisma.organizationMember.findFirst({ where: { id: memberId, pageId: id }, include: { user: { select: { email: true, displayName: true, locale: true } }, page: { select: { name: true, slug: true } } } });
    if (!m) throw new NotFoundException();
    const now = { decidedById: u.id, decidedAt: new Date() };
    if (action === 'approve' || action === 'decline') {
      if (m.status !== 'REQUESTED') throw new BadRequestException('This request was already answered.');
      await this.prisma.organizationMember.update({ where: { id: m.id }, data: { status: action === 'approve' ? 'ACTIVE' : 'DECLINED', ...now } });
      const l = m.user.locale;
      const url = `${config().WEB_ORIGIN}/organizations/${m.page.slug}`;
      await this.mail.send({ key: `page-decision:${m.id}`, type: 'page.join_decision', to: m.user.email,
        subject: action === 'approve' ? tr(l, { en: `You're now linked to ${m.page.name} on Baltic Nexus`, lt: `Dabar esate susieti su ${m.page.name} Baltic Nexus platformoje` })
          : tr(l, { en: `Your request to join ${m.page.name}`, lt: `Jūsų prašymas prisijungti prie ${m.page.name}` }),
        text: action === 'approve'
          ? tr(l, { en: `Hello ${m.user.displayName},\n\nYour profile is now linked to ${m.page.name}: ${url}\n`, lt: `Sveiki, ${m.user.displayName},\n\njūsų profilis dabar susietas su ${m.page.name}: ${url}\n` })
          : tr(l, { en: `Hello ${m.user.displayName},\n\nThe admins of ${m.page.name} declined your request to link your profile to the organization.\n`,
            lt: `Sveiki, ${m.user.displayName},\n\n${m.page.name} administratoriai atmetė jūsų prašymą susieti profilį su organizacija.\n` }) });
    } else {
      if (m.status !== 'ACTIVE') throw new BadRequestException('Only current members can be changed.');
      const losesAdmin = m.role === 'ADMIN' && (action === 'remove' || action === 'make-member');
      if (losesAdmin) await this.requireAnotherAdmin(id, m.id);
      await this.prisma.organizationMember.update({ where: { id: m.id }, data: action === 'remove' ? { status: 'REMOVED', ...now } : { role: action === 'make-admin' ? 'ADMIN' : 'MEMBER' } });
    }
    await this.audit.record(`user:${u.id}`, `page.member_${action.replace('-', '_')}`, 'BusinessMembership', m.id, { pageId: id });
    return { ok: true };
  }

  /** Leave an organization (or withdraw a request). The last admin must hand over first. */
  @Post(':id/leave')
  async leave(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.prisma.organizationMember.findFirst({ where: { pageId: id, userId: u.id, status: { in: ['REQUESTED', 'ACTIVE'] } } });
    if (!m) throw new NotFoundException('You are not in this organization.');
    if (m.status === 'ACTIVE' && m.role === 'ADMIN') await this.requireAnotherAdmin(id, m.id);
    await this.prisma.organizationMember.update({ where: { id: m.id }, data: { status: 'REMOVED', decidedAt: new Date(), decidedById: u.id } });
    return { ok: true };
  }

  private async isOrgAdmin(u: AuthUser, orgId: string) {
    return !!(await this.prisma.organizationMember.findFirst({ where: { pageId: orgId, userId: u.id, status: 'ACTIVE', role: 'ADMIN' }, select: { id: true } }));
  }

  private async canManage(u: AuthUser, orgId: string) {
    return can(u, 'admin') || this.isOrgAdmin(u, orgId);
  }

  private async requireManager(u: AuthUser, orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, slug: true, kind: true } });
    if (!org) throw new NotFoundException();
    if (!(await this.canManage(u, orgId))) throw new ForbiddenException('Only this organization’s admins can do this.');
    return org;
  }

  private async requireDocument(orgId: string, docId: string) {
    if (!(await this.prisma.orgDocument.findFirst({ where: { id: docId, orgId }, select: { id: true } }))) throw new BadRequestException('That document does not belong to this organization.');
  }

  private async requireAnotherAdmin(orgId: string, exceptMembershipId: string) {
    const others = await this.prisma.organizationMember.count({ where: { pageId: orgId, status: 'ACTIVE', role: 'ADMIN', id: { not: exceptMembershipId } } });
    if (!others) throw new BadRequestException('An organization needs at least one admin. Make someone else an admin first.');
  }
}

/** Platform admins decide claims on pages nobody manages yet (for example organizers of imported events). */
@Controller('admin/organizations/claims')
@UseGuards(RequireAdmin)
export class OrganizationClaimsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService) {}

  @Get()
  async list() {
    const rows = await this.prisma.organizationMember.findMany({ where: { status: 'REQUESTED', role: 'ADMIN', page: { members: { none: { status: 'ACTIVE', role: 'ADMIN' } } } },
      orderBy: { requestedAt: 'asc' }, take: 100,
      include: { page: { select: { id: true, slug: true, name: true, website: true } }, user: { select: { id: true, displayName: true, email: true, accountType: true, profile: { select: { headline: true } } } } } });
    return rows.map((r) => ({ id: r.id, title: r.title, message: r.message, requestedAt: r.requestedAt, organization: r.page, user: r.user }));
  }

  @Post(':memberId/:decision')
  async decide(@CurrentUser() admin: AuthUser, @Param('memberId') memberId: string, @Param('decision') decision: string) {
    if (decision !== 'approve' && decision !== 'decline') throw new NotFoundException();
    const m = await this.prisma.organizationMember.findFirst({ where: { id: memberId, status: 'REQUESTED', role: 'ADMIN' }, include: { page: true, user: true } });
    if (!m) throw new NotFoundException('No open claim with this id.');
    const approve = decision === 'approve';
    await this.prisma.organizationMember.update({ where: { id: memberId }, data: { status: approve ? 'ACTIVE' : 'DECLINED', decidedById: admin.id, decidedAt: new Date() } });
    await this.audit.record(`user:${admin.id}`, approve ? 'org.claim_approve' : 'org.claim_decline', 'Organization', m.pageId, { userId: m.userId });
    const l = m.user.locale;
    await this.mail.send({ key: `org-claim-decision:${memberId}`, type: 'page.join_decision', to: m.user.email,
      subject: approve ? tr(l, { en: `You now manage ${m.page.name} on Baltic Nexus`, lt: `Dabar valdote ${m.page.name} Baltic Nexus platformoje` })
        : tr(l, { en: `Your claim of ${m.page.name} was not approved`, lt: `Jūsų prašymas valdyti ${m.page.name} nepatvirtintas` }),
      text: approve ? tr(l, { en: `Hello ${m.user.displayName},\n\nYou are now an admin of ${m.page.name}. Add your company details and documents: ${config().WEB_ORIGIN}/organizations/${m.page.slug}/manage\n`,
        lt: `Sveiki, ${m.user.displayName},\n\nDabar esate ${m.page.name} administratorius. Papildykite įmonės duomenis ir dokumentus: ${config().WEB_ORIGIN}/organizations/${m.page.slug}/manage\n` })
        : tr(l, { en: `Hello ${m.user.displayName},\n\nWe could not confirm that you represent ${m.page.name}. Reply to this email if you can show it, for example from a company email address.\n`,
          lt: `Sveiki, ${m.user.displayName},\n\nNepavyko patvirtinti, kad atstovaujate ${m.page.name}. Atsakykite į šį laišką, jei galite tai įrodyti, pavyzdžiui, iš įmonės el. pašto.\n` }) });
    return { ok: true };
  }
}
