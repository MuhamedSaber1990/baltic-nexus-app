import { Body, ConflictException, Controller, Get, Module, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser, type AuthedRequest } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { SESSION_COOKIE, SessionService } from '../auth/session.service.js';
import { AuthModule } from '../auth/auth.module.js';

/** Data-subject rights for signed-in users: download everything about me, and delete my account. */
@Controller('me')
@UseGuards(RequireUser)
export class AccountController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly sessions: SessionService) {}

  @Get('export')
  async export(@CurrentUser() u: AuthUser, @Res() res: Response) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: {
      id: true, email: true, accountType: true, onboardedAt: true, passwordSetAt: true, profile: true, applications: true, emailVerifiedAt: true, displayName: true, platformRole: true, status: true, createdAt: true,
      interestProfile: true, eventSaves: { select: { eventId: true, createdAt: true, event: { select: { title: true, startsAt: true } } } },
      submittedEvents: { select: { id: true, title: true, startsAt: true, status: true, createdAt: true } },
      startupProfiles: { include: { opportunities: true, decks: { select: { originalFilename: true, version: true, uploadedAt: true, replacedAt: true } } } },
      memberships: { include: { firm: { select: { name: true, investorType: true } } } },
      sentRequests: { select: { id: true, status: true, note: true, createdAt: true, respondedAt: true } },
    } });
    const [reports, sessions, audit] = await Promise.all([
      this.prisma.eventReport.findMany({ where: { reporterUserId: u.id }, select: { eventId: true, reason: true, message: true, createdAt: true } }),
      this.prisma.session.count({ where: { userId: u.id } }),
      this.prisma.auditEvent.findMany({ where: { actor: `user:${u.id}` }, select: { action: true, recordType: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 500 }),
    ]);
    await this.audit.record(`user:${u.id}`, 'account.export', 'User', u.id);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="baltic-nexus-my-data-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify({ exportedAt: new Date(), user, eventReports: reports, activeSessions: sessions, recentActions: audit }, null, 2));
  }

  /**
   * Deletes the account by anonymizing it. Records others depend on (requests, audit history) keep a
   * pointer to an anonymous user. Startup profiles must be transferred or removed first so nobody loses data.
   */
  @Post('delete')
  async delete(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ confirm: z.literal('DELETE') }))) _b: { confirm: 'DELETE' }, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    const owned = await this.prisma.startupProfile.count({ where: { ownerUserId: u.id, visibilityStatus: { not: 'REMOVED' } } });
    if (owned) throw new ConflictException('Transfer or remove your startup profiles before deleting your account.');
    const anonymous = `deleted-${u.id}`;
    await this.prisma.$transaction([
      this.prisma.session.deleteMany({ where: { userId: u.id } }),
      this.prisma.profile.deleteMany({ where: { userId: u.id } }),
      this.prisma.roleApplication.deleteMany({ where: { userId: u.id } }),
      this.prisma.otpCode.deleteMany({ where: { email: u.email } }),
      // Networking: messages lose their text, and attendance, bookmarks, notifications and open connections go.
      this.prisma.message.updateMany({ where: { senderId: u.id }, data: { body: '', deletedAt: new Date() } }),
      this.prisma.messageAttachment.deleteMany({ where: { message: { senderId: u.id } } }),
      this.prisma.connection.updateMany({ where: { OR: [{ requesterId: u.id }, { addresseeId: u.id }], status: { in: ['PENDING', 'ACCEPTED'] } }, data: { status: 'WITHDRAWN', respondedAt: new Date() } }),
      this.prisma.eventAttendance.deleteMany({ where: { userId: u.id } }),
      this.prisma.personBookmark.deleteMany({ where: { OR: [{ ownerId: u.id }, { targetUserId: u.id }] } }),
      this.prisma.notification.deleteMany({ where: { userId: u.id } }),
      this.prisma.businessMembership.updateMany({ where: { userId: u.id, status: { in: ['REQUESTED', 'ACTIVE'] } }, data: { status: 'REMOVED', decidedAt: new Date() } }),
      this.prisma.eventInterestProfile.deleteMany({ where: { userId: u.id } }),
      this.prisma.eventSave.deleteMany({ where: { userId: u.id } }),
      this.prisma.investorMembership.updateMany({ where: { userId: u.id, status: { not: 'REMOVED' } }, data: { status: 'REMOVED', removedAt: new Date() } }),
      this.prisma.eventReport.updateMany({ where: { reporterUserId: u.id }, data: { reporterEmail: null } }),
      this.prisma.user.update({ where: { id: u.id }, data: { email: `${anonymous}@invalid`, displayName: 'Deleted user', emailVerifiedAt: null, passwordHash: null, passwordSetAt: null, accountType: 'GENERAL', platformRole: 'USER', status: 'SUSPENDED' } }),
    ]);
    await this.audit.record(`user:${u.id}`, 'account.delete', 'User', u.id);
    await this.sessions.destroy(req.cookies?.[SESSION_COOKIE], res);
    return { ok: true };
  }
}

@Module({ imports: [AuthModule], controllers: [AccountController] })
export class AccountModule {}
