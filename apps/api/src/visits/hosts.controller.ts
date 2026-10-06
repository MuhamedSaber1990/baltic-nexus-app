import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { AuditService } from '../common/audit.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, RequireUser, type AuthUser } from '../common/auth.js';
import { config } from '../config.js';

const member = z.object({ email: z.email().transform((e) => e.toLowerCase()), role: z.enum(['COORDINATOR', 'HOST_ADMIN']).default('COORDINATOR') });

/** Turns pending coordinator invitations into memberships when an invited email signs in verified. */
@Injectable()
export class HostInvites {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  async attach(userId: string, email: string) {
    const pending = await this.prisma.hostInvite.findMany({ where: { email: email.toLowerCase(), acceptedAt: null } });
    for (const inv of pending) {
      await this.prisma.$transaction([
        this.prisma.hostMembership.upsert({ where: { hostOrganizationId_userId: { hostOrganizationId: inv.hostOrganizationId, userId } },
          update: { status: 'ACTIVE', role: inv.role }, create: { hostOrganizationId: inv.hostOrganizationId, userId, role: inv.role } }),
        this.prisma.hostInvite.update({ where: { id: inv.id }, data: { acceptedAt: new Date() } }),
      ]);
      await this.audit.record(`user:${userId}`, 'host.join', 'HostOrganization', inv.hostOrganizationId);
    }
    return pending.length;
  }
}

/** Coordinators of a host organization, managed by platform admins and the host's own admins. */
@Controller('hosts')
@UseGuards(RequireUser)
export class HostsController {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly audit: AuditService) {}

  private async canManage(u: AuthUser, hostId: string) {
    if (u.platformRole === 'ADMIN') return;
    const m = await this.prisma.hostMembership.findFirst({ where: { hostOrganizationId: hostId, userId: u.id, status: 'ACTIVE', role: 'HOST_ADMIN' } });
    if (!m) throw new ForbiddenException('Only platform admins and host admins can manage coordinators.');
  }

  @Get('manage')
  async list(@CurrentUser() u: AuthUser) {
    const where = u.platformRole === 'ADMIN' ? {} : { memberships: { some: { userId: u.id, status: 'ACTIVE' as const, role: 'HOST_ADMIN' as const } } };
    const hosts = await this.prisma.hostOrganization.findMany({ where, orderBy: { name: 'asc' }, include: {
      memberships: { where: { status: 'ACTIVE' }, include: { user: { select: { displayName: true, email: true } } } },
      invites: { where: { acceptedAt: null }, orderBy: { createdAt: 'desc' } } } });
    return hosts.map((h) => ({ id: h.id, name: h.name, status: h.status,
      members: h.memberships.map((m) => ({ id: m.id, role: m.role, name: m.user.displayName, email: m.user.email, isMe: m.userId === u.id })),
      invites: h.invites.map((i) => ({ id: i.id, email: i.email, role: i.role, createdAt: i.createdAt })) }));
  }

  @Post()
  @UseGuards(RequireAdmin)
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ name: z.string().min(2).max(120) }))) b: { name: string }) {
    const h = await this.prisma.hostOrganization.create({ data: { name: b.name } });
    await this.audit.record(`user:${u.id}`, 'host.create', 'HostOrganization', h.id);
    return h;
  }

  /** Adds an existing verified user right away; otherwise stores an invitation that is applied at their first sign-in. */
  @Post(':id/members')
  async add(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(member)) b: z.infer<typeof member>) {
    await this.canManage(u, id);
    const host = await this.prisma.hostOrganization.findUnique({ where: { id } });
    if (!host) throw new NotFoundException();
    const user = await this.prisma.user.findFirst({ where: { email: { equals: b.email, mode: 'insensitive' }, emailVerifiedAt: { not: null }, status: { not: 'SUSPENDED' }, authProvider: { not: 'DEMO' } } });
    if (user) {
      await this.prisma.hostMembership.upsert({ where: { hostOrganizationId_userId: { hostOrganizationId: id, userId: user.id } },
        update: { status: 'ACTIVE', role: b.role }, create: { hostOrganizationId: id, userId: user.id, role: b.role } });
    } else {
      await this.prisma.hostInvite.upsert({ where: { hostOrganizationId_email: { hostOrganizationId: id, email: b.email } },
        update: { role: b.role, acceptedAt: null, invitedByUserId: u.id }, create: { hostOrganizationId: id, email: b.email, role: b.role, invitedByUserId: u.id } });
    }
    await this.mail.send({ key: `host-member:${id}:${b.email}:${Date.now()}`, type: 'visits.coordinator_added', to: b.email,
      subject: `You can now plan visits for ${host.name} on Baltic Nexus`,
      text: `Hello,\n\n${u.displayName} added you as a ${b.role === 'HOST_ADMIN' ? 'host admin' : 'visit coordinator'} for ${host.name}.\n\nSign in with this email address (Google or Microsoft) at ${config().WEB_ORIGIN}/login and open Visits.\n` });
    await this.audit.record(`user:${u.id}`, user ? 'host.add_member' : 'host.invite', 'HostOrganization', id, { role: b.role });
    return { added: !!user, invited: !user };
  }

  @Post(':id/members/:memberId/remove')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('memberId') memberId: string) {
    await this.canManage(u, id);
    const m = await this.prisma.hostMembership.findFirst({ where: { id: memberId, hostOrganizationId: id } });
    if (!m) throw new NotFoundException();
    if (m.userId === u.id) throw new BadRequestException('You cannot remove yourself.');
    await this.prisma.hostMembership.update({ where: { id: memberId }, data: { status: 'REMOVED' } });
    await this.audit.record(`user:${u.id}`, 'host.remove_member', 'HostOrganization', id);
    return { ok: true };
  }

  @Post(':id/invites/:inviteId/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('inviteId') inviteId: string) {
    await this.canManage(u, id);
    await this.prisma.hostInvite.deleteMany({ where: { id: inviteId, hostOrganizationId: id, acceptedAt: null } });
    return { ok: true };
  }
}
