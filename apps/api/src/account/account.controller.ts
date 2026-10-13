import { Body, Controller, Get, Module, Post, Req, Res, UseGuards } from '@nestjs/common';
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
      pageMemberships: { select: { role: true, status: true, title: true, requestedAt: true, page: { select: { name: true, slug: true } } } },
      attendance: { select: { status: true, listed: true, checkedInAt: true, createdAt: true, event: { select: { title: true, startsAt: true } } } },
      bookmarks: { select: { targetUserId: true, eventId: true, createdAt: true } },
      contactRequests: { select: { id: true, ideaId: true, status: true, note: true, createdAt: true, respondedAt: true } },
      sentConnections: { select: { addresseeId: true, status: true, note: true, origin: true, createdAt: true } },
      receivedConnections: { select: { requesterId: true, status: true, note: true, origin: true, createdAt: true } },
      messages: { where: { deletedAt: null }, select: { conversationId: true, body: true, createdAt: true, attachments: { select: { filename: true, sizeBytes: true } } } },
      organizedMeetings: { select: { inviteeId: true, startsAt: true, endsAt: true, mode: true, location: true, note: true, status: true } },
      invitedMeetings: { select: { organizerId: true, startsAt: true, endsAt: true, mode: true, location: true, note: true, status: true } },
      notifications: { select: { type: true, title: true, createdAt: true, readAt: true } },
      feedbackRequests: { select: { kind: true, eventId: true, meetingId: true, createdAt: true, respondedAt: true, rating: true, comment: true, shareWithOrganizer: true, usefulContacts: true, outcome: true } },
      conversations: { select: { conversationId: true, lastReadAt: true } },
      calendarFeed: { select: { createdAt: true, version: true } },
      govAccess: { select: { level: true, createdAt: true, org: { select: { name: true } } } },
      locale: true, verifiedInvestorAt: true,
      chatConversations: { select: { startedAt: true, status: true, messages: { select: { role: true, content: true, rating: true, createdAt: true }, orderBy: { createdAt: 'asc' } } } },
      supportTickets: { select: { subject: true, body: true, status: true, createdAt: true, resolvedAt: true } },
      ideas: { include: { documents: { select: { filename: true, version: true, uploadedAt: true, replacedAt: true } }, sections: { select: { kind: true, body: true, url: true, documentName: true, locked: true, updatedAt: true } } } },
    } });
    const [reports, sessions, audit, blocks, userReports, ideaInvites, eventInvites, emails, visits] = await Promise.all([
      this.prisma.eventReport.findMany({ where: { reporterUserId: u.id }, select: { eventId: true, reason: true, message: true, createdAt: true } }),
      this.prisma.session.count({ where: { userId: u.id } }),
      this.prisma.auditEvent.findMany({ where: { actor: `user:${u.id}` }, select: { action: true, recordType: true, createdAt: true }, orderBy: { createdAt: 'desc' }, take: 500 }),
      this.prisma.userBlock.findMany({ where: { blockerId: u.id }, select: { blockedId: true, createdAt: true } }),
      this.prisma.userReport.findMany({ where: { reporterId: u.id }, select: { targetUserId: true, reason: true, note: true, status: true, createdAt: true } }),
      this.prisma.ideaInvite.findMany({ where: { userId: u.id }, select: { ideaId: true, createdAt: true } }),
      this.prisma.eventInvite.findMany({ where: { OR: [{ email: u.email }, { userId: u.id }, { invitedById: u.id }] }, select: { eventId: true, email: true, status: true, createdAt: true, invitedById: true } }),
      // Emails we sent you: what and when, not the text (sign-in codes are already erased).
      this.prisma.emailNotification.findMany({ where: { recipient: u.email }, select: { type: true, subject: true, status: true, createdAt: true, sentAt: true }, orderBy: { createdAt: 'desc' }, take: 500 }),
      // Go Vilnius visits where this person is listed as a visitor.
      this.prisma.visitDelegate.findMany({ where: { OR: [{ userId: u.id }, { email: u.email }] }, select: { name: true, title: true, organization: true, email: true, visit: { select: { refNo: true, company: true, startDate: true, endDate: true, status: true } } } }),
    ]);
    await this.audit.record(`user:${u.id}`, 'account.export', 'User', u.id);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="baltic-nexus-my-data-${new Date().toISOString().slice(0, 10)}.json"`);
    res.send(JSON.stringify({ exportedAt: new Date(), user, eventReports: reports, userReports, blocks, ideaInvites, eventInvites, emails, visitsAsVisitor: visits, activeSessions: sessions, recentActions: audit }, null, 2));
  }

  /**
   * Deletes the account by anonymizing it. Records others depend on (connections, audit history) keep a
   * pointer to an anonymous user. Ideas are removed and their private details cleared.
   */
  @Post('delete')
  async delete(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ confirm: z.literal('DELETE') }))) _b: { confirm: 'DELETE' }, @Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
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
      this.prisma.organizationMember.updateMany({ where: { userId: u.id, status: { in: ['REQUESTED', 'ACTIVE'] } }, data: { status: 'REMOVED', decidedAt: new Date() } }),
      this.prisma.eventInterestProfile.deleteMany({ where: { userId: u.id } }),
      this.prisma.eventSave.deleteMany({ where: { userId: u.id } }),
      this.prisma.contactRequest.updateMany({ where: { idea: { authorUserId: u.id }, status: 'PENDING' }, data: { status: 'CLOSED_BY_AUTHOR', respondedAt: new Date() } }),
      this.prisma.idea.updateMany({ where: { authorUserId: u.id }, data: { status: 'REMOVED', title: 'Removed', fullDescription: 'Removed', companyName: null, website: null,
        contactEmail: 'removed@invalid', contactPhone: null, linkedinUrl: null, patentNumber: null, unlistedTokenHash: null } }),
      this.prisma.ideaDocument.deleteMany({ where: { idea: { authorUserId: u.id } } }),
      this.prisma.eventReport.updateMany({ where: { reporterUserId: u.id }, data: { reporterEmail: null } }),
      // Calendar link, blocks, invites and the daily request counter go; future meetings are cancelled.
      this.prisma.calendarFeed.deleteMany({ where: { userId: u.id } }),
      this.prisma.userBlock.deleteMany({ where: { OR: [{ blockerId: u.id }, { blockedId: u.id }] } }),
      this.prisma.ideaInvite.deleteMany({ where: { userId: u.id } }),
      this.prisma.eventInvite.deleteMany({ where: { OR: [{ email: u.email }, { userId: u.id }], status: { not: 'ACCEPTED' } } }),
      this.prisma.contactRequestDay.deleteMany({ where: { userId: u.id } }),
      this.prisma.meeting.updateMany({ where: { OR: [{ organizerId: u.id }, { inviteeId: u.id }], status: { in: ['PROPOSED', 'ACCEPTED'] }, endsAt: { gt: new Date() } }, data: { status: 'CANCELLED', cancelledById: u.id, sequence: { increment: 1 } } }),
      this.prisma.meeting.updateMany({ where: { organizerId: u.id }, data: { note: null } }),
      // The email log keeps what was sent and when, for delivery records, but not the address or the text.
      this.prisma.emailNotification.updateMany({ where: { recipient: u.email }, data: { recipient: `${anonymous}@invalid`, bodyText: '[removed: account deleted]' } }),
      // Go Vilnius: staff access ends; visit records keep the visitor's entry without the account link.
      this.prisma.govAccess.deleteMany({ where: { userId: u.id } }),
      this.prisma.visitDelegate.updateMany({ where: { userId: u.id }, data: { userId: null } }),
      this.prisma.ideaSection.updateMany({ where: { idea: { authorUserId: u.id } }, data: { body: null, url: null, documentKey: null, documentName: null } }),
      // Feedback: open requests go; answered ones keep only the rating, without the comment.
      this.prisma.feedbackRequest.deleteMany({ where: { userId: u.id, respondedAt: null } }),
      this.prisma.feedbackRequest.updateMany({ where: { userId: u.id }, data: { comment: null } }),
      // Support: assistant conversations go; tickets keep only that they existed.
      this.prisma.chatConversation.deleteMany({ where: { userId: u.id } }),
      this.prisma.supportTicket.updateMany({ where: { userId: u.id }, data: { email: `${anonymous}@invalid`, subject: '[removed]', body: '[removed: account deleted]', adminNote: null } }),
      this.prisma.user.update({ where: { id: u.id }, data: { email: `${anonymous}@invalid`, displayName: 'Deleted user', emailVerifiedAt: null, passwordHash: null, passwordSetAt: null, accountType: 'GENERAL', platformRole: 'USER', status: 'SUSPENDED' } }),
    ]);
    await this.audit.record(`user:${u.id}`, 'account.delete', 'User', u.id);
    await this.sessions.destroy(req.cookies?.[SESSION_COOKIE], res);
    return { ok: true };
  }
}

@Module({ imports: [AuthModule], controllers: [AccountController] })
export class AccountModule {}
