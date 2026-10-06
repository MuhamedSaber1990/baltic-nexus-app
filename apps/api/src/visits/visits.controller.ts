import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { VisitAccess } from './visits.access.js';
import { VisitsService } from './visits.service.js';

const SECTORS = ['AI_DATA', 'SOFTWARE_SAAS', 'FINTECH', 'HEALTH_LIFE_SCIENCES', 'CLIMATE_ENERGY', 'MANUFACTURING_HARDWARE', 'MOBILITY_LOGISTICS', 'CONSUMER_RETAIL', 'FOOD_AGRICULTURE', 'CYBERSECURITY', 'OTHER'] as const;
const STAGES = ['IDEA', 'PRE_SEED', 'SEED', 'SERIES_A', 'SERIES_B_PLUS', 'OTHER'] as const;
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform((s) => new Date(`${s}T00:00:00Z`));

const createVisit = z.object({
  title: z.string().min(3).max(160).optional(), purpose: z.string().max(2000).optional(), guestType: z.enum(['INVESTOR', 'CONSULTANT', 'DELEGATION', 'OTHER']),
  startDate: date, endDate: date, interestSectors: z.array(z.enum(SECTORS)).default([]), interestStages: z.array(z.enum(STAGES)).default([]),
  requestedMeetingTypes: z.array(z.string().max(40)).max(10).default([]),
  guest: z.object({ name: z.string().min(2), organization: z.string().min(2), role: z.string().optional(), email: z.email(), phone: z.string().max(40).optional(),
    country: z.string().max(60).optional(), publicProfileUrl: z.url().optional() }),
});
const patchVisit = z.object({ title: z.string().min(3).optional(), purpose: z.string().max(2000).optional(), coordinatorSummary: z.string().max(5000).optional(),
  status: z.enum(['INTAKE', 'PLANNING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED']).optional() });
const item = z.object({
  type: z.enum(['MEETING', 'SITE_VISIT', 'EVENT', 'TRANSFER', 'MEAL', 'FREE']), title: z.string().min(2).max(160), startsAt: z.coerce.date(), endsAt: z.coerce.date(),
  location: z.string().max(200).optional(), partnerOrganizationId: z.string().optional(), partnerContactId: z.string().optional(), eventId: z.string().optional(),
  notes: z.string().max(1000).optional(), internalNotes: z.string().max(1000).optional(),
});
const itemPatch = item.partial().extend({ status: z.enum(['PROPOSED', 'SENT', 'CONFIRMED', 'CANCELLED']).optional() });
const invite = z.object({ startupProfileId: z.string().optional(), inviteeCompanyName: z.string().min(2).max(120).optional(), inviteeEmail: z.email().optional(),
  startsAt: z.coerce.date(), endsAt: z.coerce.date(), location: z.string().max(200).optional(), note: z.string().max(600).optional() });
const link = z.object({ audience: z.enum(['PARTNER', 'GUEST']), partnerOrganizationId: z.string().optional(), visitGuestId: z.string().optional() });
const feedback = z.object({ coordinatorSummary: z.string().max(5000).optional(), followUps: z.array(z.string().min(2).max(500)).max(20).optional() });

@Controller('visits')
@UseGuards(RequireUser)
export class VisitsController {
  constructor(private readonly prisma: PrismaService, private readonly access: VisitAccess, private readonly visits: VisitsService) {}

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const hosts = await this.access.hostIds(u);
    const vs = await this.prisma.visit.findMany({ where: { hostOrganizationId: { in: hosts } }, orderBy: [{ startDate: 'asc' }],
      include: { guests: { select: { name: true, organization: true } }, _count: { select: { agendaItems: true } },
        agendaItems: { select: { status: true, changeRequests: { where: { status: 'PENDING' }, select: { id: true } } } } } });
    return vs.map((v) => ({ id: v.id, title: v.title, status: v.status, startDate: v.startDate, endDate: v.endDate, guestType: v.guestType, guests: v.guests,
      items: v._count.agendaItems, confirmed: v.agendaItems.filter((i) => i.status === 'CONFIRMED').length,
      pendingChanges: v.agendaItems.reduce((n, i) => n + i.changeRequests.length, 0) }));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createVisit)) b: z.infer<typeof createVisit>) {
    if (b.endDate < b.startDate) throw new BadRequestException('End date must be on or after the start date.');
    const hostId = await this.access.requireHost(u);
    const v = await this.prisma.visit.create({ data: {
      hostOrganizationId: hostId, leadCoordinatorUserId: u.id, title: b.title ?? `${b.guest.name} · ${b.guest.organization}`, purpose: b.purpose, guestType: b.guestType,
      startDate: b.startDate, endDate: b.endDate, interestSectors: b.interestSectors, interestStages: b.interestStages, requestedMeetingTypes: b.requestedMeetingTypes,
      guests: { create: b.guest },
    } });
    await this.visits.history(v.id, `user:${u.id}`, 'visit.created');
    return v;
  }

  @Get(':id')
  async get(@CurrentUser() u: AuthUser, @Param('id') id: string) { await this.access.visit(u, id); return this.visits.coordinatorView(id); }

  @Patch(':id')
  async patch(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(patchVisit)) b: z.infer<typeof patchVisit>) {
    await this.access.visit(u, id);
    const { status, ...rest } = b;
    if (Object.keys(rest).length) await this.prisma.visit.update({ where: { id }, data: rest });
    if (status) await this.visits.setStatus(u, id, status);
    return this.visits.coordinatorView(id);
  }

  // ---------- agenda
  @Post(':id/items')
  async addItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(item)) b: z.infer<typeof item>) {
    const v = await this.access.visit(u, id);
    this.visits.assertWithinVisit(v, b.startsAt, b.endsAt);
    if (b.partnerOrganizationId && !(await this.prisma.partnerOrganization.findFirst({ where: { id: b.partnerOrganizationId, hostOrganizationId: v.hostOrganizationId } }))) throw new NotFoundException('Unknown partner');
    const created = await this.prisma.visitAgendaItem.create({ data: { visitId: id, ...b, status: b.partnerOrganizationId ? 'PROPOSED' : 'CONFIRMED' } });
    if (v.status === 'INTAKE') await this.prisma.visit.update({ where: { id }, data: { status: 'PLANNING' } });
    await this.visits.history(id, `user:${u.id}`, 'item.added', { title: b.title });
    return created;
  }

  @Patch(':id/items/:itemId')
  async editItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('itemId') itemId: string, @Body(new ZodPipe(itemPatch)) b: z.infer<typeof itemPatch>) {
    const v = await this.access.visit(u, id);
    const it = await this.prisma.visitAgendaItem.findFirst({ where: { id: itemId, visitId: id } });
    if (!it) throw new NotFoundException();
    this.visits.assertWithinVisit(v, b.startsAt ?? it.startsAt, b.endsAt ?? it.endsAt);
    const updated = await this.prisma.visitAgendaItem.update({ where: { id: itemId }, data: b });
    await this.visits.history(id, `user:${u.id}`, 'item.edited', { title: updated.title, fields: Object.keys(b) });
    return updated;
  }

  @Delete(':id/items/:itemId')
  async removeItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('itemId') itemId: string) {
    await this.access.visit(u, id);
    const it = await this.prisma.visitAgendaItem.findFirst({ where: { id: itemId, visitId: id } });
    if (!it) throw new NotFoundException();
    await this.prisma.visitAgendaItem.update({ where: { id: itemId }, data: { status: 'CANCELLED' } });
    await this.visits.history(id, `user:${u.id}`, 'item.cancelled', { title: it.title });
    return { ok: true };
  }

  @Post(':id/change-requests/:crId/:decision')
  async decide(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('crId') crId: string, @Param('decision', new ZodPipe(z.enum(['accept', 'reject']))) d: 'accept' | 'reject') {
    await this.access.visit(u, id);
    await this.visits.decideChange(u, id, crId, d === 'accept');
    return this.visits.coordinatorView(id);
  }

  // ---------- suggestions from Events Hub and deal flow
  @Get(':id/suggestions')
  async suggestions(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const v = await this.access.visit(u, id);
    const invited = new Set((await this.prisma.startupMeetingInvitation.findMany({ where: { visitId: id }, select: { startupProfileId: true } })).map((i) => i.startupProfileId));
    const startups = await this.prisma.startupProfile.findMany({ where: { visibilityStatus: 'ACTIVE', optedInAt: { not: null },
      ...(v.interestSectors.length ? { OR: [{ primarySector: { in: v.interestSectors } }, { sectorTags: { hasSome: v.interestSectors } }] } : {}) },
      include: { opportunities: { where: { status: 'ACTIVE' }, take: 1 } }, take: 30 });
    const ranked = startups
      .map((s) => ({ s, opp: s.opportunities[0], score: (v.interestSectors.includes(s.primarySector) ? 2 : 1) + (s.opportunities[0] && v.interestStages.includes(s.opportunities[0].stage) ? 2 : 0) }))
      .sort((a, b) => b.score - a.score).slice(0, 8)
      // Anonymous card fields only: no name, website, email or links.
      .map(({ s, opp }) => ({ id: s.id, shortSummary: s.shortSummary, primarySector: s.primarySector, headquartersCountry: s.headquartersCountry, stage: opp?.stage ?? null,
        fundraising: opp?.fundraisingStatus === 'CURRENTLY_FUNDRAISING', invited: invited.has(s.id) }));
    const from = new Date(v.startDate), to = new Date(new Date(v.endDate).getTime() + 86_400_000);
    const events = await this.prisma.event.findMany({ where: { status: 'PUBLISHED', mergedIntoId: null, startsAt: { gte: from, lt: to }, city: 'Vilnius' }, orderBy: { startsAt: 'asc' },
      select: { id: true, title: true, startsAt: true, endsAt: true, venueName: true, format: true } });
    const onAgenda = new Set((await this.prisma.visitAgendaItem.findMany({ where: { visitId: id, eventId: { not: null } }, select: { eventId: true } })).map((x) => x.eventId));
    const partners = await this.prisma.partnerOrganization.findMany({ where: { hostOrganizationId: v.hostOrganizationId }, include: { contacts: { where: { active: true } }, _count: { select: { agendaItems: { where: { visitId: id } } } } }, orderBy: { name: 'asc' } });
    return { startups: ranked, events: events.map((e) => ({ ...e, onAgenda: onAgenda.has(e.id) })),
      partners: partners.map((p) => ({ id: p.id, name: p.name, type: p.type, contacts: p.contacts.map((c) => ({ id: c.id, name: c.name, role: c.role })), onAgenda: p._count.agendaItems > 0 })) };
  }

  @Post(':id/invitations')
  async invite(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(invite)) b: z.infer<typeof invite>) {
    await this.access.visit(u, id);
    return this.visits.inviteStartup(u, id, b);
  }

  // ---------- links
  @Post(':id/links')
  async createLink(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(link)) b: z.infer<typeof link>) {
    await this.access.visit(u, id);
    return this.visits.createLink(u, id, b);
  }

  @Post(':id/links/:linkId/revoke')
  async revoke(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('linkId') linkId: string) {
    await this.access.visit(u, id);
    await this.prisma.visitAccessLink.updateMany({ where: { id: linkId, visitId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.visits.history(id, `user:${u.id}`, 'link.revoked');
    return { ok: true };
  }

  // ---------- documents
  @Post(':id/documents')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() file: Express.Multer.File, @Body() b: { visibility?: string; agendaItemId?: string }) {
    await this.access.visit(u, id);
    const vis = z.enum(['INTERNAL', 'PARTNERS', 'GUEST']).parse(b.visibility ?? 'INTERNAL');
    return this.visits.upload(id, file, vis, b.agendaItemId || undefined, { userId: u.id });
  }

  @Get(':id/documents/:docId')
  async download(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string) {
    await this.access.visit(u, id);
    return this.visits.downloadUrl(docId, id, () => true);
  }

  // ---------- feedback and report
  @Post(':id/coordinator-feedback')
  async coordinatorFeedback(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(feedback)) b: z.infer<typeof feedback>) {
    await this.access.visit(u, id);
    if (b.coordinatorSummary !== undefined) await this.prisma.visit.update({ where: { id }, data: { coordinatorSummary: b.coordinatorSummary } });
    if (b.followUps) {
      await this.prisma.visitFeedback.deleteMany({ where: { visitId: id, authorType: 'COORDINATOR', authorKey: { startsWith: `user:${u.id}:` } } });
      for (const [n, f] of b.followUps.entries()) await this.prisma.visitFeedback.create({ data: { visitId: id, authorType: 'COORDINATOR', authorKey: `user:${u.id}:${n}`, followUpNeeded: true, followUpNotes: f } });
    }
    return this.visits.report(id);
  }

  @Get(':id/report')
  async report(@CurrentUser() u: AuthUser, @Param('id') id: string) { await this.access.visit(u, id); return this.visits.report(id); }
}
