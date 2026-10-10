import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { AuditService } from '../common/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { GovCan, govCan } from '../common/permissions.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AGENDA_KINDS, BOOKABLE, COST_CATEGORIES, day, VISIT_SECTORS, VISIT_STATUSES, VISITOR_TYPES, VisitAccessService, ymd } from './visit-access.js';
import { DETAIL_KEYS } from './visits.agenda.js';
import { EMAIL_TEMPLATES, TEMPLATE_SUBJECTS } from './visit-mail.js';
import { VisitsService, visitLink } from './visits.service.js';
import {
  bookingBody, costBody, createVisitBody, delegateBody, emailBody, hoursBody, institutionBody, itemBody, itemPatch, patchVisitBody, proposalBody, statusBody, taskBody, taskPatch,
  type CreateVisitBody, type DelegateBody, type ItemBody, type PatchVisitBody,
} from './visits.schemas.js';

const ZIP = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
const OLE = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
/** Allowed documents, checked by their first bytes rather than the name or the type the browser claims. */
const FILE_TYPES: { mime: string; ext: string[]; magic: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: ['pdf'], magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', ext: ['png'], magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: ['jpg', 'jpeg'], magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', ext: ['webp'], magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: ['docx'], magic: ZIP },
  { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: ['xlsx'], magic: ZIP },
  { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: ['pptx'], magic: ZIP },
  { mime: 'application/msword', ext: ['doc'], magic: OLE },
  { mime: 'application/vnd.ms-excel', ext: ['xls'], magic: OLE },
  { mime: 'application/vnd.ms-powerpoint', ext: ['ppt'], magic: OLE },
];

const today = () => day(new Date().toISOString().slice(0, 10));
const OPEN = { status: { notIn: ['COMPLETED', 'CANCELLED'] as ('COMPLETED' | 'CANCELLED')[] } };

/** The Go Vilnius visit manager: visits, agendas, people, approvals, emails, tasks, documents, status and costs. */
@Controller('govilnius')
@GovCan('visits.view')
export class VisitsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly storage: StorageService,
    private readonly access: VisitAccessService, private readonly visits: VisitsService) {}

  private actor(u: AuthUser) { return `user:${u.id}`; }

  @Get('meta')
  async meta(@CurrentUser() u: AuthUser) {
    const [institutions, templates, rfis, gv, staff] = await Promise.all([
      this.prisma.organization.findMany({ where: { kind: 'GOVERNMENT_AGENCY', status: 'ACTIVE' }, orderBy: { name: 'asc' }, select: { id: true, name: true, slug: true } }),
      this.prisma.agendaTemplate.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true, sector: true, days: true } }),
      govCan(u, 'visits.create') ? this.prisma.rfi.findMany({ where: { status: { not: 'CLOSED' } }, orderBy: { receivedAt: 'desc' }, take: 200, select: { id: true, refNo: true, company: true, sector: true } }) : [],
      this.access.goVilnius(),
      govCan(u, 'visits.viewAll') ? this.prisma.govAccess.findMany({ where: { level: { in: ['LEAD', 'MEMBER', 'IT_ADMIN'] }, user: { status: 'ACTIVE' } },
        select: { level: true, user: { select: { id: true, displayName: true } } } }) : [],
    ]);
    return {
      sectors: VISIT_SECTORS, statuses: VISIT_STATUSES, visitorTypes: VISITOR_TYPES, kinds: AGENDA_KINDS, costCategories: COST_CATEGORIES, detailKeys: DETAIL_KEYS,
      emailTemplates: EMAIL_TEMPLATES, institutions, goVilniusOrgId: gv?.id ?? null,
      templates: templates.map((t) => ({ id: t.id, name: t.name, sector: t.sector, days: Array.isArray(t.days) ? t.days.length : 0 })),
      rfis, staff: staff.map((s) => ({ id: s.user.id, name: s.user.displayName, level: s.level })),
    };
  }

  @Get('overview')
  async overview(@CurrentUser() u: AuthUser) {
    const scope = this.access.scope(u);
    const now = today();
    const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    const [upcoming, inProgress, awaitingFeedback, completedThisYear, pendingProposals, unconfirmedInstitutions, nps, next] = await Promise.all([
      this.prisma.visit.count({ where: { ...scope, status: { in: ['RFI_RECEIVED', 'PLANNED'] }, startDate: { gte: now } } }),
      this.prisma.visit.count({ where: { ...scope, status: 'IN_PROGRESS' } }),
      this.prisma.visit.count({ where: { ...scope, status: 'AWAITING_FEEDBACK' } }),
      this.prisma.visit.count({ where: { ...scope, status: 'COMPLETED', endDate: { gte: yearStart } } }),
      this.prisma.agendaProposal.count({ where: { status: 'PENDING', visit: scope } }),
      this.prisma.visitInstitution.count({ where: { timePlaceConfirmedAt: null, visit: { ...scope, ...OPEN } } }),
      govCan(u, 'visits.viewAll') ? this.prisma.visit.aggregate({ where: { npsScore: { not: null } }, _avg: { npsScore: true }, _count: { npsScore: true } }) : null,
      this.prisma.visit.findMany({ where: { ...scope, ...OPEN, endDate: { gte: now } }, orderBy: { startDate: 'asc' }, take: 6,
        select: { id: true, refNo: true, company: true, sector: true, status: true, startDate: true, endDate: true, location: true,
          institutions: { select: { timePlaceConfirmedAt: true } }, _count: { select: { proposals: { where: { status: 'PENDING' } } } } } }),
    ]);
    return {
      counts: { upcoming, inProgress, awaitingFeedback, completedThisYear, pendingProposals, unconfirmedInstitutions,
        averageNps: nps?._avg.npsScore != null ? Math.round(nps._avg.npsScore) : null, npsVisits: nps?._count.npsScore ?? 0 },
      next: next.map((v) => ({ id: v.id, refNo: v.refNo, company: v.company, sector: v.sector, status: v.status, startDate: ymd(v.startDate), endDate: ymd(v.endDate), location: v.location,
        institutions: v.institutions.length, confirmed: v.institutions.filter((i) => i.timePlaceConfirmedAt).length, pendingProposals: v._count.proposals })),
    };
  }

  /** Organizations, people and upcoming events to link from agenda items. */
  @Get('lookup')
  async lookup(@Query('q') q = '') {
    const s = q.trim().slice(0, 80);
    if (s.length < 2) return { organizations: [], people: [], events: [] };
    const like = { contains: s, mode: 'insensitive' as const };
    const [organizations, people, events] = await Promise.all([
      this.prisma.organization.findMany({ where: { status: 'ACTIVE', name: like }, take: 8, orderBy: { name: 'asc' }, select: { id: true, name: true, kind: true, city: true, trustTier: true } }),
      this.prisma.user.findMany({ where: { status: 'ACTIVE', displayName: like, OR: [{ profile: { discoverable: true } }, { govAccess: { isNot: null } }] }, take: 8, orderBy: { displayName: 'asc' },
        select: { id: true, displayName: true, profile: { select: { headline: true } } } }),
      this.prisma.event.findMany({ where: { status: 'PUBLISHED', mergedIntoId: null, startsAt: { gte: new Date() }, title: like }, take: 8, orderBy: { startsAt: 'asc' },
        select: { id: true, title: true, startsAt: true, venueName: true, city: true } }),
    ]);
    return { organizations, people: people.map((p) => ({ id: p.id, name: p.displayName, headline: p.profile?.headline ?? null })), events };
  }

  // ------------------------------------------------------------------ visits

  @Get('visits')
  async list(@CurrentUser() u: AuthUser, @Query('q') q?: string, @Query('sector') sector?: string, @Query('status') status?: string) {
    const pick = <T extends string>(raw: string | undefined, allowed: readonly T[]) => (raw ?? '').split(',').filter((x): x is T => (allowed as readonly string[]).includes(x));
    const sectors = pick(sector, VISIT_SECTORS); const statuses = pick(status, VISIT_STATUSES);
    const s = q?.trim().slice(0, 80);
    const like = s ? { contains: s, mode: 'insensitive' as const } : undefined;
    const rows = await this.prisma.visit.findMany({
      where: { AND: [this.access.scope(u), sectors.length ? { sector: { in: sectors } } : {}, statuses.length ? { status: { in: statuses } } : {},
        like ? { OR: [{ company: like }, { consultant: like }, { consultantFirm: like }, { refNo: like }, { rfi: { refNo: like } }] } : {}] },
      orderBy: { startDate: 'desc' }, take: 300,
      select: { id: true, refNo: true, company: true, sector: true, visitorType: true, consultant: true, consultantFirm: true, location: true, startDate: true, endDate: true,
        status: true, shareTokenHash: true, rfi: { select: { refNo: true } }, institutions: { select: { orgId: true, timePlaceConfirmedAt: true, org: { select: { name: true } } } },
        _count: { select: { items: true, delegates: true, proposals: { where: { status: 'PENDING' } } } } },
    });
    return rows.map(({ shareTokenHash, _count, institutions, startDate, endDate, rfi, ...v }) => ({ ...v, startDate: ymd(startDate), endDate: ymd(endDate), rfiRef: rfi?.refNo ?? null,
      shared: !!shareTokenHash, items: _count.items, delegates: _count.delegates, pendingProposals: _count.proposals,
      institutions: institutions.map((i) => ({ orgId: i.orgId, name: i.org.name, confirmed: !!i.timePlaceConfirmedAt })) }));
  }

  @Post('visits')
  @GovCan('visits.create')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createVisitBody)) b: CreateVisitBody) {
    const v = await this.visits.create(u, b);
    return this.visits.detail(u, await this.access.check(u, v.id));
  }

  @Get('visits/:id')
  async get(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.visits.detail(u, await this.access.check(u, id));
  }

  /** Visit details need visits.edit; dates and place need agenda.edit and clear the other institutions' confirmations. */
  @Patch('visits/:id')
  async patch(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(patchVisitBody)) b: PatchVisitBody) {
    const { startDate, endDate, location, ...rest } = b;
    const detailsChanged = Object.values(rest).some((x) => x !== undefined);
    const placeChanged = startDate !== undefined || endDate !== undefined || location !== undefined;
    const a = await this.access.check(u, id);
    if ((detailsChanged && !a.can('visits.edit')) || (placeChanged && !a.can('agenda.edit'))) throw new ForbiddenException('Your level in the visit manager does not include this.');
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id } });
    const start = startDate ?? ymd(v.startDate); const end = endDate ?? ymd(v.endDate);
    if (end < start) throw new BadRequestException('The visit must end on or after its first day.');
    if (rest.rfiId && !(await this.prisma.rfi.findUnique({ where: { id: rest.rfiId } }))) throw new BadRequestException('That RFI does not exist.');
    const moved = start !== ymd(v.startDate) || end !== ymd(v.endDate) || (location !== undefined && location !== v.location);
    await this.prisma.$transaction(async (tx) => {
      await tx.visit.update({ where: { id }, data: { ...rest, ...(startDate ? { startDate: day(startDate) } : {}), ...(endDate ? { endDate: day(endDate) } : {}), ...(location !== undefined ? { location } : {}) } });
      if (moved) await tx.visitInstitution.updateMany({ where: { visitId: id, ...(a.orgId ? { orgId: { not: a.orgId } } : {}) }, data: { timePlaceConfirmedAt: null, timePlaceConfirmedBy: null } });
      await this.audit.record(this.actor(u), 'gov.visit.update', 'Visit', id, { fields: Object.keys(b), moved }, tx);
    });
    if (moved) {
      const others = (await this.prisma.visitInstitution.findMany({ where: { visitId: id, timePlaceConfirmedAt: null }, select: { orgId: true } })).map((i) => i.orgId);
      await this.visits.notifyOrgStaff(others, `New dates or place for the ${v.company} visit: please confirm`, id, u.id);
    }
    return this.visits.detail(u, a);
  }

  @Post('visits/:id/status')
  @GovCan('visits.edit')
  async status(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(statusBody)) b: z.infer<typeof statusBody>) {
    const a = await this.access.check(u, id, 'visits.edit');
    await this.visits.changeStatus(u, id, b.status, b.note);
    return this.visits.detail(u, a);
  }

  @Post('visits/:id/share')
  @GovCan('agenda.approve')
  async share(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.access.check(u, id, 'agenda.approve');
    return this.visits.share(u, id);
  }

  // ------------------------------------------------------------------ agenda items

  private async checkLinks(b: ItemBody) {
    const [org, person, event, owner] = await Promise.all([
      b.linkedOrgId ? this.prisma.organization.findUnique({ where: { id: b.linkedOrgId }, select: { id: true } }) : true,
      b.linkedUserId ? this.prisma.user.findUnique({ where: { id: b.linkedUserId }, select: { id: true } }) : true,
      b.linkedEventId ? this.prisma.event.findUnique({ where: { id: b.linkedEventId }, select: { id: true } }) : true,
      b.ownerOrgId ? this.prisma.organization.findUnique({ where: { id: b.ownerOrgId }, select: { id: true } }) : true,
    ]);
    if (!org || !owner) throw new BadRequestException('That organization does not exist.');
    if (!person) throw new BadRequestException('That person does not exist.');
    if (!event) throw new BadRequestException('That event does not exist.');
  }

  /** Item fields to store. Only staff write internal notes; details keep only the fields of the item's kind. */
  private itemData(b: ItemBody, internal: boolean, kind: string) {
    const { date, details, internalNote, ...rest } = b;
    const data: Prisma.AgendaItemUncheckedUpdateInput = { ...rest };
    if (date) data.date = day(date);
    if (details !== undefined) {
      const kept = details ? Object.entries(details).filter(([k]) => (DETAIL_KEYS[kind] ?? []).includes(k)).map(([k, v]) => [k, String(v)]) : [];
      data.details = kept.length ? Object.fromEntries(kept) : undefined;
    }
    if (internal && internalNote !== undefined) data.internalNote = internalNote;
    return data;
  }

  @Post('visits/:id/items')
  @GovCan('agenda.edit')
  async addItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(itemBody)) b: z.infer<typeof itemBody>) {
    const a = await this.access.check(u, id, 'agenda.edit');
    await this.checkLinks(b);
    const data = this.itemData(b, a.internal, b.kind) as Prisma.AgendaItemUncheckedCreateInput;
    const item = await this.prisma.agendaItem.create({ data: { ...data, visitId: id, date: day(b.date), title: b.title } });
    await this.audit.record(this.actor(u), 'gov.agenda.create', 'AgendaItem', item.id, { visitId: id });
    return { id: item.id };
  }

  private async item(visitId: string, itemId: string) {
    const item = await this.prisma.agendaItem.findFirst({ where: { id: itemId, visitId } });
    if (!item) throw new NotFoundException('Agenda item not found');
    return item;
  }

  @Patch('visits/:id/items/:itemId')
  @GovCan('agenda.edit')
  async patchItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('itemId') itemId: string, @Body(new ZodPipe(itemPatch)) b: ItemBody) {
    const a = await this.access.check(u, id, 'agenda.edit');
    const cur = await this.item(id, itemId);
    await this.checkLinks(b);
    await this.prisma.agendaItem.update({ where: { id: itemId }, data: this.itemData(b, a.internal, b.kind ?? cur.kind) });
    await this.audit.record(this.actor(u), 'gov.agenda.update', 'AgendaItem', itemId, { visitId: id, fields: Object.keys(b) });
    return { ok: true };
  }

  @Delete('visits/:id/items/:itemId')
  @GovCan('agenda.edit')
  async deleteItem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('itemId') itemId: string) {
    await this.access.check(u, id, 'agenda.edit');
    await this.item(id, itemId);
    await this.prisma.agendaItem.delete({ where: { id: itemId } });
    await this.audit.record(this.actor(u), 'gov.agenda.delete', 'AgendaItem', itemId, { visitId: id });
    return { ok: true };
  }

  /** Restaurant, hotel and transport bookings: not requested, then requested, then confirmed (or back to not requested). */
  @Post('visits/:id/items/:itemId/booking')
  @GovCan('bookings.manage')
  async booking(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('itemId') itemId: string, @Body(new ZodPipe(bookingBody)) b: z.infer<typeof bookingBody>) {
    await this.access.check(u, id, 'bookings.manage');
    const item = await this.item(id, itemId);
    if (!BOOKABLE.has(item.kind)) throw new BadRequestException('Only meals, hotels and transport are booked.');
    const order = ['NOT_REQUESTED', 'REQUESTED', 'CONFIRMED'];
    if (b.status !== 'NOT_REQUESTED' && order.indexOf(b.status) !== order.indexOf(item.bookingStatus) + 1) throw new BadRequestException('Request the booking before confirming it.');
    await this.prisma.agendaItem.update({ where: { id: itemId }, data: { bookingStatus: b.status } });
    await this.audit.record(this.actor(u), 'gov.booking.update', 'AgendaItem', itemId, { visitId: id, from: item.bookingStatus, to: b.status });
    return { ok: true };
  }

  // ------------------------------------------------------------------ proposals

  @Post('visits/:id/proposals')
  @GovCan('agenda.propose')
  async propose(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(proposalBody)) b: z.infer<typeof proposalBody>) {
    const a = await this.access.check(u, id, 'agenda.propose');
    const institutions = (await this.prisma.visitInstitution.findMany({ where: { visitId: id }, select: { orgId: true } })).map((i) => i.orgId);
    const gv = await this.access.goVilnius();
    const orgId = a.internal ? b.orgId ?? (a.orgId && institutions.includes(a.orgId) ? a.orgId : gv?.id ?? institutions[0]) : a.orgId;
    if (!orgId || !institutions.includes(orgId)) throw new BadRequestException('Proposals come from an institution taking part in the visit.');
    const p = await this.prisma.agendaProposal.create({ data: { visitId: id, orgId, proposedById: u.id, date: day(b.date), startTime: b.startTime ?? null, title: b.title, location: b.location, note: b.note } });
    await this.audit.record(this.actor(u), 'gov.proposal.create', 'AgendaProposal', p.id, { visitId: id });
    const [leads, visit] = await Promise.all([
      this.prisma.govAccess.findMany({ where: { level: 'LEAD', user: { status: 'ACTIVE' } }, select: { userId: true } }),
      this.prisma.visit.findUniqueOrThrow({ where: { id }, select: { company: true } }),
    ]);
    for (const l of leads) if (l.userId !== u.id) await this.visits.notify.notify(l.userId, 'gov.proposal', `New agenda proposal for the ${visit.company} visit`, { body: b.title, link: visitLink(id) });
    return { id: p.id };
  }

  private async pending(visitId: string, proposalId: string) {
    const p = await this.prisma.agendaProposal.findFirst({ where: { id: proposalId, visitId } });
    if (!p) throw new NotFoundException('Proposal not found');
    if (p.status !== 'PENDING') throw new BadRequestException('This proposal was already decided.');
    return p;
  }

  @Post('visits/:id/proposals/:pid/approve')
  @GovCan('agenda.approve')
  async approve(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('pid') pid: string) {
    await this.access.check(u, id, 'agenda.approve');
    const p = await this.pending(id, pid);
    const item = await this.prisma.$transaction(async (tx) => {
      const item = await tx.agendaItem.create({ data: { visitId: id, date: p.date, startTime: p.startTime, title: p.title, location: p.location, ownerOrgId: p.orgId, kind: 'MEETING' } });
      await tx.agendaProposal.update({ where: { id: pid }, data: { status: 'APPROVED', decidedById: u.id, decidedAt: new Date(), agendaItemId: item.id } });
      await this.audit.record(this.actor(u), 'gov.proposal.approve', 'AgendaProposal', pid, { visitId: id, agendaItemId: item.id }, tx);
      return item;
    });
    if (p.proposedById !== u.id) await this.visits.notify.notify(p.proposedById, 'gov.proposal', `Your agenda proposal was approved: ${p.title}`, { link: visitLink(id) });
    return { ok: true, itemId: item.id };
  }

  @Post('visits/:id/proposals/:pid/reject')
  @GovCan('agenda.approve')
  async reject(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('pid') pid: string) {
    await this.access.check(u, id, 'agenda.approve');
    const p = await this.pending(id, pid);
    await this.prisma.agendaProposal.update({ where: { id: pid }, data: { status: 'REJECTED', decidedById: u.id, decidedAt: new Date() } });
    await this.audit.record(this.actor(u), 'gov.proposal.reject', 'AgendaProposal', pid, { visitId: id });
    if (p.proposedById !== u.id) await this.visits.notify.notify(p.proposedById, 'gov.proposal', `Your agenda proposal was not taken: ${p.title}`, { link: visitLink(id) });
    return { ok: true };
  }

  // ------------------------------------------------------------------ institutions

  @Post('visits/:id/institutions')
  @GovCan('institutions.add')
  async addInstitution(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(institutionBody)) b: z.infer<typeof institutionBody>) {
    await this.access.check(u, id, 'institutions.add');
    const org = await this.prisma.organization.findFirst({ where: { id: b.orgId, kind: 'GOVERNMENT_AGENCY' }, select: { id: true } });
    if (!org) throw new BadRequestException('Only government agencies can take part in visits.');
    if (await this.prisma.visitInstitution.findUnique({ where: { visitId_orgId: { visitId: id, orgId: b.orgId } } })) throw new BadRequestException('This institution is already part of the visit.');
    await this.prisma.visitInstitution.create({ data: { visitId: id, orgId: b.orgId } });
    await this.audit.record(this.actor(u), 'gov.institution.add', 'Visit', id, { orgId: b.orgId });
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id }, select: { company: true } });
    await this.visits.notifyOrgStaff([b.orgId], `Your institution was added to the ${v.company} visit`, id, u.id);
    return { ok: true };
  }

  @Delete('visits/:id/institutions/:orgId')
  @GovCan('institutions.remove')
  async removeInstitution(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('orgId') orgId: string) {
    await this.access.check(u, id, 'institutions.remove');
    const gv = await this.access.goVilnius();
    if (orgId === gv?.id) throw new BadRequestException('Go Vilnius takes part in every visit and cannot be removed.');
    const r = await this.prisma.visitInstitution.deleteMany({ where: { visitId: id, orgId } });
    if (!r.count) throw new NotFoundException('This institution is not part of the visit.');
    await this.audit.record(this.actor(u), 'gov.institution.remove', 'Visit', id, { orgId });
    return { ok: true };
  }

  /** Confirms the current dates and place. Staff may confirm for any institution; others only for their own. */
  @Post('visits/:id/institutions/:orgId/confirm')
  @GovCan('timeplace.confirm')
  async confirm(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('orgId') orgId: string) {
    const a = await this.access.check(u, id, 'timeplace.confirm');
    if (!a.internal && a.orgId !== orgId) throw new ForbiddenException('You can confirm only for your own institution.');
    const r = await this.prisma.visitInstitution.updateMany({ where: { visitId: id, orgId }, data: { timePlaceConfirmedAt: new Date(), timePlaceConfirmedBy: u.id } });
    if (!r.count) throw new NotFoundException('This institution is not part of the visit.');
    await this.audit.record(this.actor(u), 'gov.timeplace.confirm', 'Visit', id, { orgId });
    return { ok: true };
  }

  // ------------------------------------------------------------------ delegates

  /** Links the delegate to a Baltic Nexus account when the email matches one. */
  private async delegateData(b: Partial<DelegateBody>) {
    if (b.email === undefined) return b;
    const user = b.email ? await this.prisma.user.findUnique({ where: { email: b.email }, select: { id: true } }) : null;
    return { ...b, userId: user?.id ?? null };
  }

  @Post('visits/:id/delegates')
  @GovCan('visits.edit')
  async addDelegate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(delegateBody)) b: DelegateBody) {
    await this.access.check(u, id, 'visits.edit');
    const d = await this.prisma.visitDelegate.create({ data: { ...(await this.delegateData(b)), name: b.name, visitId: id } });
    await this.audit.record(this.actor(u), 'gov.delegate.create', 'VisitDelegate', d.id, { visitId: id });
    return { id: d.id, registered: !!d.userId };
  }

  @Patch('visits/:id/delegates/:did')
  @GovCan('visits.edit')
  async patchDelegate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('did') did: string, @Body(new ZodPipe(delegateBody.partial())) b: Partial<DelegateBody>) {
    await this.access.check(u, id, 'visits.edit');
    const r = await this.prisma.visitDelegate.updateMany({ where: { id: did, visitId: id }, data: await this.delegateData(b) });
    if (!r.count) throw new NotFoundException('Delegate not found');
    await this.audit.record(this.actor(u), 'gov.delegate.update', 'VisitDelegate', did, { visitId: id });
    return { ok: true };
  }

  @Delete('visits/:id/delegates/:did')
  @GovCan('visits.edit')
  async deleteDelegate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('did') did: string) {
    await this.access.check(u, id, 'visits.edit');
    const r = await this.prisma.visitDelegate.deleteMany({ where: { id: did, visitId: id } });
    if (!r.count) throw new NotFoundException('Delegate not found');
    await this.audit.record(this.actor(u), 'gov.delegate.delete', 'VisitDelegate', did, { visitId: id });
    return { ok: true };
  }

  // ------------------------------------------------------------------ emails

  /** Default subjects for the email form, and whether the visitor link will be included. */
  @Get('visits/:id/email-subjects')
  @GovCan('emails.send')
  async subjects(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.access.check(u, id, 'emails.send');
    const v = await this.prisma.visit.findUniqueOrThrow({ where: { id }, select: { company: true } });
    return { subjects: TEMPLATE_SUBJECTS(v.company), link: !!(await this.visits.currentLink(id)) };
  }

  @Post('visits/:id/emails')
  @GovCan('emails.send')
  async email(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(emailBody)) b: z.infer<typeof emailBody>) {
    const a = await this.access.check(u, id, 'emails.send');
    if (!a.internal) throw new ForbiddenException('Only Go Vilnius staff send visit emails.');
    return this.visits.sendEmail(u, id, b);
  }

  // ------------------------------------------------------------------ tasks

  private async internalEdit(u: AuthUser, id: string) {
    const a = await this.access.check(u, id, 'visits.edit');
    if (!a.internal) throw new ForbiddenException('Only Go Vilnius staff manage this.');
    return a;
  }

  @Post('visits/:id/tasks')
  @GovCan('visits.edit')
  async addTask(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(taskBody)) b: z.infer<typeof taskBody>) {
    await this.internalEdit(u, id);
    const t = await this.prisma.visitTask.create({ data: { visitId: id, title: b.title, assigneeId: b.assigneeId ?? null, assigneeLabel: b.assigneeLabel, dueDate: b.dueDate ? day(b.dueDate) : null } });
    await this.audit.record(this.actor(u), 'gov.task.create', 'VisitTask', t.id, { visitId: id });
    return { id: t.id };
  }

  @Patch('visits/:id/tasks/:tid')
  @GovCan('visits.edit')
  async patchTask(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('tid') tid: string, @Body(new ZodPipe(taskPatch)) b: z.infer<typeof taskPatch>) {
    await this.internalEdit(u, id);
    const { done, dueDate, ...rest } = b;
    const r = await this.prisma.visitTask.updateMany({ where: { id: tid, visitId: id }, data: { ...rest, ...(dueDate !== undefined ? { dueDate: dueDate ? day(dueDate) : null } : {}),
      ...(done !== undefined ? { doneAt: done ? new Date() : null } : {}) } });
    if (!r.count) throw new NotFoundException('Task not found');
    await this.audit.record(this.actor(u), 'gov.task.update', 'VisitTask', tid, { visitId: id, fields: Object.keys(b) });
    return { ok: true };
  }

  @Delete('visits/:id/tasks/:tid')
  @GovCan('visits.edit')
  async deleteTask(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('tid') tid: string) {
    await this.internalEdit(u, id);
    const r = await this.prisma.visitTask.deleteMany({ where: { id: tid, visitId: id } });
    if (!r.count) throw new NotFoundException('Task not found');
    await this.audit.record(this.actor(u), 'gov.task.delete', 'VisitTask', tid, { visitId: id });
    return { ok: true };
  }

  // ------------------------------------------------------------------ documents

  @Post('visits/:id/documents')
  @GovCan('documents.upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@CurrentUser() u: AuthUser, @Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    const a = await this.access.check(u, id, 'documents.upload');
    if (!a.documents) throw new ForbiddenException('Your level does not include documents.');
    if (!file) throw new BadRequestException('Choose a file.');
    const ext = (file.originalname.split('.').pop() ?? '').toLowerCase();
    const type = FILE_TYPES.find((t) => t.ext.includes(ext) && t.magic(file.buffer));
    if (!type) throw new BadRequestException('Upload a PDF, Word, Excel or PowerPoint file, or an image (PNG, JPEG, WebP).');
    const key = await this.storage.put(`visits/${id}`, file.buffer, type.mime);
    const doc = await this.prisma.visitDocument.create({ data: { visitId: id, storageKey: key, filename: file.originalname.replace(/[\r\n"/\\]/g, '').slice(0, 200), mimeType: type.mime, sizeBytes: file.size, uploadedById: u.id } });
    await this.audit.record(this.actor(u), 'gov.document.upload', 'VisitDocument', doc.id, { visitId: id });
    return { id: doc.id, filename: doc.filename };
  }

  /** A two-minute download link. */
  @Get('visits/:id/documents/:docId')
  async download(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string) {
    const a = await this.access.check(u, id);
    if (!a.documents) throw new ForbiddenException('Your level does not include documents.');
    const d = await this.prisma.visitDocument.findFirst({ where: { id: docId, visitId: id } });
    if (!d) throw new NotFoundException('Document not found');
    await this.audit.record(this.actor(u), 'gov.document.download', 'VisitDocument', d.id, { visitId: id });
    return { url: await this.storage.downloadUrl(d.storageKey, d.filename, d.mimeType) };
  }

  @Delete('visits/:id/documents/:docId')
  @GovCan('documents.delete')
  async deleteDocument(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('docId') docId: string) {
    await this.access.check(u, id, 'documents.delete');
    const r = await this.prisma.visitDocument.deleteMany({ where: { id: docId, visitId: id } });
    if (!r.count) throw new NotFoundException('Document not found');
    await this.audit.record(this.actor(u), 'gov.document.delete', 'VisitDocument', docId, { visitId: id });
    return { ok: true };
  }

  // ------------------------------------------------------------------ costs and hours

  @Post('visits/:id/costs')
  @GovCan('visits.edit')
  async addCost(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(costBody)) b: z.infer<typeof costBody>) {
    await this.internalEdit(u, id);
    const c = await this.prisma.visitCost.create({ data: { visitId: id, category: b.category, description: b.description, amountEur: b.amountEur, paidBy: b.paidBy, createdById: u.id } });
    await this.audit.record(this.actor(u), 'gov.cost.create', 'VisitCost', c.id, { visitId: id, amountEur: b.amountEur });
    return { id: c.id };
  }

  @Delete('visits/:id/costs/:cid')
  @GovCan('visits.edit')
  async deleteCost(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('cid') cid: string) {
    await this.internalEdit(u, id);
    const r = await this.prisma.visitCost.deleteMany({ where: { id: cid, visitId: id } });
    if (!r.count) throw new NotFoundException('Cost not found');
    await this.audit.record(this.actor(u), 'gov.cost.delete', 'VisitCost', cid, { visitId: id });
    return { ok: true };
  }

  @Post('visits/:id/hours')
  @GovCan('visits.edit')
  async addHours(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(hoursBody)) b: z.infer<typeof hoursBody>) {
    await this.internalEdit(u, id);
    const userId = b.userId ?? u.id;
    if (userId !== u.id && !(await this.prisma.govAccess.findUnique({ where: { userId } }))) throw new BadRequestException('Hours are logged for visit manager staff.');
    const h = await this.prisma.visitHours.create({ data: { visitId: id, userId, hours: b.hours, note: b.note } });
    await this.audit.record(this.actor(u), 'gov.hours.create', 'VisitHours', h.id, { visitId: id, hours: b.hours });
    return { id: h.id };
  }

  @Delete('visits/:id/hours/:hid')
  @GovCan('visits.edit')
  async deleteHours(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('hid') hid: string) {
    await this.internalEdit(u, id);
    const r = await this.prisma.visitHours.deleteMany({ where: { id: hid, visitId: id } });
    if (!r.count) throw new NotFoundException('Entry not found');
    await this.audit.record(this.actor(u), 'gov.hours.delete', 'VisitHours', hid, { visitId: id });
    return { ok: true };
  }
}
