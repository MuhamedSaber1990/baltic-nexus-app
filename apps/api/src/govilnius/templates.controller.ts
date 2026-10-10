import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, type AuthUser } from '../common/auth.js';
import { GovCan } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';

export const VISIT_SECTORS = ['FINTECH', 'LIFESCI', 'GBS', 'VC', 'OTHER'] as const;
export const AGENDA_KINDS = ['MEETING', 'ACTIVITY', 'FLIGHT', 'HOTEL', 'TRANSPORT', 'MEAL'] as const;

const templateItem = z.object({
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM'),
  title: z.string().trim().min(1).max(200),
  kind: z.enum(AGENDA_KINDS),
  owner: z.string().trim().max(120).optional(),
}).strict();

const templateDay = z.object({
  day: z.number().int().min(1).max(14),
  items: z.array(templateItem).min(1).max(40),
}).strict();

/** Template days: numbered from 1, each number once, each day with at least one item. */
export const templateDays = z.array(templateDay).min(1).max(14).superRefine((days, ctx) => {
  const seen = new Set<number>();
  for (const [i, d] of days.entries()) {
    if (seen.has(d.day)) ctx.addIssue({ code: 'custom', path: [i, 'day'], message: `Day ${d.day} appears twice` });
    seen.add(d.day);
  }
}).transform((days) => [...days].sort((a, b) => a.day - b.day).map((d) => ({ ...d, items: [...d.items].sort((a, b) => a.startTime.localeCompare(b.startTime)) })));
export type TemplateDays = z.infer<typeof templateDays>;

const create = z.object({
  name: z.string().trim().min(2).max(160),
  sector: z.enum(VISIT_SECTORS),
  days: templateDays,
}).strict();
const update = create.partial().strict();
const listQuery = z.object({ sector: z.enum(VISIT_SECTORS).optional() });

/** Agenda templates: everyone with a level who can see visits may read them; staff manage them. */
@Controller('govilnius/templates')
export class GovTemplatesController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get()
  @GovCan('visits.view')
  list(@Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    return this.prisma.agendaTemplate.findMany({ where: q.sector ? { sector: q.sector } : {}, orderBy: [{ sector: 'asc' }, { name: 'asc' }] });
  }

  @Get(':id')
  @GovCan('visits.view')
  async get(@Param('id') id: string) {
    const t = await this.prisma.agendaTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Template not found');
    return t;
  }

  @Post()
  @GovCan('templates.manage')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(create)) b: z.infer<typeof create>) {
    const t = await this.prisma.agendaTemplate.create({ data: { ...b, createdById: u.id } });
    await this.audit.record(`user:${u.id}`, 'gov.template.create', 'AgendaTemplate', t.id, { name: t.name });
    return t;
  }

  @Patch(':id')
  @GovCan('templates.manage')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(update)) b: z.infer<typeof update>) {
    await this.get(id);
    if (!Object.keys(b).length) throw new BadRequestException('Nothing to change');
    const t = await this.prisma.agendaTemplate.update({ where: { id }, data: b });
    await this.audit.record(`user:${u.id}`, 'gov.template.update', 'AgendaTemplate', id, { fields: Object.keys(b) });
    return t;
  }

  @Delete(':id')
  @GovCan('templates.manage')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const t = await this.get(id);
    await this.prisma.agendaTemplate.delete({ where: { id } });
    await this.audit.record(`user:${u.id}`, 'gov.template.delete', 'AgendaTemplate', id, { name: t.name });
    return { ok: true };
  }
}
