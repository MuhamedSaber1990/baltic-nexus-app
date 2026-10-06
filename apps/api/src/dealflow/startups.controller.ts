import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Put, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { anonymousCard, identifyingProblems, isEligible } from './present.js';
import { DealflowService } from './dealflow.service.js';

const COUNTRY = z.enum(['EE', 'LV', 'LT', 'FI', 'SE', 'NO', 'DK', 'PL', 'DE', 'GB', 'US', 'OTHER']);
const SECTOR = z.enum(['AI_DATA', 'SOFTWARE_SAAS', 'FINTECH', 'HEALTH_LIFE_SCIENCES', 'CLIMATE_ENERGY', 'MANUFACTURING_HARDWARE', 'MOBILITY_LOGISTICS', 'CONSUMER_RETAIL', 'FOOD_AGRICULTURE', 'CYBERSECURITY', 'OTHER']);
const STAGE = z.enum(['IDEA', 'PRE_SEED', 'SEED', 'SERIES_A', 'SERIES_B_PLUS', 'OTHER']);

const profile = z.object({
  companyName: z.string().min(2).max(160), shortSummary: z.string().min(20).max(280), fullDescription: z.string().min(20).max(4000), website: z.url(),
  linkedinCompanyUrl: z.url().regex(/linkedin\.com\/company\//i, 'Must be a LinkedIn company page').nullable().optional(), contactPhone: z.string().max(40).nullable().optional(),
  companyContactEmail: z.email(), incorporationCountry: COUNTRY, headquartersCountry: COUNTRY, primarySector: SECTOR, sectorTags: z.array(SECTOR).max(4).default([]),
});
const opportunity = z.object({
  stage: STAGE, fundraisingStatus: z.enum(['CURRENTLY_FUNDRAISING', 'NOT_CURRENTLY_FUNDRAISING']), amountMode: z.enum(['EXACT', 'RANGE']).nullable().optional(),
  amountMinEur: z.number().int().min(0).nullable().optional(), amountMaxEur: z.number().int().min(0).nullable().optional(), plannedUseOfFunds: z.string().max(600).nullable().optional(),
  tractionSummary: z.string().max(280).nullable().optional(), tractionMetricLabel: z.string().max(40).nullable().optional(), tractionMetricValue: z.string().max(40).nullable().optional(),
  tractionPeriod: z.string().max(40).nullable().optional(), teamSize: z.number().int().min(1).max(100000).nullable().optional(),
}).superRefine((o, ctx) => {
  if (o.fundraisingStatus !== 'CURRENTLY_FUNDRAISING') return;
  if (!o.amountMode || o.amountMinEur == null) ctx.addIssue({ code: 'custom', message: 'Amount sought is required while fundraising', path: ['amountMinEur'] });
  if (o.amountMode === 'RANGE' && (o.amountMaxEur == null || (o.amountMinEur ?? 0) > o.amountMaxEur)) ctx.addIssue({ code: 'custom', message: 'Range needs a maximum at least as large as the minimum', path: ['amountMaxEur'] });
  if (!o.plannedUseOfFunds) ctx.addIssue({ code: 'custom', message: 'Planned use of funds is required while fundraising', path: ['plannedUseOfFunds'] });
});

@Controller('startups')
@UseGuards(RequireUser)
export class StartupsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly storage: StorageService, private readonly deals: DealflowService) {}

  private async own(u: AuthUser, id: string) {
    const s = await this.prisma.startupProfile.findUnique({ where: { id }, include: { opportunities: { where: { status: 'ACTIVE' }, take: 1 }, decks: { where: { replacedAt: null } } } });
    if (!s || s.ownerUserId !== u.id || s.visibilityStatus === 'REMOVED') throw new NotFoundException();
    return s;
  }

  @Get('mine')
  async mine(@CurrentUser() u: AuthUser) {
    const list = await this.prisma.startupProfile.findMany({ where: { ownerUserId: u.id, visibilityStatus: { not: 'REMOVED' } }, include: { opportunities: { where: { status: 'ACTIVE' }, take: 1 },
      _count: { select: { requests: { where: { status: 'PENDING' } }, meetingInvitations: { where: { status: 'PENDING' } } } } }, orderBy: { createdAt: 'asc' } });
    return list.map((s) => ({ id: s.id, companyName: s.companyName, visibilityStatus: s.visibilityStatus, optedInAt: s.optedInAt, pendingRequests: s._count.requests, pendingInvitations: s._count.meetingInvitations, stage: s.opportunities[0]?.stage }));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ profile, opportunity }))) b: { profile: z.infer<typeof profile>; opportunity: z.infer<typeof opportunity> }) {
    if (!isEligible(b.profile.incorporationCountry, b.profile.headquartersCountry)) throw new BadRequestException('A company can list if it is incorporated or headquartered in Estonia, Latvia or Lithuania.');
    const s = await this.prisma.startupProfile.create({ data: { ...b.profile, ownerUserId: u.id, opportunities: { create: b.opportunity } } });
    await this.audit.record(`user:${u.id}`, 'startup.create', 'StartupProfile', s.id);
    return { id: s.id };
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const s = await this.own(u, id);
    const { decks, opportunities, ...p } = s;
    return { ...p, opportunity: opportunities[0] ?? null, deck: decks[0] ? { id: decks[0].id, originalFilename: decks[0].originalFilename, sizeBytes: decks[0].sizeBytes, version: decks[0].version, uploadedAt: decks[0].uploadedAt } : null,
      preview: anonymousCard(s, opportunities[0]), identifyingWarnings: identifyingProblems(s, opportunities[0]) };
  }

  @Patch(':id')
  async edit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(profile.partial())) b: Partial<z.infer<typeof profile>>) {
    const s = await this.own(u, id);
    if (!isEligible(b.incorporationCountry ?? s.incorporationCountry, b.headquartersCountry ?? s.headquartersCountry)) throw new BadRequestException('A company can list if it is incorporated or headquartered in Estonia, Latvia or Lithuania.');
    await this.prisma.startupProfile.update({ where: { id }, data: b }); // routine edits appear immediately, subject to each investor's disclosure
    return this.get(u, id);
  }

  @Put(':id/opportunity')
  async setOpportunity(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(opportunity)) b: z.infer<typeof opportunity>) {
    const s = await this.own(u, id);
    const raising = b.fundraisingStatus === 'CURRENTLY_FUNDRAISING';
    const data = { ...b, ...(raising ? {} : { amountMode: null, amountMinEur: null, amountMaxEur: null }), ...(b.amountMode === 'EXACT' ? { amountMaxEur: b.amountMinEur } : {}) };
    if (s.opportunities[0]) await this.prisma.fundraisingOpportunity.update({ where: { id: s.opportunities[0].id }, data });
    else await this.prisma.fundraisingOpportunity.create({ data: { ...data, startupProfileId: id } });
    return this.get(u, id);
  }

  @Post(':id/opt-in')
  async optIn(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ confirmed: z.literal(true) }))) _b: { confirmed: true }) {
    const s = await this.own(u, id);
    if (!s.opportunities[0]) throw new BadRequestException('Add fundraising information first.');
    const problems = identifyingProblems(s, s.opportunities[0]);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    await this.prisma.startupProfile.update({ where: { id }, data: { visibilityStatus: 'ACTIVE', optedInAt: new Date() } });
    await this.audit.record(`user:${u.id}`, 'startup.opt_in', 'StartupProfile', id);
    return this.get(u, id);
  }

  @Post(':id/pause')
  async pause(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.own(u, id);
    await this.deals.closeListing(id, 'PAUSED', `user:${u.id}`);
    return this.get(u, id);
  }

  @Post(':id/remove')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.own(u, id);
    await this.deals.closeListing(id, 'REMOVED', `user:${u.id}`);
    return { ok: true };
  }

  /** Upload or replace the one current pitch deck. Active grants follow the new version; revoked grants stay revoked. */
  @Post(':id/deck')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async deck(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    const s = await this.own(u, id);
    if (!file) throw new BadRequestException('Choose a PDF file.');
    if (file.mimetype !== 'application/pdf' || !file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new BadRequestException('Pitch decks must be PDF files.');
    if (file.size > 25 * 1024 * 1024) throw new BadRequestException('Maximum size is 25 MB.');
    const opp = s.opportunities[0];
    if (!opp) throw new BadRequestException('Add fundraising information first.');
    const key = await this.storage.put(`decks/${id}`, file.buffer, 'application/pdf');
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.pitchDeck.findFirst({ where: { opportunityId: opp.id, replacedAt: null } });
      if (current) await tx.pitchDeck.update({ where: { id: current.id }, data: { replacedAt: new Date() } });
      const deck = await tx.pitchDeck.create({ data: { startupProfileId: id, opportunityId: opp.id, storageKey: key, originalFilename: file.originalname, mimeType: 'application/pdf', sizeBytes: file.size, version: (current?.version ?? 0) + 1 } });
      if (current) await tx.deckAccess.updateMany({ where: { pitchDeckId: current.id, status: 'ACTIVE' }, data: { pitchDeckId: deck.id } });
      await this.audit.record(`user:${u.id}`, current ? 'deck.replace' : 'deck.upload', 'PitchDeck', deck.id, { version: deck.version }, tx);
    });
    return this.get(u, id);
  }

  @Post(':id/transfer')
  async transfer(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ email: z.email() }))) b: { email: string }) {
    await this.own(u, id);
    const target = await this.prisma.user.findFirst({ where: { email: b.email, emailVerifiedAt: { not: null }, status: 'ACTIVE' } });
    if (!target) throw new BadRequestException('The new owner must sign in once with a verified account before the transfer. Disputed transfers go to an admin.');
    await this.prisma.startupProfile.update({ where: { id }, data: { ownerUserId: target.id } });
    await this.audit.record(`user:${u.id}`, 'startup.transfer', 'StartupProfile', id, { to: target.id });
    return { ok: true };
  }
}
