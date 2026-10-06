import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, RequireUser, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { hashToken, newToken } from '../common/tokens.js';
import { addDays, vilniusDate } from '../common/time.js';
import { config } from '../config.js';
import { anonymousCard } from './present.js';
import { DAILY_LIMIT, DealflowService } from './dealflow.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { Limit } from '../common/rate-limit.js';

const COUNTRY = z.enum(['EE', 'LV', 'LT', 'FI', 'SE', 'NO', 'DK', 'PL', 'DE', 'GB', 'US', 'OTHER']);
const SECTOR = z.enum(['AI_DATA', 'SOFTWARE_SAAS', 'FINTECH', 'HEALTH_LIFE_SCIENCES', 'CLIMATE_ENERGY', 'MANUFACTURING_HARDWARE', 'MOBILITY_LOGISTICS', 'CONSUMER_RETAIL', 'FOOD_AGRICULTURE', 'CYBERSECURITY', 'OTHER']);
const STAGE = z.enum(['IDEA', 'PRE_SEED', 'SEED', 'SERIES_A', 'SERIES_B_PLUS', 'OTHER']);
const disclosure = z.object({ companyName: z.boolean(), website: z.boolean(), contactEmail: z.boolean(), contactPhone: z.boolean(), linkedinCompanyUrl: z.boolean(), deck: z.boolean(),
  preferredFollowUp: z.enum(['EMAIL', 'PHONE', 'VIRTUAL_MEETING', 'IN_PERSON_MEETING']) });

// ======================================================================= discovery (public)
const discoverQuery = z.object({ incorporationCountry: COUNTRY.optional(), headquartersCountry: COUNTRY.optional(), sector: SECTOR.optional(), stage: STAGE.optional(),
  fundraising: z.enum(['CURRENTLY_FUNDRAISING', 'NOT_CURRENTLY_FUNDRAISING']).optional(), minEur: z.coerce.number().int().min(0).optional(), maxEur: z.coerce.number().int().min(0).optional(),
  q: z.string().max(80).optional() });

@Controller('discover')
export class DiscoveryController {
  constructor(private readonly prisma: PrismaService, private readonly deals: DealflowService) {}

  @Get()
  async list(@Query(new ZodPipe(discoverQuery)) q: z.infer<typeof discoverQuery>) {
    const oppWhere: Prisma.FundraisingOpportunityWhereInput = { status: 'ACTIVE', ...(q.stage ? { stage: q.stage } : {}), ...(q.fundraising ? { fundraisingStatus: q.fundraising } : {}),
      ...(q.minEur !== undefined || q.maxEur !== undefined ? { fundraisingStatus: 'CURRENTLY_FUNDRAISING', ...(q.minEur !== undefined ? { amountMaxEur: { gte: q.minEur } } : {}), ...(q.maxEur !== undefined ? { amountMinEur: { lte: q.maxEur } } : {}) } : {}) };
    const list = await this.prisma.startupProfile.findMany({ where: { visibilityStatus: 'ACTIVE', optedInAt: { not: null },
      ...(q.incorporationCountry ? { incorporationCountry: q.incorporationCountry } : {}), ...(q.headquartersCountry ? { headquartersCountry: q.headquartersCountry } : {}),
      ...(q.sector ? { OR: [{ primarySector: q.sector }, { sectorTags: { has: q.sector } }] } : {}),
      ...(q.q ? { shortSummary: { contains: q.q, mode: 'insensitive' } } : {}), // only the anonymous summary is searchable
      opportunities: { some: oppWhere } }, include: { opportunities: { where: { status: 'ACTIVE' }, take: 1 } }, orderBy: { optedInAt: 'desc' }, take: 100 });
    return list.map((s) => anonymousCard(s, s.opportunities[0]));
  }

  @Get(':id')
  async detail(@Param('id') id: string, @CurrentUser() u?: AuthUser) {
    const s = await this.prisma.startupProfile.findUnique({ where: { id }, include: { opportunities: { where: { status: 'ACTIVE' }, take: 1 } } });
    if (!s || s.visibilityStatus !== 'ACTIVE' || !s.optedInAt) throw new NotFoundException();
    let myRequest: { id: string; status: string } | null = null;
    if (u) {
      const m = await this.prisma.investorMembership.findFirst({ where: { userId: u.id, status: 'ACTIVE' } });
      if (m) myRequest = await this.prisma.introductionRequest.findFirst({ where: { startupProfileId: id, investorFirmId: m.investorFirmId }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true } });
    }
    return { ...anonymousCard(s, s.opportunities[0]), fullDescriptionHidden: true, myRequest };
  }

  @Post(':id/request')
  @Limit.introRequest()
  @UseGuards(RequireUser)
  async request(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ note: z.string().max(600).optional() }))) b: { note?: string }) {
    const r = await this.deals.createRequest(u, id, b.note);
    return { id: r.id, status: r.status };
  }
}

// ======================================================================= startup inbox
@Controller('inbox')
@UseGuards(RequireUser)
export class InboxController {
  constructor(private readonly prisma: PrismaService, private readonly deals: DealflowService) {}

  /** Requests to the user's startups. Investors' direct contact details are never included. */
  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rs = await this.prisma.introductionRequest.findMany({ where: { startup: { ownerUserId: u.id } }, orderBy: { createdAt: 'desc' }, include: {
      startup: { select: { id: true, companyName: true, contactPhone: true, linkedinCompanyUrl: true, decks: { where: { replacedAt: null }, select: { id: true } } } },
      firm: { select: { name: true, investorType: true, focusSectors: true, focusStages: true, investmentThesis: true } }, requestedBy: { select: { displayName: true } }, disclosure: true,
      deckAccess: { orderBy: { grantedAt: 'desc' }, take: 1 } } });
    return rs.map((r) => ({ id: r.id, status: r.status, note: r.note, createdAt: r.createdAt, expiresAt: r.expiresAt, respondedAt: r.respondedAt,
      startup: { id: r.startup.id, companyName: r.startup.companyName, hasPhone: !!r.startup.contactPhone, hasLinkedin: !!r.startup.linkedinCompanyUrl, hasDeck: r.startup.decks.length > 0 },
      investor: { name: r.requestedBy.displayName, firm: r.firm.name, investorType: r.firm.investorType, thesis: r.firm.investmentThesis },
      disclosure: r.disclosure, deckAccess: r.deckAccess[0] ? { status: r.deckAccess[0].status } : null }));
  }

  @Post(':id/accept')
  async accept(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(disclosure)) d: z.infer<typeof disclosure>) { await this.deals.decide(u, id, true, d); return { ok: true }; }

  @Post(':id/decline')
  async decline(@CurrentUser() u: AuthUser, @Param('id') id: string) { await this.deals.decide(u, id, false); return { ok: true }; }

  @Patch(':id/disclosure')
  async disclose(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(disclosure)) d: z.infer<typeof disclosure>) { await this.deals.updateDisclosure(u, id, d); return { ok: true }; }
}

// ======================================================================= investor firms
const firmBody = z.object({ name: z.string().min(2).max(160), investorType: z.string().min(2).max(80), focusCountries: z.array(COUNTRY).default([]), focusSectors: z.array(SECTOR).default([]),
  focusStages: z.array(STAGE).default([]), checkSizeMinEur: z.number().int().min(0).nullable().optional(), checkSizeMaxEur: z.number().int().min(0).nullable().optional(),
  leadPreference: z.string().max(120).nullable().optional(), investmentThesis: z.string().max(1000).nullable().optional() });

@Controller('firm')
@UseGuards(RequireUser)
export class FirmController {
  constructor(private readonly prisma: PrismaService, private readonly deals: DealflowService, private readonly mail: MailService, private readonly audit: AuditService) {}

  @Get()
  async mine(@CurrentUser() u: AuthUser) {
    const m = await this.prisma.investorMembership.findFirst({ where: { userId: u.id, status: 'ACTIVE' }, include: { firm: { include: { memberships: { where: { status: { in: ['ACTIVE', 'INVITED'] } }, include: { user: { select: { displayName: true, email: true } } } } } } } });
    if (!m) return { firm: null };
    const used = await this.prisma.firmDailyRequestCount.findUnique({ where: { investorFirmId_localDate: { investorFirmId: m.investorFirmId, localDate: vilniusDate() } } });
    const isAdmin = m.role === 'ADMIN';
    return { role: m.role, requestsLeftToday: DAILY_LIMIT - (used?.count ?? 0), firm: { ...m.firm, memberships: m.firm.memberships.map((x) => ({ id: x.id, role: x.role, status: x.status,
      name: x.user?.displayName, email: isAdmin ? x.user?.email ?? x.invitedEmail : undefined, inviteExpiresAt: x.inviteExpiresAt })) } };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(firmBody)) b: z.infer<typeof firmBody>) {
    if (await this.prisma.investorMembership.findFirst({ where: { userId: u.id, status: 'ACTIVE' } })) throw new BadRequestException('You already belong to a firm.');
    const firm = await this.prisma.investorFirm.create({ data: { ...b, memberships: { create: { userId: u.id, role: 'ADMIN', status: 'ACTIVE', joinedAt: new Date() } } } });
    await this.audit.record(`user:${u.id}`, 'firm.create', 'InvestorFirm', firm.id);
    return firm;
  }

  @Patch()
  async edit(@CurrentUser() u: AuthUser, @Body(new ZodPipe(firmBody.partial())) b: Partial<z.infer<typeof firmBody>>) {
    const m = await this.deals.membership(u);
    if (m.role !== 'ADMIN') throw new ForbiddenException('Only the firm admin can edit the firm.');
    return this.prisma.investorFirm.update({ where: { id: m.investorFirmId }, data: b });
  }

  @Post('invitations')
  async invite(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ email: z.email() }))) b: { email: string }) {
    const m = await this.deals.membership(u);
    if (m.role !== 'ADMIN') throw new ForbiddenException('Only the firm admin can invite members.');
    const token = newToken();
    const inv = await this.prisma.investorMembership.create({ data: { investorFirmId: m.investorFirmId, invitedEmail: b.email, role: 'MEMBER', status: 'INVITED', inviteTokenHash: hashToken(token), invitedAt: new Date(), inviteExpiresAt: addDays(new Date(), 30) } });
    const url = `${config().WEB_ORIGIN}/deals/join/${token}`;
    await this.mail.send({ key: `firm-invite:${inv.id}`, type: 'deals.firm_invite', to: b.email, subject: `Join ${m.firm.name} on Baltic Nexus`, text: `${u.displayName} invited you to join ${m.firm.name}. This link is valid for 30 days: ${url}\n` });
    await this.audit.record(`user:${u.id}`, 'firm.invite', 'InvestorFirm', m.investorFirmId);
    return { ok: true, ...(config().DEMO_MODE ? { demoLink: url } : {}) };
  }

  @Post('join/:token')
  async join(@CurrentUser() u: AuthUser, @Param('token') token: string) {
    const inv = await this.prisma.investorMembership.findUnique({ where: { inviteTokenHash: hashToken(token) } });
    if (!inv || inv.status !== 'INVITED' || !inv.inviteExpiresAt || inv.inviteExpiresAt < new Date()) throw new NotFoundException('This invitation is not valid or has expired. Ask your firm admin for a new one.');
    if (!u.emailVerified) throw new ForbiddenException('Verify your email first.');
    if (await this.prisma.investorMembership.findFirst({ where: { userId: u.id, status: 'ACTIVE' } })) throw new BadRequestException('You already belong to a firm. In the MVP a member belongs to one firm.');
    await this.prisma.investorMembership.update({ where: { id: inv.id }, data: { userId: u.id, status: 'ACTIVE', joinedAt: new Date(), inviteTokenHash: null } });
    await this.audit.record(`user:${u.id}`, 'firm.join', 'InvestorFirm', inv.investorFirmId);
    return { ok: true };
  }

  @Post('members/:id/remove')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.deals.membership(u);
    if (m.role !== 'ADMIN') throw new ForbiddenException();
    if (id === m.id) throw new BadRequestException('Admins cannot remove themselves.');
    await this.prisma.investorMembership.updateMany({ where: { id, investorFirmId: m.investorFirmId }, data: { status: 'REMOVED', removedAt: new Date() } });
    await this.audit.record(`user:${u.id}`, 'firm.remove_member', 'InvestorMembership', id);
    return { ok: true };
  }

  /** The firm's requests. Any active member can see and continue them, including requests sent by members who left. */
  @Get('requests')
  async requests(@CurrentUser() u: AuthUser) {
    const m = await this.deals.membership(u);
    const rs = await this.prisma.introductionRequest.findMany({ where: { investorFirmId: m.investorFirmId }, orderBy: { createdAt: 'desc' }, select: { id: true } });
    return Promise.all(rs.map((r) => this.deals.firmRequestView(u, r.id)));
  }

  @Get('requests/:id')
  request(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.deals.firmRequestView(u, id); }

  @Get('requests/:id/deck')
  deck(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.deals.deckUrl(u, id); }
}

// ======================================================================= admin: prospects, claims, account review
const prospect = z.object({ companyName: z.string().min(2), country: COUNTRY, website: z.url().optional(), publicDescription: z.string().max(600).optional(), sourceUrl: z.url(), dateChecked: z.coerce.date() });

@Controller('admin')
@UseGuards(RequireAdmin)
export class AdminDealflowController {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly audit: AuditService) {}

  @Get('prospects')
  prospects() { return this.prisma.candidateProspect.findMany({ orderBy: { createdAt: 'desc' }, include: { invitations: { orderBy: { sentAt: 'desc' }, take: 1, select: { status: true, sentAt: true, expiresAt: true, sentTo: true } } } }); }

  @Post('prospects')
  async addProspect(@CurrentUser() u: AuthUser, @Body(new ZodPipe(prospect)) b: z.infer<typeof prospect>) {
    const dnc = await this.prisma.candidateProspect.findFirst({ where: { companyName: { equals: b.companyName, mode: 'insensitive' }, status: 'DO_NOT_CONTACT' } });
    if (dnc) throw new BadRequestException('This company asked not to be contacted.');
    const p = await this.prisma.candidateProspect.create({ data: b });
    await this.audit.record(`user:${u.id}`, 'prospect.create', 'CandidateProspect', p.id);
    return p;
  }

  @Patch('prospects/:id')
  async editProspect(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ outreachChannel: z.string().max(40).optional(), outreachOutcome: z.string().max(200).optional(), dateChecked: z.coerce.date().optional() }))) b: Record<string, unknown>) {
    const p = await this.prisma.candidateProspect.update({ where: { id }, data: b });
    await this.audit.record(`user:${u.id}`, 'prospect.edit', 'CandidateProspect', id, { fields: Object.keys(b) });
    return p;
  }

  @Post('prospects/:id/invite')
  async invite(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ email: z.email(), channel: z.string().default('Email') }))) b: { email: string; channel: string }) {
    const p = await this.prisma.candidateProspect.findUnique({ where: { id } });
    if (!p) throw new NotFoundException();
    if (p.status === 'DO_NOT_CONTACT' || p.status === 'DECLINED') throw new BadRequestException('This company asked not to be contacted.');
    const token = newToken();
    await this.prisma.$transaction([
      this.prisma.claimInvitation.create({ data: { prospectId: id, sentTo: b.email, tokenHash: hashToken(token), expiresAt: addDays(new Date(), 30) } }),
      this.prisma.candidateProspect.update({ where: { id }, data: { status: 'INVITED', outreachChannel: b.channel } }),
    ]);
    const url = `${config().WEB_ORIGIN}/deals/claim/${token}`;
    await this.mail.send({ key: `claim:${id}:${token.slice(0, 8)}`, type: 'deals.claim_invitation', to: b.email, subject: `Review the Baltic Nexus profile for ${p.companyName}`,
      text: `Hello,\n\nWe found ${p.companyName} in a public source (${p.sourceUrl}) and prepared a private draft profile. It is not visible to investors.\n\nYou can claim and correct it, or tell us not to contact you again: ${url}\n\nThis link is valid for 30 days.\n` });
    await this.audit.record(`user:${u.id}`, 'prospect.invite', 'CandidateProspect', id, { channel: b.channel });
    return { ok: true, ...(config().DEMO_MODE ? { demoLink: url } : {}) };
  }

  @Get('accounts')
  async accounts() {
    const [users, firms] = await Promise.all([
      this.prisma.user.findMany({ where: { authProvider: { not: 'DEMO' } }, select: { id: true, displayName: true, email: true, status: true, authProvider: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 100 }),
      this.prisma.investorFirm.findMany({ select: { id: true, name: true, status: true } }),
    ]);
    return { users, firms };
  }

  @Post('users/:id/status')
  async userStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ status: z.enum(['ACTIVE', 'REVIEW', 'SUSPENDED']) }))) b: { status: 'ACTIVE' | 'REVIEW' | 'SUSPENDED' }) {
    await this.prisma.user.update({ where: { id }, data: { status: b.status } });
    await this.audit.record(`user:${u.id}`, 'user.status', 'User', id, { status: b.status });
    return { ok: true };
  }

  @Post('firms/:id/status')
  async firmStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ status: z.enum(['ACTIVE', 'REVIEW', 'SUSPENDED']) }))) b: { status: 'ACTIVE' | 'REVIEW' | 'SUSPENDED' }) {
    await this.prisma.investorFirm.update({ where: { id }, data: { status: b.status } });
    await this.audit.record(`user:${u.id}`, 'firm.status', 'InvestorFirm', id, { status: b.status });
    return { ok: true };
  }
}

/** A company claims or declines a private pre-profile through its invitation link. */
@Controller('claim/:token')
@Limit.tokenLink()
export class ClaimController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService) {}

  private async find(token: string) {
    const inv = await this.prisma.claimInvitation.findUnique({ where: { tokenHash: hashToken(token) }, include: { prospect: true } });
    if (!inv) throw new NotFoundException('This link is not valid.');
    if (inv.status === 'PENDING' && inv.expiresAt < new Date()) { await this.prisma.claimInvitation.update({ where: { id: inv.id }, data: { status: 'EXPIRED' } }); inv.status = 'EXPIRED'; }
    return inv;
  }

  @Get()
  async view(@Param('token') token: string) {
    const inv = await this.find(token);
    return { status: inv.status, expiresAt: inv.expiresAt, company: { name: inv.prospect.companyName, country: inv.prospect.country, website: inv.prospect.website, description: inv.prospect.publicDescription, source: inv.prospect.sourceUrl } };
  }

  @Post('decline')
  async decline(@Param('token') token: string) {
    const inv = await this.find(token);
    await this.prisma.$transaction([
      this.prisma.claimInvitation.update({ where: { id: inv.id }, data: { status: 'DECLINED' } }),
      // Keep only what is needed to honor the opt-out.
      this.prisma.candidateProspect.update({ where: { id: inv.prospectId }, data: { status: 'DO_NOT_CONTACT', publicDescription: null, website: null } }),
    ]);
    await this.audit.record(`claim:${inv.id}`, 'prospect.do_not_contact', 'CandidateProspect', inv.prospectId);
    return { status: 'DECLINED' };
  }

  /** An expired link can be replaced; the new link goes to the same address. */
  @Post('renew')
  async renew(@Param('token') token: string) {
    const inv = await this.find(token);
    if (inv.status !== 'EXPIRED' || ['DO_NOT_CONTACT', 'DECLINED', 'CLAIMED'].includes(inv.prospect.status)) throw new BadRequestException('This invitation cannot be renewed.');
    const fresh = newToken();
    await this.prisma.claimInvitation.create({ data: { prospectId: inv.prospectId, sentTo: inv.sentTo, tokenHash: hashToken(fresh), expiresAt: addDays(new Date(), 30) } });
    await this.mail.send({ key: `claim-renew:${inv.id}`, type: 'deals.claim_invitation', to: inv.sentTo, subject: `New link to review the Baltic Nexus profile for ${inv.prospect.companyName}`,
      text: `Here is your new link, valid for 30 days: ${config().WEB_ORIGIN}/deals/claim/${fresh}\n` });
    return { ok: true, ...(config().DEMO_MODE ? { demoLink: `${config().WEB_ORIGIN}/deals/claim/${fresh}` } : {}) };
  }

  /** Claim: company-domain email verifies automatically; otherwise an admin reviews. Creates a draft profile, never opted in. */
  @Post('claim')
  @UseGuards(RequireUser)
  async claim(@CurrentUser() u: AuthUser, @Param('token') token: string) {
    const inv = await this.find(token);
    if (inv.status !== 'PENDING') throw new BadRequestException(`This invitation is ${inv.status.toLowerCase()}. You can request a new link.`);
    const domain = inv.prospect.website ? new URL(inv.prospect.website).hostname.replace(/^www\./, '') : null;
    const domainOk = !!domain && u.emailVerified && u.email.toLowerCase().endsWith('@' + domain);
    const s = await this.prisma.startupProfile.create({ data: { ownerUserId: u.id, companyName: inv.prospect.companyName, shortSummary: 'Describe your company without naming it (shown to investors).',
      fullDescription: inv.prospect.publicDescription ?? 'Add a full description.', website: inv.prospect.website ?? 'https://example.com', companyContactEmail: u.email,
      incorporationCountry: inv.prospect.country, headquartersCountry: inv.prospect.country, primarySector: 'OTHER', visibilityStatus: 'DRAFT' } });
    await this.prisma.$transaction([
      this.prisma.claimInvitation.update({ where: { id: inv.id }, data: { status: 'ACCEPTED', claimedAt: new Date() } }),
      this.prisma.candidateProspect.update({ where: { id: inv.prospectId }, data: { status: 'CLAIMED', claimedStartupId: s.id, outreachOutcome: domainOk ? 'Claimed (company-domain email)' : 'Claimed, needs admin review' } }),
    ]);
    if (!domainOk) await this.prisma.user.update({ where: { id: u.id }, data: { status: 'REVIEW' } });
    await this.audit.record(`user:${u.id}`, 'prospect.claim', 'CandidateProspect', inv.prospectId, { domainVerified: domainOk });
    return { startupId: s.id, needsReview: !domainOk };
  }
}
