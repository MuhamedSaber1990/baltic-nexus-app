import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpException, HttpStatus, NotFoundException, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { Can, can } from '../common/permissions.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { hashToken, newToken } from '../common/tokens.js';
import { Limit } from '../common/rate-limit.js';
import { SessionService } from '../auth/session.service.js';
import { publicPerson } from '../directory/people.controller.js';
import { AUDIENCES, EVENT_CITIES, TOPICS, countryOf } from './taxonomy.js';
import { ATTENDING, EventPlatformService } from './platform.service.js';
import { config } from '../config.js';
import { MatchingService } from '../ai/ai.module.js';

const nativeFields = z.object({
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().max(2000).optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  venueName: z.string().trim().max(200).optional(),
  address: z.string().trim().max(300).optional(),
  // No default: .partial() keeps defaults, so an edit without a city would move the event to Vilnius.
  city: z.enum(EVENT_CITIES).optional(),
  format: z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']).default('IN_PERSON'),
  language: z.enum(['en', 'lt', 'lv', 'et']).default('en'),
  audienceTags: z.array(z.enum(AUDIENCES)).max(6).default([]),
  topicTags: z.array(z.enum(TOPICS)).max(4).default([]),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).default('PUBLIC'),
  capacity: z.number().int().min(1).max(100_000).nullable().default(null),
  waitlistEnabled: z.boolean().default(true),
  registrationClosesAt: z.coerce.date().nullable().optional(),
  guestListVisibility: z.enum(['ATTENDEES', 'ORGANIZER_ONLY']).default('ATTENDEES'),
  organizerPageId: z.string().uuid().nullable().optional(),
  canonicalUrl: z.string().url().max(500).nullable().optional(),
});
const listedBody = z.object({ listed: z.boolean().optional() });
const codesBody = z.object({ count: z.number().int().min(1).max(200), label: z.string().trim().max(80).optional() });
const invitesBody = z.object({ emails: z.array(z.string().trim().toLowerCase().email()).min(1).max(100), message: z.string().trim().max(500).optional() });
const checkinBody = z.object({ code: z.string().max(200).optional(), userId: z.string().uuid().optional() }).refine((b) => b.code || b.userId, 'Scan a ticket or choose a person');
const guestQuery = z.object({ list: z.enum(['all', 'matching', 'bookmarks']).default('all'), q: z.string().max(80).optional(), type: z.string().max(20).optional(), interest: z.string().max(80).optional(), goal: z.string().max(40).optional() });

/** Codes avoid look-alike characters (no 0/O, 1/I/L). */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const accessCode = () => Array.from({ length: 10 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
const INVITE_DAYS = 30;
const INVITES_PER_DAY = 100;
const vilnius = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vilnius', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);

function checkTimes(b: { startsAt?: Date; endsAt?: Date; registrationClosesAt?: Date | null }) {
  if (b.startsAt && b.endsAt && b.endsAt <= b.startsAt) throw new BadRequestException('The end must be after the start.');
  if (b.registrationClosesAt && b.endsAt && b.registrationClosesAt > b.endsAt) throw new BadRequestException('Registration must close before the event ends.');
}

@Controller()
export class EventPlatformController {
  constructor(private readonly prisma: PrismaService, private readonly platform: EventPlatformService, private readonly audit: AuditService,
    private readonly mail: MailService, private readonly sessions: SessionService, private readonly matching: MatchingService) {}

  // ----------------------------------------------------------------- organizing

  /** Creates a native event in Lithuania or online. Investors, Businesses and admins publish directly; Startups and Entrepreneurs wait for an admin. */
  @Post('events/native')
  @Can('events.create')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(nativeFields)) b: z.infer<typeof nativeFields>) {
    checkTimes(b);
    if (b.startsAt < new Date()) throw new BadRequestException('The event must start in the future.');
    let organizerName = u.displayName;
    if (b.organizerPageId) {
      const m = await this.prisma.organizationMember.findFirst({ where: { pageId: b.organizerPageId, userId: u.id, status: 'ACTIVE' }, include: { page: true } });
      if (!m || m.page.status !== 'ACTIVE') throw new ForbiddenException('You can only organize for a page you belong to.');
      organizerName = m.page.name;
    }
    const direct = can(u, 'events.createDirect');
    const e = await this.prisma.event.create({ data: { ...b, origin: 'NATIVE', city: b.city ?? 'Vilnius', country: countryOf(b.city ?? 'Vilnius'), priceType: 'FREE', organizerName,
      createdByUserId: u.id, status: direct ? 'PUBLISHED' : 'PENDING_REVIEW', publishedAt: direct ? new Date() : null } });
    await this.audit.record(`user:${u.id}`, 'event.create_native', 'Event', e.id, { direct });
    if (!direct) await this.mail.alertAdmins(`native-event-${e.id}`, 'An event is waiting for approval', `${u.displayName} created "${e.title}". Review it: ${config().WEB_ORIGIN}/admin/events`);
    return e;
  }

  @Patch('events/:id/manage')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(nativeFields.partial())) b: Partial<z.infer<typeof nativeFields>>) {
    const e = await this.platform.requireOrganizer(u, id);
    if (e.origin !== 'NATIVE') throw new BadRequestException('Imported events are edited from the admin review page.');
    checkTimes({ startsAt: b.startsAt ?? e.startsAt, endsAt: b.endsAt ?? e.endsAt ?? undefined, registrationClosesAt: b.registrationClosesAt });
    const { organizerPageId: _ignored, ...rest } = b;
    const updated = await this.prisma.event.update({ where: { id }, data: { ...rest, ...(rest.city ? { country: countryOf(rest.city) } : {}) } });
    await this.audit.record(`user:${u.id}`, 'event.edit', 'Event', id, { fields: Object.keys(rest) });
    return updated;
  }

  /** Cancels a native event and tells everyone registered or waitlisted. */
  @Post('events/:id/cancel')
  async cancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const e = await this.platform.requireOrganizer(u, id);
    if (e.cancelledAt) return { ok: true };
    await this.prisma.event.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    const people = await this.prisma.eventAttendance.findMany({ where: { eventId: id, status: { in: ['REGISTERED', 'WAITLISTED', 'GOING'] } }, include: { user: { select: { email: true, displayName: true } } } });
    for (const a of people) {
      await this.mail.send({ key: `event-cancelled:${id}:${a.userId}`, type: 'event.cancelled', to: a.user.email, subject: `Cancelled: ${e.title}`,
        text: `Hello ${a.user.displayName},\n\nThe organizers cancelled ${e.title}, planned for ${vilnius(e.startsAt)}.\n` });
    }
    await this.audit.record(`user:${u.id}`, 'event.cancel', 'Event', id, { notified: people.length });
    return { ok: true, notified: people.length };
  }

  /** Events the signed-in person organizes. */
  @Get('me/organizing')
  @UseGuards(RequireUser)
  async organizing(@CurrentUser() u: AuthUser) {
    const pages = (await this.prisma.organizationMember.findMany({ where: { userId: u.id, status: 'ACTIVE', role: 'ADMIN' }, select: { pageId: true } })).map((m) => m.pageId);
    const events = await this.prisma.event.findMany({ where: { origin: 'NATIVE', OR: [{ createdByUserId: u.id }, { organizerPageId: { in: pages } }] }, orderBy: { startsAt: 'desc' }, take: 100,
      include: { _count: { select: { attendance: { where: { status: { in: ['REGISTERED', 'CHECKED_IN'] } } } } } } });
    return events.map(({ _count, ...e }) => ({ ...e, registered: _count.attendance }));
  }

  /** Upcoming events the signed-in person is attending, registered for or waitlisted on. */
  @Get('me/attending')
  @UseGuards(RequireUser)
  async attending(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.eventAttendance.findMany({ where: { userId: u.id, status: { in: [...ATTENDING, 'WAITLISTED'] }, event: { OR: [{ endsAt: { gte: new Date() } }, { endsAt: null, startsAt: { gte: new Date(Date.now() - 6 * 3600_000) } }] } },
      include: { event: true }, orderBy: { event: { startsAt: 'asc' } } });
    return rows.map((r) => ({ status: r.status, listed: r.listed, event: { id: r.event.id, title: r.event.title, startsAt: r.event.startsAt, endsAt: r.event.endsAt, venueName: r.event.venueName, city: r.event.city, origin: r.event.origin, cancelledAt: r.event.cancelledAt } }));
  }

  // ----------------------------------------------------------------- attending

  @Post('events/:id/register')
  @Can('events.register')
  register(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(listedBody)) b: z.infer<typeof listedBody>) {
    return this.platform.register(u, id, { listed: b.listed, source: 'REGISTRATION' });
  }

  @Delete('events/:id/register')
  @UseGuards(RequireUser)
  unregister(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.platform.unregister(u, id); }

  /** "I'm attending" for events whose tickets are sold elsewhere; it puts the person on the internal guest list. */
  @Post('events/:id/attending')
  @Can('events.register')
  async attend(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(listedBody)) b: z.infer<typeof listedBody>) {
    const e = await this.prisma.event.findUnique({ where: { id } });
    if (!e || e.status !== 'PUBLISHED' || e.visibility !== 'PUBLIC') throw new NotFoundException();
    if (e.origin === 'NATIVE') throw new BadRequestException('Register for this event instead.');
    const listed = b.listed ?? (await this.prisma.profile.findUnique({ where: { userId: u.id }, select: { listedInGuestLists: true } }))?.listedInGuestLists ?? true;
    return this.prisma.eventAttendance.upsert({ where: { eventId_userId: { eventId: id, userId: u.id } },
      create: { eventId: id, userId: u.id, status: 'GOING', source: 'SELF_DECLARED', listed }, update: { status: 'GOING', listed } });
  }

  @Delete('events/:id/attending')
  @UseGuards(RequireUser)
  async unattend(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.prisma.eventAttendance.updateMany({ where: { eventId: id, userId: u.id, status: 'GOING' }, data: { status: 'CANCELLED' } });
    return { ok: true };
  }

  /** Show or hide oneself on this event's guest lists. */
  @Patch('events/:id/attendance')
  @UseGuards(RequireUser)
  async listing(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ listed: z.boolean() }))) b: { listed: boolean }) {
    const r = await this.prisma.eventAttendance.updateMany({ where: { eventId: id, userId: u.id }, data: { listed: b.listed } });
    if (!r.count) throw new NotFoundException('You are not attending this event.');
    return { listed: b.listed };
  }

  // ----------------------------------------------------------------- private access

  /** Uses a single-use access code and registers the person. */
  @Post('events/:id/redeem')
  @Can('events.register')
  @Limit.codeVerify()
  async redeem(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ code: z.string().trim().min(6).max(20) }))) b: { code: string }) {
    const codeHash = hashToken(b.code.toUpperCase().replace(/[^0-9A-Z]/g, ''));
    return this.prisma.$transaction(async (tx) => {
      const used = await tx.eventAccessCode.updateMany({ where: { eventId: id, codeHash, usedAt: null }, data: { usedAt: new Date(), usedByUserId: u.id } });
      if (!used.count) throw new BadRequestException('This code is wrong or has already been used.');
      return this.platform.register(u, id, { source: 'ACCESS_CODE', bypassPrivate: true }, tx);
    });
  }

  /** Makes single-use access codes. They are shown once; only hashes are kept. */
  @Post('events/:id/codes')
  async makeCodes(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(codesBody)) b: z.infer<typeof codesBody>) {
    const e = await this.platform.requireOrganizer(u, id);
    if (e.origin !== 'NATIVE') throw new BadRequestException('Codes are for native events.');
    const codes = Array.from({ length: b.count }, () => accessCode());
    await this.prisma.eventAccessCode.createMany({ data: codes.map((c) => ({ eventId: id, codeHash: hashToken(c), label: b.label, createdById: u.id })) });
    await this.audit.record(`user:${u.id}`, 'event.codes_created', 'Event', id, { count: b.count });
    return { codes: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`) };
  }

  @Get('events/:id/codes')
  async listCodes(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.platform.requireOrganizer(u, id);
    const codes = await this.prisma.eventAccessCode.findMany({ where: { eventId: id }, orderBy: { createdAt: 'desc' } });
    const users = await this.prisma.user.findMany({ where: { id: { in: codes.flatMap((c) => (c.usedByUserId ? [c.usedByUserId] : [])) } }, select: { id: true, displayName: true } });
    const name = new Map(users.map((x) => [x.id, x.displayName]));
    return { total: codes.length, used: codes.filter((c) => c.usedAt).length,
      items: codes.map((c) => ({ id: c.id, label: c.label, createdAt: c.createdAt, usedAt: c.usedAt, usedBy: c.usedByUserId ? name.get(c.usedByUserId) ?? 'Deleted user' : null })) };
  }

  /** Emails invitations. People without an account get a link that leads them through sign-up first. */
  @Post('events/:id/invites')
  @Can('events.invite')
  async invite(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(invitesBody)) b: z.infer<typeof invitesBody>) {
    const e = await this.platform.requireOrganizer(u, id);
    if (e.origin !== 'NATIVE' || e.status === 'CANCELLED') throw new BadRequestException('Invitations are for active native events.');
    const today = await this.prisma.eventInvite.count({ where: { invitedById: u.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    const emails = [...new Set(b.emails)];
    if (today + emails.length > INVITES_PER_DAY) throw new HttpException(`You can send ${INVITES_PER_DAY} invitations a day; ${Math.max(0, INVITES_PER_DAY - today)} left today.`, HttpStatus.TOO_MANY_REQUESTS);
    let sent = 0, skipped = 0;
    for (const email of emails) {
      const existing = await this.prisma.eventInvite.findUnique({ where: { eventId_email: { eventId: id, email } } });
      if (existing && existing.status !== 'EXPIRED') { skipped++; continue; }
      const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true, displayName: true } });
      const token = newToken();
      const data = { eventId: id, email, userId: user?.id, tokenHash: hashToken(token), invitedById: u.id, status: 'PENDING' as const, expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000), acceptedAt: null };
      const inv = existing ? await this.prisma.eventInvite.update({ where: { id: existing.id }, data }) : await this.prisma.eventInvite.create({ data });
      const link = user ? `${config().WEB_ORIGIN}/events/${id}` : `${config().WEB_ORIGIN}/invite/event/${token}`;
      await this.mail.send({ key: `event-invite:${inv.id}:${inv.tokenHash.slice(0, 8)}`, type: 'event.invite', to: email, subject: `${u.displayName} invited you: ${e.title}`,
        text: `Hello${user ? ` ${user.displayName}` : ''},\n\n${u.displayName} invited you to ${e.title} on ${vilnius(e.startsAt)} at ${e.venueName ?? e.city}.${b.message ? `\n\n${b.message}` : ''}\n\n${user ? 'See the event and accept' : 'Create your free Baltic Nexus account and accept'}: ${link}\n\nThe invitation is valid for ${INVITE_DAYS} days.\n` });
      sent++;
    }
    await this.audit.record(`user:${u.id}`, 'event.invites_sent', 'Event', id, { sent, skipped });
    return { sent, skipped };
  }

  @Get('events/:id/invites')
  async listInvites(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.platform.requireOrganizer(u, id);
    return this.prisma.eventInvite.findMany({ where: { eventId: id }, orderBy: { createdAt: 'desc' }, select: { id: true, email: true, status: true, createdAt: true, acceptedAt: true, expiresAt: true } });
  }

  /** What an invitation link shows before signing in. */
  @Get('invites/event/:token')
  @Limit.tokenLink()
  async inviteInfo(@Param('token') token: string) {
    const inv = await this.prisma.eventInvite.findUnique({ where: { tokenHash: hashToken(token) }, include: { event: { select: { id: true, title: true, startsAt: true, organizerName: true } } } });
    if (!inv) throw new NotFoundException('This invitation link is not valid.');
    const expired = inv.status === 'PENDING' && inv.expiresAt < new Date();
    const hasAccount = !!(await this.prisma.user.findUnique({ where: { email: inv.email }, select: { id: true } }));
    return { event: inv.event, email: inv.email, status: expired ? 'EXPIRED' : inv.status, hasAccount };
  }

  /**
   * Signs in a new person from their invitation link (the link proves they own the address) and starts
   * onboarding. Existing accounts must sign in normally, so a forwarded email cannot take over an account.
   */
  @Post('invites/event/:token/start')
  @Limit.tokenLink()
  async inviteStart(@Param('token') token: string, @Res({ passthrough: true }) res: Response) {
    const inv = await this.prisma.eventInvite.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!inv || inv.status !== 'PENDING' || inv.expiresAt < new Date()) throw new NotFoundException('This invitation link is not valid any more.');
    if (await this.prisma.user.findUnique({ where: { email: inv.email }, select: { id: true } })) throw new ConflictException('This address already has an account. Sign in to accept the invitation.');
    const user = await this.prisma.user.create({ data: { email: inv.email, displayName: inv.email.split('@')[0]!.slice(0, 80), emailVerifiedAt: new Date() } });
    await this.prisma.eventInvite.update({ where: { id: inv.id }, data: { userId: user.id } });
    await this.audit.record(`user:${user.id}`, 'account.create', 'User', user.id, { via: 'event_invite' });
    await this.sessions.create(user.id, res, { method: 'INVITE', stepUpMinutes: 60 });
    return { eventId: inv.eventId, needsOnboarding: true };
  }

  /** Accept or decline an invitation addressed to the signed-in person's email. Requires finished onboarding. */
  @Post('events/:id/invitation/:answer')
  @UseGuards(RequireUser)
  async answerInvite(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('answer') answer: string) {
    if (answer !== 'accept' && answer !== 'decline') throw new NotFoundException();
    if (!u.onboarded) throw new ForbiddenException('Finish setting up your account first.');
    const inv = await this.prisma.eventInvite.findFirst({ where: { eventId: id, email: u.email, status: 'PENDING', expiresAt: { gt: new Date() } } });
    if (!inv) throw new NotFoundException('No open invitation for this event.');
    if (answer === 'decline') {
      await this.prisma.eventInvite.update({ where: { id: inv.id }, data: { status: 'DECLINED' } });
      return { ok: true };
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.eventInvite.update({ where: { id: inv.id }, data: { status: 'ACCEPTED', acceptedAt: new Date(), userId: u.id } });
      return this.platform.register(u, id, { source: 'INVITE', bypassPrivate: true }, tx);
    });
  }

  // ----------------------------------------------------------------- tickets and check-in

  @Get('events/:id/ticket')
  @UseGuards(RequireUser)
  async ticket(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const a = await this.platform.attendanceOf(id, u.id);
    if (!a || (a.status !== 'REGISTERED' && a.status !== 'CHECKED_IN')) throw new NotFoundException('You have no ticket for this event.');
    return { code: this.platform.checkinCode(id, u.id), status: a.status, checkedInAt: a.checkedInAt };
  }

  /** Organizers check people in by scanning their ticket QR, or by picking them from the list. */
  @Post('events/:id/checkin')
  async checkin(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(checkinBody)) b: z.infer<typeof checkinBody>) {
    await this.platform.requireOrganizer(u, id);
    const userId = b.code ? this.platform.verifyCheckinCode(id, b.code) : b.userId!;
    if (!userId) throw new BadRequestException('This ticket is not for this event.');
    const a = await this.prisma.eventAttendance.findUnique({ where: { eventId_userId: { eventId: id, userId } }, include: { user: { select: { displayName: true } } } });
    if (!a || (a.status !== 'REGISTERED' && a.status !== 'CHECKED_IN')) throw new BadRequestException('This person is not registered.');
    if (a.status === 'CHECKED_IN') return { name: a.user.displayName, alreadyCheckedIn: true, at: a.checkedInAt };
    const now = new Date();
    await this.prisma.eventAttendance.update({ where: { eventId_userId: { eventId: id, userId } }, data: { status: 'CHECKED_IN', checkedInAt: now, checkedInById: u.id } });
    return { name: a.user.displayName, alreadyCheckedIn: false, at: now };
  }

  /** Full attendee list for organizers, including people who chose not to be listed. */
  @Get('events/:id/attendees')
  async attendees(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.platform.requireOrganizer(u, id);
    const rows = await this.prisma.eventAttendance.findMany({ where: { eventId: id, status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'asc' },
      include: { user: { select: { id: true, displayName: true, email: true, accountType: true, profile: { select: { headline: true } } } } } });
    return rows.map((r) => ({ userId: r.userId, name: r.user.displayName, email: r.user.email, accountType: r.user.accountType, headline: r.user.profile?.headline ?? null,
      status: r.status, source: r.source, listed: r.listed, checkedInAt: r.checkedInAt, since: r.createdAt }));
  }

  // ----------------------------------------------------------------- guest lists

  /**
   * The guest list as attendees see it: people who chose to be listed, with the same filters for everyone.
   * Only attendees and organizers see names; others see the count.
   */
  @Get('events/:id/guests')
  @UseGuards(RequireUser)
  async guests(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query(new ZodPipe(guestQuery)) q: z.infer<typeof guestQuery>) {
    const e = await this.prisma.event.findUnique({ where: { id } });
    if (!e) throw new NotFoundException();
    const organizer = await this.platform.isOrganizer(u, e);
    const mine = await this.platform.attendanceOf(id, u.id);
    const attendee = !!mine && (ATTENDING as readonly string[]).includes(mine.status);
    const count = await this.prisma.eventAttendance.count({ where: { eventId: id, status: { in: [...ATTENDING] } } });
    if (!organizer && (!attendee || e.guestListVisibility === 'ORGANIZER_ONLY')) {
      return { visible: false, count, reason: e.guestListVisibility === 'ORGANIZER_ONLY' ? 'The organizers keep this guest list private.' : 'Attend this event to see who else is going.', people: [] };
    }
    const marks = await this.prisma.personBookmark.findMany({ where: { ownerId: u.id, eventId: id }, select: { targetUserId: true } });
    const marked = new Set(marks.map((m) => m.targetUserId));
    const term = q.q?.trim();
    const rows = await this.prisma.eventAttendance.findMany({
      where: { eventId: id, status: { in: [...ATTENDING] }, userId: { not: u.id }, ...(organizer ? {} : { listed: true }),
        ...(q.list === 'bookmarks' ? { userId: { in: [...marked] } } : {}),
        user: { status: 'ACTIVE',
          ...(q.type ? { accountType: q.type as 'INVESTOR' } : {}),
          ...(q.interest || q.goal ? { profile: { is: { ...(q.interest ? { interests: { has: q.interest } } : {}), ...(q.goal ? { goals: { has: q.goal } } : {}) } } } : {}),
          ...(term ? { OR: [{ displayName: { contains: term, mode: 'insensitive' } }, { profile: { is: { headline: { contains: term, mode: 'insensitive' } } } }] } : {}) } },
      orderBy: { createdAt: 'asc' }, take: 500, include: { user: { select: publicPerson } },
    });
    // The viewer's connection state with each person, so the list can show Connect / Message without extra requests.
    const ids = rows.map((r) => r.userId);
    const conns = await this.prisma.connection.findMany({ where: { status: { in: ['PENDING', 'ACCEPTED'] }, OR: [{ requesterId: u.id, addresseeId: { in: ids } }, { addresseeId: u.id, requesterId: { in: ids } }] } });
    const convs = await this.prisma.conversation.findMany({ where: { OR: ids.map((id) => (u.id < id ? { userLowId: u.id, userHighId: id } : { userLowId: id, userHighId: u.id })) }, select: { id: true, userLowId: true, userHighId: true } });
    const stateOf = (other: string) => {
      const c = conns.find((x) => x.requesterId === other || x.addresseeId === other);
      const conv = convs.find((x) => x.userLowId === other || x.userHighId === other);
      return { status: c?.status ?? null, direction: c ? (c.requesterId === u.id ? 'OUT' : 'IN') : null, id: c?.id ?? null, conversationId: c?.status === 'ACCEPTED' ? conv?.id ?? null : null, blocked: false };
    };
    const base = rows.map((r) => ({ ...r.user, listed: r.listed, checkedIn: r.status === 'CHECKED_IN', bookmarked: marked.has(r.userId), connection: stateOf(r.userId) }));
    if (q.list !== 'matching') return { visible: true, count, people: base };
    // Matches: ranked by the algorithm; a cached second opinion is shown beside it, and the top ten are requested in the background.
    const ranked = await this.matching.rank(u.id, base.filter((p) => p.listed).map((p) => p.id));
    const people = await Promise.all(ranked.map(async (r, i) => {
      const opinion = await this.matching.cachedOpinion(u.id, r.userId);
      if (!opinion && i < 10) await this.matching.requestOpinion(u.id, r.userId);
      return { ...base.find((p) => p.id === r.userId)!, match: { score: r.match.total, reasons: r.match.reasons, opinion } };
    }));
    return { visible: true, count, people };
  }

  @Post('events/:id/bookmarks/:userId')
  @UseGuards(RequireUser)
  async bookmark(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('userId') target: string) {
    if (target === u.id) throw new BadRequestException('You cannot bookmark yourself.');
    const mine = await this.platform.attendanceOf(id, u.id);
    if (!mine || !(ATTENDING as readonly string[]).includes(mine.status)) throw new ForbiddenException('Attend this event to bookmark people on its guest list.');
    const theirs = await this.platform.attendanceOf(id, target);
    if (!theirs || !theirs.listed || !(ATTENDING as readonly string[]).includes(theirs.status)) throw new NotFoundException('This person is not on the guest list.');
    const exists = await this.prisma.personBookmark.findFirst({ where: { ownerId: u.id, targetUserId: target, eventId: id } });
    if (!exists) await this.prisma.personBookmark.create({ data: { ownerId: u.id, targetUserId: target, eventId: id } });
    return { bookmarked: true };
  }

  @Delete('events/:id/bookmarks/:userId')
  @UseGuards(RequireUser)
  async unbookmark(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('userId') target: string) {
    await this.prisma.personBookmark.deleteMany({ where: { ownerId: u.id, targetUserId: target, eventId: id } });
    return { bookmarked: false };
  }
}
