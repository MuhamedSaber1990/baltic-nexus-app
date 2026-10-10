import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { Can, can } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { config } from '../config.js';

export const SIZE_BUCKETS = ['1-10', '11-50', '51-200', '201-1000', '1000+'] as const;
export const REVENUE_BUCKETS = ['<1M', '1-10M', '10-50M', '50M+', 'undisclosed'] as const;

const pageFields = z.object({
  kind: z.enum(['BUSINESS', 'STARTUP', 'INVESTOR_FIRM', 'GOVERNMENT_AGENCY', 'STARTUP_HUB']),
  name: z.string().trim().min(2).max(120),
  website: z.string().trim().url().max(300).nullable().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  industry: z.string().trim().max(80).nullable().optional(),
  sizeBucket: z.enum(SIZE_BUCKETS).nullable().optional(),
  revenueBucket: z.enum(REVENUE_BUCKETS).nullable().optional(),
  city: z.string().trim().max(80).nullable().optional(),
  country: z.string().trim().max(80).nullable().optional(),
});
const join = z.object({ title: z.string().trim().max(100).optional(), message: z.string().trim().max(500).optional() });
const memberAction = z.enum(['approve', 'decline', 'remove', 'make-admin', 'make-member']);

const slugify = (name: string) => name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'page';

/** Business Pages: companies, startups and investment firms that people link their profiles to. */
@Controller('pages')
@UseGuards(RequireUser)
export class PagesController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService) {}

  /** Search pages by name, kind and industry. */
  @Get()
  @Can('pages.search')
  async search(@Query('q') q = '', @Query('kind') kind?: string, @Query('industry') industry?: string) {
    const term = q.trim().slice(0, 80);
    const pages = await this.prisma.organization.findMany({
      where: { status: 'ACTIVE', ...(['BUSINESS', 'STARTUP', 'INVESTOR_FIRM', 'GOVERNMENT_AGENCY', 'STARTUP_HUB'].includes(kind ?? '') ? { kind: kind as 'BUSINESS' } : {}),
        ...(industry ? { industry: { equals: industry, mode: 'insensitive' } } : {}),
        ...(term ? { OR: [{ name: { contains: term, mode: 'insensitive' } }, { description: { contains: term, mode: 'insensitive' } }, { industry: { contains: term, mode: 'insensitive' } }] } : {}) },
      orderBy: { name: 'asc' }, take: 100,
      include: { _count: { select: { members: { where: { status: 'ACTIVE' } } } } },
    });
    return pages.map(({ _count, ...p }) => ({ ...p, memberCount: _count.members }));
  }

  /** Pages the signed-in person belongs to or has asked to join. */
  @Get('mine')
  mine(@CurrentUser() u: AuthUser) {
    return this.prisma.organizationMember.findMany({ where: { userId: u.id, status: { in: ['REQUESTED', 'ACTIVE'] } }, orderBy: { requestedAt: 'asc' },
      include: { page: { select: { id: true, slug: true, name: true, kind: true, status: true } } } });
  }

  @Get(':slug')
  async view(@CurrentUser() u: AuthUser, @Param('slug') slug: string) {
    const page = await this.prisma.organization.findUnique({ where: { slug }, include: { members: { where: { status: { in: ['ACTIVE', 'REQUESTED'] } }, orderBy: { requestedAt: 'asc' },
      include: { user: { select: { id: true, displayName: true, accountType: true, profile: { select: { headline: true } } } } } } } });
    const manager = page ? await this.canManage(u, page.id) : false;
    if (!page || (page.status !== 'ACTIVE' && !manager)) throw new NotFoundException('This page does not exist or is suspended.');
    const mine = page.members.find((m) => m.userId === u.id);
    return {
      ...page,
      members: page.members.filter((m) => m.status === 'ACTIVE' || manager).map((m) => ({ id: m.id, userId: m.userId, name: m.user.displayName, headline: m.user.profile?.headline ?? null,
        accountType: m.user.accountType, role: m.role, status: m.status, title: m.title, ...(manager ? { message: m.message, requestedAt: m.requestedAt } : {}) })),
      myMembership: mine ? { id: mine.id, role: mine.role, status: mine.status } : null,
      canManage: manager,
    };
  }

  /** Creates a page; the creator becomes its first admin. */
  @Post()
  @Can('pages.create')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(pageFields)) b: z.infer<typeof pageFields>) {
    const base = slugify(b.name);
    let slug = base;
    for (let i = 2; await this.prisma.organization.findUnique({ where: { slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
    const page = await this.prisma.$transaction(async (tx) => {
      const p = await tx.organization.create({ data: { ...b, slug, createdById: u.id } });
      await tx.organizationMember.create({ data: { pageId: p.id, userId: u.id, role: 'ADMIN', status: 'ACTIVE', decidedAt: new Date(), decidedById: u.id } });
      await this.audit.record(`user:${u.id}`, 'page.create', 'BusinessPage', p.id, { kind: b.kind }, tx);
      return p;
    });
    return page;
  }

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(pageFields.partial())) b: Partial<z.infer<typeof pageFields>>) {
    await this.requireManager(u, id);
    const page = await this.prisma.organization.update({ where: { id }, data: b });
    await this.audit.record(`user:${u.id}`, 'page.edit', 'BusinessPage', id, { fields: Object.keys(b) });
    return page;
  }

  /** Asks to link one's profile to a page. The page's admins approve. */
  @Post(':id/join')
  async join(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(join)) b: z.infer<typeof join>) {
    if (!u.onboarded) throw new ForbiddenException('Finish setting up your account first.');
    const page = await this.prisma.organization.findFirst({ where: { id, status: 'ACTIVE' }, include: { members: { where: { status: 'ACTIVE', role: 'ADMIN' }, include: { user: { select: { email: true } } } } } });
    if (!page) throw new NotFoundException('This page does not exist or is suspended.');
    try {
      const m = await this.prisma.organizationMember.create({ data: { pageId: id, userId: u.id, title: b.title, message: b.message } });
      for (const a of page.members) {
        await this.mail.send({ key: `page-request:${m.id}:${a.user.email}`, type: 'page.join_request', to: a.user.email, subject: `${u.displayName} asked to join ${page.name} on Baltic Nexus`,
          text: `${u.displayName}${b.title ? ` (${b.title})` : ''} asked to link their profile to ${page.name}.${b.message ? `\n\nMessage: ${b.message}` : ''}\n\nApprove or decline: ${config().WEB_ORIGIN}/pages/${page.slug}/manage\n` });
      }
      return { id: m.id, status: m.status };
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You already belong to this page or have asked to join it.');
      throw e;
    }
  }

  /** Approve, decline or remove a member, or change their role. A page always keeps at least one admin. */
  @Post(':id/members/:memberId/:action')
  async member(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('memberId') memberId: string, @Param('action', new ZodPipe(memberAction)) action: z.infer<typeof memberAction>) {
    await this.requireManager(u, id);
    const m = await this.prisma.organizationMember.findFirst({ where: { id: memberId, pageId: id }, include: { user: { select: { email: true, displayName: true } }, page: { select: { name: true, slug: true } } } });
    if (!m) throw new NotFoundException();
    const now = { decidedById: u.id, decidedAt: new Date() };
    if (action === 'approve' || action === 'decline') {
      if (m.status !== 'REQUESTED') throw new BadRequestException('This request was already answered.');
      await this.prisma.organizationMember.update({ where: { id: m.id }, data: { status: action === 'approve' ? 'ACTIVE' : 'DECLINED', ...now } });
      await this.mail.send({ key: `page-decision:${m.id}`, type: 'page.join_decision', to: m.user.email,
        subject: action === 'approve' ? `You're now linked to ${m.page.name} on Baltic Nexus` : `Your request to join ${m.page.name}`,
        text: action === 'approve' ? `Hello ${m.user.displayName},\n\nYour profile is now linked to ${m.page.name}: ${config().WEB_ORIGIN}/pages/${m.page.slug}\n`
          : `Hello ${m.user.displayName},\n\nThe admins of ${m.page.name} declined your request to link your profile to the page.\n` });
    } else {
      if (m.status !== 'ACTIVE') throw new BadRequestException('Only current members can be changed.');
      const losesAdmin = m.role === 'ADMIN' && (action === 'remove' || action === 'make-member');
      if (losesAdmin) await this.requireAnotherAdmin(id, m.id);
      await this.prisma.organizationMember.update({ where: { id: m.id }, data: action === 'remove' ? { status: 'REMOVED', ...now } : { role: action === 'make-admin' ? 'ADMIN' : 'MEMBER' } });
    }
    await this.audit.record(`user:${u.id}`, `page.member_${action.replace('-', '_')}`, 'BusinessMembership', m.id, { pageId: id });
    return { ok: true };
  }

  /** Leave a page (or withdraw a request). The last admin must hand over first. */
  @Post(':id/leave')
  async leave(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.prisma.organizationMember.findFirst({ where: { pageId: id, userId: u.id, status: { in: ['REQUESTED', 'ACTIVE'] } } });
    if (!m) throw new NotFoundException('You are not on this page.');
    if (m.status === 'ACTIVE' && m.role === 'ADMIN') await this.requireAnotherAdmin(id, m.id);
    await this.prisma.organizationMember.update({ where: { id: m.id }, data: { status: 'REMOVED', decidedAt: new Date(), decidedById: u.id } });
    return { ok: true };
  }

  private async canManage(u: AuthUser, pageId: string) {
    if (can(u, 'admin')) return true;
    return !!(await this.prisma.organizationMember.findFirst({ where: { pageId, userId: u.id, status: 'ACTIVE', role: 'ADMIN' }, select: { id: true } }));
  }

  private async requireManager(u: AuthUser, pageId: string) {
    if (!(await this.prisma.organization.findUnique({ where: { id: pageId }, select: { id: true } }))) throw new NotFoundException();
    if (!(await this.canManage(u, pageId))) throw new ForbiddenException('Only this page’s admins can do this.');
  }

  private async requireAnotherAdmin(pageId: string, exceptMembershipId: string) {
    const others = await this.prisma.organizationMember.count({ where: { pageId, status: 'ACTIVE', role: 'ADMIN', id: { not: exceptMembershipId } } });
    if (!others) throw new BadRequestException('A page needs at least one admin. Make someone else an admin first.');
  }
}
