import { Body, Controller, Get, NotFoundException, Param, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, RequireUser, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { NotificationService } from '../network/notifications.js';
import { factEntries, factInput, financialInput } from '../directory/organizations.controller.js';
import { NEGATIVE_FLAGS } from './scoring.js';
import { TrustService } from './trust.service.js';

/** The trust score of an organization, with the reasons and sources behind it. */
@Controller('organizations')
@UseGuards(RequireUser)
export class TrustController {
  constructor(private readonly prisma: PrismaService, private readonly trust: TrustService) {}

  @Get(':slug/trust')
  async view(@Param('slug') slug: string) {
    const org = await this.prisma.organization.findFirst({ where: { slug, status: 'ACTIVE' }, select: { id: true } });
    if (!org) throw new NotFoundException('This organization does not exist or is suspended.');
    return this.trust.summary(org.id);
  }
}

const adminFacts = z.object({
  facts: factInput.optional(),
  /** Registry status as checked by the admin: ACTIVE, BANKRUPT, LIQUIDATION, DEREGISTERED. */
  status: z.enum(['ACTIVE', 'BANKRUPT', 'LIQUIDATION', 'DEREGISTERED']).optional(),
  flags: z.array(z.enum(NEGATIVE_FLAGS)).optional(),
  proofDocumentId: z.string().uuid().optional(),
  note: z.string().trim().max(300).optional(),
});
const refreshSource = z.enum(['registry', 'rekvizitai', 'all']);
const grant = z.object({ grant: z.boolean() });
const grantByEmail = grant.extend({ email: z.string().trim().toLowerCase().email() });

/** Platform admins: refresh from sources, enter facts, verify organizations and investors. Everything is audited. */
@Controller('admin')
@UseGuards(RequireAdmin)
export class TrustAdminController {
  constructor(private readonly prisma: PrismaService, private readonly trust: TrustService, private readonly audit: AuditService, private readonly notes: NotificationService) {}

  @Get('organizations')
  async list(@Query('q') q = '', @Query('tier') tier?: string) {
    const term = q.trim().slice(0, 80);
    const orgs = await this.prisma.organization.findMany({
      where: { ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { companyCode: term }, { legalName: { contains: term, mode: 'insensitive' } }] } : {}),
        ...(tier && ['DIAMOND', 'GOLD', 'SILVER', 'BRONZE', 'UNRATED'].includes(tier) ? { trustTier: tier as 'GOLD' } : {}) },
      orderBy: [{ trustScore: { sort: 'desc', nulls: 'last' } }, { name: 'asc' }], take: 300,
      select: { id: true, slug: true, name: true, kind: true, status: true, companyCode: true, legalName: true, trustScore: true, trustTier: true, trustComputedAt: true, verifiedAt: true, verifiedBy: true },
    });
    const refreshed = await this.prisma.orgFact.groupBy({ by: ['orgId'], where: { orgId: { in: orgs.map((o) => o.id) }, source: { in: ['REGISTRY', 'REKVIZITAI'] } }, _max: { createdAt: true } });
    const last = new Map(refreshed.map((r) => [r.orgId, r._max.createdAt]));
    return orgs.map((o) => ({ ...o, lastRefreshAt: last.get(o.id) ?? null }));
  }

  @Get('organizations/sources')
  sources() {
    return [...this.trust.sources.values()].map((s) => ({ key: s.key, label: s.label, source: s.source }));
  }

  /** Fetches from the Registry Centre, Rekvizitai or both, stores the observations and rescores. */
  @Post('organizations/:id/refresh')
  async refresh(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('source', new ZodPipe(refreshSource.default('all'))) source: z.infer<typeof refreshSource>) {
    const r = await this.trust.refresh(id, source);
    await this.audit.record(`user:${u.id}`, 'org.trust_refresh', 'BusinessPage', id, { source, results: r.results });
    return r;
  }

  /** Facts checked by an admin (optionally with a proof document uploaded to the organization). */
  @Post('organizations/:id/facts')
  async facts(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(adminFacts)) b: z.infer<typeof adminFacts>) {
    await this.requireOrg(id, b.proofDocumentId);
    const entries = [...factEntries(b.facts), ...(b.status ? [{ field: 'status', value: b.status }] : []), ...(b.flags ? [{ field: 'flags', value: b.flags.join(',') }] : [])];
    const a = await this.trust.record(id, { source: 'ADMIN', sourceUrl: b.proofDocumentId ? `doc:${b.proofDocumentId}` : null, facts: entries, financials: [] });
    await this.audit.record(`user:${u.id}`, 'org.admin_facts', 'BusinessPage', id, { fields: entries.map((e) => e.field), note: b.note });
    return { score: a.score, tier: a.tier };
  }

  @Post('organizations/:id/financials')
  async financials(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(financialInput)) b: z.infer<typeof financialInput>) {
    await this.requireOrg(id, b.proofDocumentId);
    const a = await this.trust.record(id, { source: 'ADMIN', sourceUrl: b.proofDocumentId ? `doc:${b.proofDocumentId}` : null, facts: [],
      financials: [{ year: b.year, revenueEur: b.revenueEur ?? null, profitEur: b.profitEur ?? null, employees: b.employees ?? null }] });
    await this.audit.record(`user:${u.id}`, 'org.admin_financial', 'BusinessPage', id, { year: b.year });
    return { score: a.score, tier: a.tier };
  }

  @Post('organizations/:id/verify')
  async verify(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.requireOrg(id);
    const a = await this.trust.setVerified(id, `admin:${u.id}`);
    await this.audit.record(`user:${u.id}`, 'org.verify', 'BusinessPage', id, {});
    return { score: a.score, tier: a.tier };
  }

  @Post('organizations/:id/unverify')
  async unverify(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.requireOrg(id);
    const a = await this.trust.setVerified(id, null);
    await this.audit.record(`user:${u.id}`, 'org.unverify', 'BusinessPage', id, {});
    return { score: a.score, tier: a.tier };
  }

  @Post('organizations/rescore')
  async rescore(@CurrentUser() u: AuthUser) {
    const r = await this.trust.recomputeAll();
    await this.audit.record(`user:${u.id}`, 'org.trust_rescore_all', 'BusinessPage', 'all', r);
    return r;
  }

  /** People who hold the verified-investor badge. */
  @Get('verified-investors')
  investors() {
    return this.prisma.user.findMany({ where: { verifiedInvestorAt: { not: null } }, orderBy: { verifiedInvestorAt: 'desc' },
      select: { id: true, displayName: true, email: true, accountType: true, verifiedInvestorAt: true, verifiedInvestorBy: true } });
  }

  @Post('verified-investors')
  async grantByEmail(@CurrentUser() u: AuthUser, @Body(new ZodPipe(grantByEmail)) b: z.infer<typeof grantByEmail>) {
    const user = await this.prisma.user.findUnique({ where: { email: b.email }, select: { id: true } });
    if (!user) throw new NotFoundException('No account with this email address.');
    return this.setInvestor(u, user.id, b.grant);
  }

  @Post('users/:id/verified-investor')
  grantInvestor(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(grant)) b: z.infer<typeof grant>) {
    return this.setInvestor(u, id, b.grant);
  }

  private async setInvestor(admin: AuthUser, userId: string, on: boolean) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, verifiedInvestorAt: true } });
    if (!user) throw new NotFoundException();
    const updated = await this.prisma.user.update({ where: { id: userId }, data: on ? { verifiedInvestorAt: user.verifiedInvestorAt ?? new Date(), verifiedInvestorBy: admin.id } : { verifiedInvestorAt: null, verifiedInvestorBy: null },
      select: { id: true, displayName: true, verifiedInvestorAt: true } });
    await this.audit.record(`user:${admin.id}`, on ? 'user.verified_investor_grant' : 'user.verified_investor_revoke', 'User', userId, {});
    if (on && !user.verifiedInvestorAt) await this.notes.notify(userId, 'user.verified_investor', 'You are now a verified investor on Baltic Nexus', { link: `/people/${userId}` });
    return updated;
  }

  private async requireOrg(id: string, docId?: string) {
    if (!(await this.prisma.organization.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException();
    if (docId && !(await this.prisma.orgDocument.findFirst({ where: { id: docId, orgId: id }, select: { id: true } }))) throw new NotFoundException('That document does not belong to this organization.');
  }
}
