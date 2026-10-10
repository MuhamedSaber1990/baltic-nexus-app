import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { GovCan, govCan } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';
import { VISIT_SECTORS } from './templates.controller.js';
import type { Prisma } from '../generated/prisma/client.js';

/** Net Promoter Score: promoters (9-10) minus detractors (0-6), as a whole percentage of all answers. Null without answers. */
export function npsOf(scores: number[]): number | null {
  if (!scores.length) return null;
  const promoters = scores.filter((s) => s >= 9).length;
  const detractors = scores.filter((s) => s <= 6).length;
  return Math.round(((promoters - detractors) / scores.length) * 100);
}

/** The next free RFI number of a year: RFI-2026-001, RFI-2026-002, ... */
export async function nextRfiRef(prisma: Pick<PrismaService, 'rfi'>, year: number) {
  const prefix = `RFI-${year}-`;
  const rows = await prisma.rfi.findMany({ where: { refNo: { startsWith: prefix } }, select: { refNo: true } });
  const max = rows.reduce((m, r) => { const n = Number(r.refNo.slice(prefix.length)); return Number.isInteger(n) && n > m ? n : m; }, 0);
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

/** Visits a person may see: everything with visits.viewAll, otherwise only visits their institution is part of. */
function visitScope(u: AuthUser): Prisma.VisitWhereInput {
  if (govCan(u, 'visits.viewAll')) return {};
  return { institutions: { some: { orgId: u.gov?.orgId ?? '-' } } };
}

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').transform((s) => new Date(`${s}T00:00:00Z`));

const rfiQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['NEW', 'ANSWERED', 'CLOSED']).optional(),
  sector: z.enum(VISIT_SECTORS).optional(),
});
const rfiCreate = z.object({
  refNo: z.string().trim().regex(/^[A-Z0-9][A-Z0-9-]{2,39}$/, 'Use capital letters, digits and dashes').optional(),
  company: z.string().trim().min(1).max(160),
  contact: z.string().trim().max(160).optional(),
  sector: z.enum(VISIT_SECTORS),
  receivedAt: ymd.optional(),
  questions: z.string().trim().max(5000).optional(),
}).strict();
const rfiUpdate = rfiCreate.omit({ refNo: true }).partial().extend({ answer: z.string().trim().max(10000).nullable().optional() }).strict();
const rfiAnswer = z.object({ answer: z.string().trim().min(1).max(10000) }).strict();

const sectionBody = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).nullable().optional(),
  scope: z.string().trim().max(160).nullable().optional(),
  completeness: z.number().int().min(0).max(100),
}).strict();
const sectionPatch = sectionBody.partial().strict();
const gapBody = z.object({
  need: z.string().trim().min(1).max(300),
  coverage: z.enum(['YES', 'PARTIAL', 'NO']),
  priority: z.string().trim().min(1).max(80),
}).strict();
const gapPatch = gapBody.partial().strict();

const institutionFeedback = z.object({
  note: z.string().trim().min(3).max(2000),
  visitId: z.string().uuid().optional(),
  /** Only for people without an own institution (platform admins). */
  orgId: z.string().uuid().optional(),
}).strict();
const issueBody = z.object({ title: z.string().trim().min(3).max(200), area: z.string().trim().min(1).max(120) }).strict();
const issueStatus = z.object({ status: z.enum(['NEW', 'IN_PROGRESS', 'RESOLVED']) }).strict();

/** RFI archive, Investor Data Hub, feedback and the issues register of the Go Vilnius visit manager. */
@Controller('govilnius')
export class GovDataController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  // ------------------------------------------------------------ RFI archive

  @Get('rfis')
  @GovCan('visits.view')
  rfis(@Query(new ZodPipe(rfiQuery)) q: z.infer<typeof rfiQuery>) {
    const text = q.q ? { contains: q.q, mode: 'insensitive' as const } : undefined;
    return this.prisma.rfi.findMany({
      where: { status: q.status, sector: q.sector, ...(text ? { OR: [{ refNo: text }, { company: text }, { contact: text }] } : {}) },
      orderBy: [{ receivedAt: 'desc' }, { refNo: 'desc' }], take: 300,
      include: { _count: { select: { visits: true } } },
    });
  }

  @Get('rfis/:id')
  @GovCan('visits.view')
  async rfi(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const r = await this.prisma.rfi.findUnique({ where: { id }, include: {
      visits: { where: visitScope(u), select: { id: true, refNo: true, company: true, startDate: true, endDate: true, status: true }, orderBy: { startDate: 'desc' } } } });
    if (!r) throw new NotFoundException('RFI not found');
    return r;
  }

  @Post('rfis')
  @GovCan('data.manage')
  async createRfi(@CurrentUser() u: AuthUser, @Body(new ZodPipe(rfiCreate)) b: z.infer<typeof rfiCreate>) {
    const receivedAt = b.receivedAt ?? new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    for (let attempt = 0; attempt < 3; attempt++) {
      const refNo = b.refNo ?? await nextRfiRef(this.prisma, receivedAt.getUTCFullYear());
      try {
        const r = await this.prisma.rfi.create({ data: { ...b, refNo, receivedAt } });
        await this.audit.record(`user:${u.id}`, 'gov.rfi.create', 'Rfi', r.id, { refNo });
        return r;
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
        if (b.refNo) throw new ConflictException(`${b.refNo} already exists`);
      }
    }
    throw new ConflictException('Could not pick an RFI number, try again');
  }

  @Patch('rfis/:id')
  @GovCan('data.manage')
  async updateRfi(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(rfiUpdate)) b: z.infer<typeof rfiUpdate>) {
    await this.mustRfi(id);
    const r = await this.prisma.rfi.update({ where: { id }, data: b });
    await this.audit.record(`user:${u.id}`, 'gov.rfi.update', 'Rfi', id, { fields: Object.keys(b) });
    return r;
  }

  @Post('rfis/:id/answer')
  @GovCan('data.manage')
  async answerRfi(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(rfiAnswer)) b: z.infer<typeof rfiAnswer>) {
    const prev = await this.mustRfi(id);
    if (prev.status === 'CLOSED') throw new BadRequestException('This RFI is closed');
    const r = await this.prisma.rfi.update({ where: { id }, data: { answer: b.answer, status: 'ANSWERED' } });
    await this.audit.record(`user:${u.id}`, 'gov.rfi.answer', 'Rfi', id, { refNo: r.refNo });
    return r;
  }

  @Post('rfis/:id/close')
  @GovCan('data.manage')
  async closeRfi(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.mustRfi(id);
    const r = await this.prisma.rfi.update({ where: { id }, data: { status: 'CLOSED' } });
    await this.audit.record(`user:${u.id}`, 'gov.rfi.close', 'Rfi', id, { refNo: r.refNo });
    return r;
  }

  private async mustRfi(id: string) {
    const r = await this.prisma.rfi.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('RFI not found');
    return r;
  }

  // ------------------------------------------------------------ Investor Data Hub

  @Get('datahub')
  @GovCan('visits.view')
  async dataHub() {
    const [sections, gaps] = await Promise.all([
      this.prisma.dataHubSection.findMany({ orderBy: { title: 'asc' } }),
      this.prisma.dataGap.findMany({ orderBy: { createdAt: 'asc' } }),
    ]);
    return { sections, gaps };
  }

  @Post('datahub/sections')
  @GovCan('data.manage')
  async createSection(@CurrentUser() u: AuthUser, @Body(new ZodPipe(sectionBody)) b: z.infer<typeof sectionBody>) {
    const s = await this.prisma.dataHubSection.create({ data: b });
    await this.audit.record(`user:${u.id}`, 'gov.datahub.section.create', 'DataHubSection', s.id, { title: s.title });
    return s;
  }

  @Patch('datahub/sections/:id')
  @GovCan('data.manage')
  async updateSection(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(sectionPatch)) b: z.infer<typeof sectionPatch>) {
    if (!await this.prisma.dataHubSection.findUnique({ where: { id } })) throw new NotFoundException('Section not found');
    const s = await this.prisma.dataHubSection.update({ where: { id }, data: b });
    await this.audit.record(`user:${u.id}`, 'gov.datahub.section.update', 'DataHubSection', id, { fields: Object.keys(b) });
    return s;
  }

  @Delete('datahub/sections/:id')
  @GovCan('data.manage')
  async deleteSection(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const r = await this.prisma.dataHubSection.deleteMany({ where: { id } });
    if (!r.count) throw new NotFoundException('Section not found');
    await this.audit.record(`user:${u.id}`, 'gov.datahub.section.delete', 'DataHubSection', id);
    return { ok: true };
  }

  @Post('datahub/gaps')
  @GovCan('data.manage')
  async createGap(@CurrentUser() u: AuthUser, @Body(new ZodPipe(gapBody)) b: z.infer<typeof gapBody>) {
    const g = await this.prisma.dataGap.create({ data: b });
    await this.audit.record(`user:${u.id}`, 'gov.datahub.gap.create', 'DataGap', g.id, { need: g.need });
    return g;
  }

  @Patch('datahub/gaps/:id')
  @GovCan('data.manage')
  async updateGap(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(gapPatch)) b: z.infer<typeof gapPatch>) {
    if (!await this.prisma.dataGap.findUnique({ where: { id } })) throw new NotFoundException('Gap not found');
    const g = await this.prisma.dataGap.update({ where: { id }, data: b });
    await this.audit.record(`user:${u.id}`, 'gov.datahub.gap.update', 'DataGap', id, { fields: Object.keys(b) });
    return g;
  }

  @Delete('datahub/gaps/:id')
  @GovCan('data.manage')
  async deleteGap(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const r = await this.prisma.dataGap.deleteMany({ where: { id } });
    if (!r.count) throw new NotFoundException('Gap not found');
    await this.audit.record(`user:${u.id}`, 'gov.datahub.gap.delete', 'DataGap', id);
    return { ok: true };
  }

  // ------------------------------------------------------------ Feedback

  /** NPS and response rate from visitor surveys, survey comments, and feedback from institutions. */
  @Get('feedback')
  @GovCan('feedback.view')
  async feedback(@CurrentUser() u: AuthUser) {
    const surveys = await this.prisma.visitSurvey.findMany({ where: { visit: visitScope(u) },
      select: { id: true, nps: true, comment: true, respondedAt: true, visitId: true, delegate: { select: { name: true, organization: true } },
        visit: { select: { id: true, refNo: true, company: true, startDate: true, endDate: true, status: true } } } });
    const answered = surveys.filter((s) => s.respondedAt && s.nps != null);
    const byVisit = new Map<string, { visit: (typeof surveys)[number]['visit']; sent: number; scores: number[] }>();
    for (const s of surveys) {
      const v = byVisit.get(s.visitId) ?? { visit: s.visit, sent: 0, scores: [] };
      v.sent++;
      if (s.respondedAt && s.nps != null) v.scores.push(s.nps);
      byVisit.set(s.visitId, v);
    }
    const orgFilter: Prisma.InstitutionFeedbackWhereInput = govCan(u, 'visits.viewAll') ? {} : { orgId: u.gov?.orgId ?? '-' };
    const inst = await this.prisma.institutionFeedback.findMany({ where: orgFilter, orderBy: { createdAt: 'desc' }, take: 100,
      include: { visit: { select: { id: true, refNo: true, company: true } } } });
    const [orgs, authors] = await Promise.all([
      this.prisma.organization.findMany({ where: { id: { in: [...new Set(inst.map((f) => f.orgId))] } }, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set(inst.map((f) => f.authorId))] } }, select: { id: true, displayName: true } }),
    ]);
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    const authorName = new Map(authors.map((a) => [a.id, a.displayName]));
    return {
      nps: npsOf(answered.map((s) => s.nps!)),
      answered: answered.length,
      sent: surveys.length,
      responseRate: surveys.length ? Math.round((answered.length / surveys.length) * 100) : null,
      promoters: answered.filter((s) => s.nps! >= 9).length,
      passives: answered.filter((s) => s.nps! >= 7 && s.nps! <= 8).length,
      detractors: answered.filter((s) => s.nps! <= 6).length,
      visits: [...byVisit.values()].map((v) => ({ ...v.visit, sent: v.sent, answered: v.scores.length, nps: npsOf(v.scores) }))
        .sort((a, b) => b.startDate.getTime() - a.startDate.getTime()),
      comments: answered.filter((s) => s.comment).sort((a, b) => b.respondedAt!.getTime() - a.respondedAt!.getTime()).slice(0, 30)
        .map((s) => ({ id: s.id, nps: s.nps, comment: s.comment, respondedAt: s.respondedAt, company: s.visit.company, visitId: s.visit.id,
          author: s.delegate ? [s.delegate.name, s.delegate.organization].filter(Boolean).join(' · ') : null })),
      institutions: inst.map((f) => ({ id: f.id, note: f.note, createdAt: f.createdAt, org: { id: f.orgId, name: orgName.get(f.orgId) ?? null },
        author: authorName.get(f.authorId) ?? null, visit: f.visit })),
    };
  }

  @Post('feedback/institution')
  @GovCan('visits.view')
  async addInstitutionFeedback(@CurrentUser() u: AuthUser, @Body(new ZodPipe(institutionFeedback)) b: z.infer<typeof institutionFeedback>) {
    const orgId = u.gov?.orgId ?? b.orgId;
    if (!orgId) throw new BadRequestException('Choose the institution this feedback is from');
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { kind: true } });
    if (org?.kind !== 'GOVERNMENT_AGENCY') throw new BadRequestException('Feedback must come from an institution');
    if (b.visitId && !await this.prisma.visit.findFirst({ where: { id: b.visitId, ...visitScope(u) }, select: { id: true } })) throw new NotFoundException('Visit not found');
    const f = await this.prisma.institutionFeedback.create({ data: { orgId, visitId: b.visitId ?? null, authorId: u.id, note: b.note } });
    await this.audit.record(`user:${u.id}`, 'gov.feedback.institution', 'InstitutionFeedback', f.id, { orgId, visitId: b.visitId ?? null });
    return f;
  }

  // ------------------------------------------------------------ Issues register

  @Get('issues')
  @GovCan('visits.view')
  issues() {
    return this.prisma.dataIssue.findMany({ orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 300 });
  }

  @Post('issues')
  @GovCan('visits.view')
  async createIssue(@CurrentUser() u: AuthUser, @Body(new ZodPipe(issueBody)) b: z.infer<typeof issueBody>) {
    const i = await this.prisma.dataIssue.create({ data: { ...b, reportedById: u.id, reportedBy: u.displayName } });
    await this.audit.record(`user:${u.id}`, 'gov.issue.create', 'DataIssue', i.id, { title: i.title });
    return i;
  }

  @Patch('issues/:id')
  @GovCan('data.manage')
  async issueStatus(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(issueStatus)) b: z.infer<typeof issueStatus>) {
    if (!await this.prisma.dataIssue.findUnique({ where: { id } })) throw new NotFoundException('Issue not found');
    const i = await this.prisma.dataIssue.update({ where: { id }, data: { status: b.status } });
    await this.audit.record(`user:${u.id}`, 'gov.issue.status', 'DataIssue', id, { status: b.status });
    return i;
  }
}
