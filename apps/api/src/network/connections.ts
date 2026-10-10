import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpException, HttpStatus, Injectable, NotFoundException, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { can } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationService } from './notifications.js';
import { RealtimeService } from './realtime.js';
import { config } from '../config.js';
import { tr } from '../common/i18n.js';

const ATTENDING = ['GOING', 'REGISTERED', 'CHECKED_IN'] as const;
const REQUESTS_PER_DAY = 20;
export const pair = (a: string, b: string) => (a < b ? { userLowId: a, userHighId: b } : { userLowId: b, userHighId: a });

const requestBody = z.object({
  toUserId: z.string().uuid().optional(),
  pageId: z.string().uuid().optional(),
  eventId: z.string().uuid().optional(),
  note: z.string().trim().max(500).optional(),
}).refine((b) => b.toUserId || b.pageId, 'Choose a person or a page');
const reportBody = z.object({ reason: z.enum(['SPAM', 'HARASSMENT', 'FAKE_PROFILE', 'OTHER']), note: z.string().trim().max(1000).optional(), messageId: z.string().uuid().optional() });

/** Who may contact whom. Messaging needs an accepted connection; this decides who may ask for one. */
@Injectable()
export class ConnectionPolicy {
  constructor(private readonly prisma: PrismaService) {}

  async blocked(a: string, b: string) {
    return !!(await this.prisma.userBlock.findFirst({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] }, select: { blockerId: true } }));
  }

  /** Both people attend the event and the other person is on its guest list. */
  async coAttendees(eventId: string, me: string, other: string) {
    const rows = await this.prisma.eventAttendance.findMany({ where: { eventId, userId: { in: [me, other] }, status: { in: [...ATTENDING] } }, select: { userId: true, listed: true } });
    return rows.some((r) => r.userId === me) && rows.some((r) => r.userId === other && r.listed);
  }

  async connected(a: string, b: string) {
    return !!(await this.prisma.connection.findFirst({ where: { ...pair(a, b), status: 'ACCEPTED' }, select: { id: true } }));
  }

  /** Returns why the request is not allowed, or null. */
  async whyNot(u: AuthUser, target: string, via: { eventId?: string; pageId?: string }) {
    if (target === u.id) return 'You cannot connect with yourself.';
    const t = await this.prisma.user.findUnique({ where: { id: target }, select: { status: true, onboardedAt: true } });
    if (!t || t.status !== 'ACTIVE' || !t.onboardedAt) return 'This person cannot receive requests.';
    if (await this.blocked(u.id, target)) return 'You cannot contact this person.';
    if (can(u, 'connect.anyone')) return null;
    if (via.eventId && can(u, 'connect.coAttendee') && (await this.coAttendees(via.eventId, u.id, target))) return null;
    if (via.pageId && can(u, 'connect.viaPage')) {
      const admin = await this.prisma.organizationMember.findFirst({ where: { pageId: via.pageId, userId: target, status: 'ACTIVE', role: 'ADMIN', page: { status: 'ACTIVE' } }, select: { id: true } });
      if (admin) return null;
    }
    return via.eventId ? 'You can connect with people on the guest list of an event you both attend.'
      : 'Your role lets you connect with people at events you attend, or with Business Pages you find.';
  }
}

@Controller('connections')
@UseGuards(RequireUser)
export class ConnectionsController {
  constructor(private readonly prisma: PrismaService, private readonly policy: ConnectionPolicy, private readonly audit: AuditService,
    private readonly notify: NotificationService, private readonly mail: MailService, private readonly realtime: RealtimeService) {}

  /** My connections and open requests in both directions. */
  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.connection.findMany({ where: { OR: [{ requesterId: u.id }, { addresseeId: u.id }], status: { in: ['PENDING', 'ACCEPTED'] } }, orderBy: { createdAt: 'desc' },
      include: { requester: { select: person }, addressee: { select: person } } });
    return rows.map((c) => {
      const other = c.requesterId === u.id ? c.addressee : c.requester;
      return { id: c.id, status: c.status, direction: c.requesterId === u.id ? 'OUT' : 'IN', origin: c.origin, originEventId: c.originEventId, note: c.note, createdAt: c.createdAt, respondedAt: c.respondedAt, person: other };
    });
  }

  /** The connection state with one person, for profile and guest-list buttons. */
  @Get('with/:userId')
  async with(@CurrentUser() u: AuthUser, @Param('userId') other: string) {
    const c = await this.prisma.connection.findFirst({ where: { ...pair(u.id, other), status: { in: ['PENDING', 'ACCEPTED'] } } });
    const conv = c?.status === 'ACCEPTED' ? await this.prisma.conversation.findUnique({ where: { userLowId_userHighId: pair(u.id, other) }, select: { id: true } }) : null;
    return { status: c?.status ?? null, direction: c ? (c.requesterId === u.id ? 'OUT' : 'IN') : null, id: c?.id ?? null, conversationId: conv?.id ?? null, blocked: await this.policy.blocked(u.id, other) };
  }

  @Post()
  async request(@CurrentUser() u: AuthUser, @Body(new ZodPipe(requestBody)) b: z.infer<typeof requestBody>) {
    if (!u.onboarded) throw new ForbiddenException('Finish setting up your account first.');
    let target = b.toUserId;
    if (!target && b.pageId) {
      // A request to a page goes to the page's longest-standing admin.
      const admin = await this.prisma.organizationMember.findFirst({ where: { pageId: b.pageId, status: 'ACTIVE', role: 'ADMIN', page: { status: 'ACTIVE' }, userId: { not: u.id } }, orderBy: { requestedAt: 'asc' } });
      if (!admin) throw new NotFoundException('This page has no one to contact yet.');
      target = admin.userId;
    }
    const why = await this.policy.whyNot(u, target!, { eventId: b.eventId, pageId: b.pageId });
    if (why) throw new ForbiddenException(why);
    const today = await this.prisma.connection.count({ where: { requesterId: u.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (today >= REQUESTS_PER_DAY) throw new HttpException(`You can send ${REQUESTS_PER_DAY} connection requests a day. Try again tomorrow.`, HttpStatus.TOO_MANY_REQUESTS);
    try {
      const c = await this.prisma.connection.create({ data: { requesterId: u.id, addresseeId: target!, ...pair(u.id, target!), note: b.note,
        origin: b.eventId ? 'EVENT' : b.pageId ? 'PAGE' : 'SEARCH', originEventId: b.eventId, originPageId: b.pageId } });
      const to = await this.prisma.user.findUniqueOrThrow({ where: { id: target! }, select: { email: true, displayName: true, locale: true } });
      await this.notify.notify(target!, 'connection.request', tr(to.locale, { en: `${u.displayName} wants to connect`, lt: `${u.displayName} nori tapti jūsų kontaktu` }), { body: b.note, link: '/network' });
      const quote = b.note ? `\n\n“${b.note}”` : '';
      await this.mail.send({ key: `connection:${c.id}`, type: 'connection.request', to: to.email,
        subject: tr(to.locale, { en: `${u.displayName} wants to connect on Baltic Nexus`, lt: `${u.displayName} nori tapti jūsų kontaktu Baltic Nexus platformoje` }),
        text: tr(to.locale, {
          en: `Hello ${to.displayName},\n\n${u.displayName} would like to connect.${quote}\n\nAccept or decline: ${config().WEB_ORIGIN}/network\n`,
          lt: `Sveiki, ${to.displayName},\n\n${u.displayName} norėtų tapti jūsų kontaktu.${quote}\n\nPriimkite arba atmeskite: ${config().WEB_ORIGIN}/network\n` }) });
      return c;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You are already connected, or a request is waiting.');
      throw e;
    }
  }

  /** Accepting opens a conversation; the request's note becomes its first message. */
  @Post(':id/:answer')
  async respond(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('answer') answer: string) {
    const c = await this.prisma.connection.findUnique({ where: { id } });
    if (!c || c.status !== 'PENDING') throw new NotFoundException('No open request.');
    if (answer === 'withdraw') {
      if (c.requesterId !== u.id) throw new ForbiddenException();
      await this.prisma.connection.update({ where: { id }, data: { status: 'WITHDRAWN', respondedAt: new Date() } });
      return { ok: true };
    }
    if (answer !== 'accept' && answer !== 'decline') throw new NotFoundException();
    if (c.addresseeId !== u.id) throw new ForbiddenException('Only the person asked can answer.');
    if (answer === 'decline') {
      await this.prisma.connection.update({ where: { id }, data: { status: 'DECLINED', respondedAt: new Date() } });
      this.realtime.publish(c.requesterId, { type: 'connection', connectionId: id, status: 'DECLINED' });
      return { ok: true };
    }
    const conv = await this.prisma.$transaction(async (tx) => {
      await tx.connection.update({ where: { id }, data: { status: 'ACCEPTED', respondedAt: new Date() } });
      const p = pair(c.requesterId, c.addresseeId);
      const conversation = await tx.conversation.upsert({ where: { userLowId_userHighId: p }, update: {}, create: { ...p,
        members: { create: [{ userId: c.requesterId }, { userId: c.addresseeId }] } } });
      if (c.note) await tx.message.create({ data: { conversationId: conversation.id, senderId: c.requesterId, body: c.note, createdAt: c.createdAt } });
      return conversation;
    });
    const requester = await this.prisma.user.findUnique({ where: { id: c.requesterId }, select: { locale: true } });
    await this.notify.notify(c.requesterId, 'connection.accepted', tr(requester?.locale, { en: `${u.displayName} accepted your request`, lt: `${u.displayName} priėmė jūsų kontakto užklausą` }), { link: `/messages/${conv.id}` });
    return { ok: true, conversationId: conv.id };
  }

  /** Removes an accepted connection. The conversation stays readable but nobody can send in it. */
  @Delete('with/:userId')
  async remove(@CurrentUser() u: AuthUser, @Param('userId') other: string) {
    await this.prisma.connection.updateMany({ where: { ...pair(u.id, other), status: 'ACCEPTED' }, data: { status: 'WITHDRAWN', respondedAt: new Date() } });
    return { ok: true };
  }
}

const person = { id: true, displayName: true, accountType: true, profile: { select: { headline: true } } } as const;

/** Blocking and reporting people. */
@Controller('people/:id')
@UseGuards(RequireUser)
export class SafetyController {
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly audit: AuditService) {}

  @Post('block')
  async block(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    if (id === u.id) throw new BadRequestException();
    await this.prisma.$transaction([
      this.prisma.userBlock.upsert({ where: { blockerId_blockedId: { blockerId: u.id, blockedId: id } }, update: {}, create: { blockerId: u.id, blockedId: id } }),
      this.prisma.connection.updateMany({ where: { ...pair(u.id, id), status: { in: ['PENDING', 'ACCEPTED'] } }, data: { status: 'WITHDRAWN', respondedAt: new Date() } }),
    ]);
    return { blocked: true };
  }

  @Delete('block')
  async unblock(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.prisma.userBlock.deleteMany({ where: { blockerId: u.id, blockedId: id } });
    return { blocked: false };
  }

  @Post('report')
  async report(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(reportBody)) b: z.infer<typeof reportBody>) {
    const r = await this.prisma.userReport.create({ data: { reporterId: u.id, targetUserId: id, reason: b.reason, note: b.note, messageId: b.messageId } });
    await this.audit.record(`user:${u.id}`, 'user.report', 'User', id, { reason: b.reason });
    await this.mail.alertAdmins(`user-report-${r.id}`, 'A user was reported', `${u.displayName} reported a user for ${b.reason.toLowerCase()}.${b.note ? `\n\n${b.note}` : ''}\n\nReview: ${config().WEB_ORIGIN}/admin/reports`);
    return { ok: true };
  }
}
