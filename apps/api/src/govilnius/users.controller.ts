import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, type AuthUser, type GovLevel } from '../common/auth.js';
import { GOV_ACTIONS, GOV_CAN, GovCan, govLevel } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';

export const GOV_LEVELS = ['LEAD', 'MEMBER', 'PARTNER', 'REGIONAL', 'IT_ADMIN'] as const satisfies readonly GovLevel[];

export const slugify = (name: string) => name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'institution';

/** The prototype's role matrix, derived from GOV_CAN: yes, partial or no for viewing, editing, approving and administration. */
export function roleMatrix() {
  return GOV_LEVELS.map((level) => {
    const has = (a: (typeof GOV_ACTIONS)[number]) => GOV_CAN[level].has(a);
    return {
      level,
      view: has('visits.viewAll') ? 'yes' : has('visits.view') ? 'partial' : 'no',
      edit: has('visits.edit') ? 'yes' : has('agenda.edit') || has('agenda.propose') ? 'partial' : 'no',
      approve: has('agenda.approve') ? 'yes' : 'no',
      admin: has('users.manage') ? 'yes' : 'no',
      actions: GOV_ACTIONS.filter(has),
    };
  });
}

/** Only Leads and platform admins may hand out, change or take away the Lead level. */
const mayTouchLead = (u: AuthUser) => u.platformRole === 'ADMIN' || govLevel(u) === 'LEAD';

const grant = z.object({
  email: z.string().trim().toLowerCase().email(),
  level: z.enum(GOV_LEVELS),
  orgId: z.string().uuid(),
}).strict();
const change = z.object({ level: z.enum(GOV_LEVELS).optional(), orgId: z.string().uuid().optional() }).strict();
const institution = z.object({ name: z.string().trim().min(2).max(160), city: z.string().trim().max(80).optional() }).strict();

/** Staff levels, institutions, the audit log and the role matrix of the Go Vilnius visit manager. */
@Controller('govilnius')
export class GovUsersController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('users')
  @GovCan('users.manage')
  async users() {
    const rows = await this.prisma.govAccess.findMany({ orderBy: { createdAt: 'asc' },
      include: { user: { select: { id: true, displayName: true, email: true, status: true } }, org: { select: { id: true, name: true } } } });
    return rows.map((r) => ({ userId: r.userId, name: r.user.displayName, email: r.user.email, status: r.user.status, level: r.level, institution: r.org, since: r.createdAt }));
  }

  @Post('users')
  @GovCan('users.manage')
  async grant(@CurrentUser() u: AuthUser, @Body(new ZodPipe(grant)) b: z.infer<typeof grant>) {
    if (b.level === 'LEAD' && !mayTouchLead(u)) throw new ForbiddenException('Only a Lead or a platform admin can grant the Lead level');
    const target = await this.prisma.user.findUnique({ where: { email: b.email }, select: { id: true, displayName: true } });
    if (!target) throw new NotFoundException('No account uses this email. Ask the person to sign up first.');
    await this.mustInstitution(b.orgId);
    if (await this.prisma.govAccess.findUnique({ where: { userId: target.id } })) throw new ConflictException('This person already has a level; change it instead');
    await this.prisma.govAccess.create({ data: { userId: target.id, level: b.level, orgId: b.orgId, grantedBy: u.id } });
    await this.audit.record(`user:${u.id}`, 'gov.user.grant', 'User', target.id, { level: b.level, orgId: b.orgId, name: target.displayName });
    return { ok: true, userId: target.id };
  }

  @Patch('users/:userId')
  @GovCan('users.manage')
  async change(@CurrentUser() u: AuthUser, @Param('userId') userId: string, @Body(new ZodPipe(change)) b: z.infer<typeof change>) {
    const cur = await this.mustAccess(userId);
    if (!b.level && !b.orgId) throw new BadRequestException('Nothing to change');
    if (b.level && b.level !== cur.level && userId === u.id) throw new ForbiddenException('You cannot change your own level');
    if ((b.level === 'LEAD' || (cur.level === 'LEAD' && !!b.level)) && !mayTouchLead(u)) throw new ForbiddenException('Only a Lead or a platform admin can grant or change the Lead level');
    if (b.orgId) await this.mustInstitution(b.orgId);
    await this.prisma.govAccess.update({ where: { userId }, data: { level: b.level, orgId: b.orgId } });
    await this.audit.record(`user:${u.id}`, 'gov.user.change', 'User', userId, { from: cur.level, level: b.level ?? cur.level, orgId: b.orgId ?? cur.orgId });
    return { ok: true };
  }

  @Delete('users/:userId')
  @GovCan('users.manage')
  async remove(@CurrentUser() u: AuthUser, @Param('userId') userId: string) {
    if (userId === u.id) throw new ForbiddenException('You cannot remove your own access');
    const cur = await this.mustAccess(userId);
    if (cur.level === 'LEAD' && !mayTouchLead(u)) throw new ForbiddenException('Only a Lead or a platform admin can remove a Lead');
    await this.prisma.govAccess.delete({ where: { userId } });
    await this.audit.record(`user:${u.id}`, 'gov.user.remove', 'User', userId, { level: cur.level, orgId: cur.orgId });
    return { ok: true };
  }

  @Get('institutions')
  @GovCan()
  institutions() {
    return this.prisma.organization.findMany({ where: { kind: 'GOVERNMENT_AGENCY', status: 'ACTIVE' }, orderBy: { name: 'asc' },
      select: { id: true, name: true, slug: true, city: true, isSample: true, _count: { select: { govStaff: true } } } });
  }

  @Post('institutions')
  @GovCan('users.manage')
  async addInstitution(@CurrentUser() u: AuthUser, @Body(new ZodPipe(institution)) b: z.infer<typeof institution>) {
    const base = slugify(b.name);
    for (let i = 0; i < 20; i++) {
      const slug = i ? `${base}-${i + 1}` : base;
      if (await this.prisma.organization.findUnique({ where: { slug }, select: { id: true } })) continue;
      const org = await this.prisma.organization.create({ data: { slug, name: b.name, city: b.city ?? null, kind: 'GOVERNMENT_AGENCY', createdById: u.id, country: 'Lithuania' },
        select: { id: true, name: true, slug: true, city: true } });
      await this.audit.record(`user:${u.id}`, 'gov.institution.create', 'Organization', org.id, { name: org.name });
      return org;
    }
    throw new ConflictException('Could not pick an address for this institution');
  }

  /** The last 200 visit manager actions, newest first, with the name of whoever did them. */
  @Get('audit')
  @GovCan('users.manage')
  async auditLog() {
    const rows = await this.prisma.auditEvent.findMany({ where: { action: { startsWith: 'gov.' } }, orderBy: { createdAt: 'desc' }, take: 200 });
    const ids = [...new Set(rows.map((r) => r.actor.startsWith('user:') ? r.actor.slice(5) : null).filter((x): x is string => !!x))];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((p) => [p.id, p.displayName]));
    return rows.map((r) => ({ id: r.id, action: r.action, recordType: r.recordType, recordId: r.recordId, context: r.context, createdAt: r.createdAt,
      actor: r.actor.startsWith('user:') ? names.get(r.actor.slice(5)) ?? null : r.actor }));
  }

  @Get('roles')
  @GovCan()
  roles() {
    return { levels: roleMatrix(), actions: GOV_ACTIONS };
  }

  private async mustInstitution(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { kind: true } });
    if (!org) throw new NotFoundException('Institution not found');
    if (org.kind !== 'GOVERNMENT_AGENCY') throw new BadRequestException('Staff levels can only be tied to a government institution');
  }

  private async mustAccess(userId: string) {
    const a = await this.prisma.govAccess.findUnique({ where: { userId } });
    if (!a) throw new NotFoundException('This person has no level in the visit manager');
    return a;
  }
}
