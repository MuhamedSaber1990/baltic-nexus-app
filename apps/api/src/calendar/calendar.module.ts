import { BadRequestException, Body, Controller, ForbiddenException, Get, Module, NotFoundException, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { fromZonedTime } from 'date-fns-tz';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { Can } from '../common/permissions.js';
import { Limit } from '../common/rate-limit.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationService } from '../network/notifications.js';
import { RealtimeService } from '../network/realtime.js';
import { NetworkModule } from '../network/network.module.js';
import { ConnectionPolicy } from '../network/connections.js';
import { matchEvents } from '../events/events.controller.js';
import { buildCalendar, type IcsItem } from './ics.js';
import { config } from '../config.js';

const meetingFields = z.object({
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  mode: z.enum(['IN_PERSON', 'ONLINE']).default('IN_PERSON'),
  location: z.string().trim().max(200).nullable().optional(),
  onlineUrl: z.string().trim().url().max(500).nullable().optional(),
  note: z.string().trim().max(1000).nullable().optional(),
});
const proposeBody = meetingFields.extend({ inviteeId: z.string().uuid(), eventId: z.string().uuid().nullable().optional() });

const ATTENDING = ['GOING', 'REGISTERED', 'CHECKED_IN'] as const;
const vilnius = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vilnius', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);
const person = { select: { id: true, displayName: true, email: true, accountType: true } } as const;

function checkTimes(b: { startsAt: Date; endsAt: Date }) {
  if (b.endsAt <= b.startsAt) throw new BadRequestException('The meeting must end after it starts.');
  if (b.endsAt.getTime() - b.startsAt.getTime() > 8 * 3600_000) throw new BadRequestException('Meetings can last up to 8 hours.');
  if (b.startsAt < new Date(Date.now() - 5 * 60_000)) throw new BadRequestException('Choose a time in the future.');
}

/** 1-on-1 meetings between connected people. */
@Controller('meetings')
@UseGuards(RequireUser)
export class MeetingsController {
  constructor(private readonly prisma: PrismaService, private readonly policy: ConnectionPolicy, private readonly notify: NotificationService,
    private readonly realtime: RealtimeService, private readonly mail: MailService) {}

  /** Meetings and registered events that overlap a time slot for this person (for "you are busy" warnings). */
  private async busy(userId: string, startsAt: Date, endsAt: Date, exceptId?: string) {
    const [meetings, events] = await Promise.all([
      this.prisma.meeting.count({ where: { id: exceptId ? { not: exceptId } : undefined, status: { in: ['PROPOSED', 'ACCEPTED'] }, OR: [{ organizerId: userId }, { inviteeId: userId }], startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } }),
      this.prisma.eventAttendance.count({ where: { userId, status: { in: [...ATTENDING] }, event: { startsAt: { lt: endsAt }, OR: [{ endsAt: { gt: startsAt } }, { endsAt: null, startsAt: { gt: new Date(startsAt.getTime() - 2 * 3600_000) } }] } } }),
    ]);
    return meetings + events;
  }

  private view(m: { id: string; organizerId: string; inviteeId: string; organizer: { id: string; displayName: string; accountType: string }; invitee: { id: string; displayName: string; accountType: string } } & Record<string, unknown>, me: string) {
    const { organizer, invitee, ...rest } = m;
    const other = m.organizerId === me ? invitee : organizer;
    return { ...rest, mine: m.organizerId === me, with: { id: other.id, displayName: other.displayName, accountType: other.accountType } };
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query('scope') scope = 'upcoming') {
    const since = scope === 'all' ? new Date(Date.now() - 90 * 86_400_000) : new Date(Date.now() - 2 * 3600_000);
    const rows = await this.prisma.meeting.findMany({ where: { OR: [{ organizerId: u.id }, { inviteeId: u.id }], endsAt: { gte: since } }, orderBy: { startsAt: 'asc' }, take: 200,
      include: { organizer: person, invitee: person } });
    return rows.map((m) => this.view(m, u.id));
  }

  /** The meeting as an .ics file, for "Add to calendar" (Apple and other apps). Only for the two people in it. */
  @Get(':id/ics')
  async ics(@CurrentUser() u: AuthUser, @Param('id') id: string, @Res() res: Response) {
    const m = await this.prisma.meeting.findUnique({ where: { id }, include: { organizer: person, invitee: person } });
    if (!m || (m.organizerId !== u.id && m.inviteeId !== u.id)) throw new NotFoundException();
    const other = m.organizerId === u.id ? m.invitee : m.organizer;
    const body = buildCalendar('Baltic Nexus', [{ uid: `meeting-${m.id}@baltic-nexus`, start: m.startsAt, end: m.endsAt, title: `Meeting with ${other.displayName}`,
      location: m.mode === 'ONLINE' ? m.onlineUrl ?? 'Online' : m.location, description: m.note, url: `${config().WEB_ORIGIN}/calendar`, updated: m.updatedAt, sequence: m.sequence,
      status: m.status === 'CANCELLED' || m.status === 'DECLINED' ? 'CANCELLED' : m.status === 'PROPOSED' ? 'TENTATIVE' : 'CONFIRMED' }]);
    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="meeting-${m.id.slice(0, 8)}.ics"`);
    res.send(body);
  }

  /** Propose a meeting. Only possible with someone you are connected with. */
  @Post()
  @Can('meetings')
  async propose(@CurrentUser() u: AuthUser, @Body(new ZodPipe(proposeBody)) b: z.infer<typeof proposeBody>) {
    checkTimes(b);
    if (b.inviteeId === u.id) throw new BadRequestException('Choose someone else.');
    if (!(await this.policy.connected(u.id, b.inviteeId)) || (await this.policy.blocked(u.id, b.inviteeId))) throw new ForbiddenException('You can only propose meetings to people you are connected with.');
    if (b.mode === 'ONLINE' && !b.onlineUrl) throw new BadRequestException('Add the video call link for an online meeting.');
    const m = await this.prisma.meeting.create({ data: { ...b, organizerId: u.id }, include: { organizer: person, invitee: person } });
    const [mineBusy, theirBusy] = await Promise.all([this.busy(u.id, b.startsAt, b.endsAt, m.id), this.busy(b.inviteeId, b.startsAt, b.endsAt, m.id)]);
    await this.notify.notify(b.inviteeId, 'meeting.proposed', `${u.displayName} proposed a meeting on ${vilnius(b.startsAt)}`, { body: b.note ?? undefined, link: '/calendar' });
    this.realtime.publish(b.inviteeId, { type: 'meeting', meetingId: m.id, status: m.status });
    this.realtime.publish(u.id, { type: 'meeting', meetingId: m.id, status: m.status });
    await this.mail.send({ key: `meeting:${m.id}:proposed`, type: 'meeting.proposed', to: m.invitee.email, subject: `${u.displayName} proposed a meeting on ${vilnius(b.startsAt)}`,
      text: `Hello ${m.invitee.displayName},\n\n${u.displayName} would like to meet on ${vilnius(b.startsAt)} (${b.mode === 'ONLINE' ? 'online' : b.location ?? 'place to be agreed'}).${b.note ? `\n\n“${b.note}”` : ''}\n\nAccept or decline: ${config().WEB_ORIGIN}/calendar\n` });
    return { ...this.view(m, u.id), warnings: { youAreBusy: mineBusy > 0, theyAreBusy: theirBusy > 0 } };
  }

  /** The organizer moves the meeting; it goes back to waiting for an answer. */
  @Patch(':id')
  async reschedule(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(meetingFields)) b: z.infer<typeof meetingFields>) {
    const m = await this.prisma.meeting.findUnique({ where: { id } });
    if (!m || m.organizerId !== u.id) throw new NotFoundException();
    if (m.status === 'CANCELLED' || m.status === 'DECLINED') throw new BadRequestException('This meeting is closed. Propose a new one.');
    checkTimes(b);
    const moved = b.startsAt.getTime() !== m.startsAt.getTime() || b.endsAt.getTime() !== m.endsAt.getTime();
    const updated = await this.prisma.meeting.update({ where: { id }, data: { ...b, sequence: { increment: 1 }, ...(moved ? { status: 'PROPOSED', respondedAt: null } : {}) }, include: { organizer: person, invitee: person } });
    if (moved) await this.notify.notify(m.inviteeId, 'meeting.moved', `${u.displayName} moved your meeting to ${vilnius(b.startsAt)}`, { link: '/calendar' });
    this.realtime.publish(m.inviteeId, { type: 'meeting', meetingId: id, status: updated.status });
    return this.view(updated, u.id);
  }

  @Post(':id/:action')
  async act(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('action') action: string) {
    const m = await this.prisma.meeting.findUnique({ where: { id }, include: { organizer: person, invitee: person } });
    if (!m || (m.organizerId !== u.id && m.inviteeId !== u.id)) throw new NotFoundException();
    const other = m.organizerId === u.id ? m.invitee : m.organizer;
    if (action === 'accept' || action === 'decline') {
      if (m.inviteeId !== u.id) throw new ForbiddenException('Only the invited person can answer.');
      if (m.status !== 'PROPOSED') throw new BadRequestException('This meeting was already answered.');
      const status = action === 'accept' ? 'ACCEPTED' as const : 'DECLINED' as const;
      await this.prisma.meeting.update({ where: { id }, data: { status, respondedAt: new Date(), sequence: { increment: 1 } } });
      await this.notify.notify(other.id, `meeting.${action}ed`, `${u.displayName} ${action === 'accept' ? 'accepted' : 'declined'} the meeting on ${vilnius(m.startsAt)}`, { link: '/calendar' });
      this.realtime.publish(other.id, { type: 'meeting', meetingId: id, status });
      this.realtime.publish(u.id, { type: 'meeting', meetingId: id, status });
      return { ok: true, status };
    }
    if (action === 'cancel') {
      if (m.status === 'CANCELLED' || m.status === 'DECLINED') return { ok: true, status: m.status };
      await this.prisma.meeting.update({ where: { id }, data: { status: 'CANCELLED', cancelledById: u.id, sequence: { increment: 1 } } });
      await this.notify.notify(other.id, 'meeting.cancelled', `${u.displayName} cancelled the meeting on ${vilnius(m.startsAt)}`, { link: '/calendar' });
      this.realtime.publish(other.id, { type: 'meeting', meetingId: id, status: 'CANCELLED' });
      this.realtime.publish(u.id, { type: 'meeting', meetingId: id, status: 'CANCELLED' });
      if (m.status === 'ACCEPTED') await this.mail.send({ key: `meeting:${id}:cancelled`, type: 'meeting.cancelled', to: other.email, subject: `Cancelled: meeting with ${u.displayName} on ${vilnius(m.startsAt)}`,
        text: `Hello ${other.displayName},\n\n${u.displayName} cancelled your meeting on ${vilnius(m.startsAt)}.\n` });
      return { ok: true, status: 'CANCELLED' };
    }
    throw new NotFoundException();
  }
}

/** The personal calendar: an in-app agenda and a private subscription feed for Google, Outlook and Apple calendars. */
@Controller('calendar')
export class CalendarController {
  constructor(private readonly prisma: PrismaService) {}

  private sign(userId: string, version: number) {
    return createHmac('sha256', config().SESSION_SECRET).update(`calendar:${userId}:${version}`).digest('base64url').slice(0, 32);
  }

  private async feedToken(userId: string) {
    const f = await this.prisma.calendarFeed.upsert({ where: { userId }, update: {}, create: { userId } });
    return `${userId}.${f.version}.${this.sign(userId, f.version)}`;
  }

  @Get('feed-url')
  @UseGuards(RequireUser)
  async feedUrl(@CurrentUser() u: AuthUser) {
    const url = `${config().PUBLIC_API_ORIGIN || config().WEB_ORIGIN}/api/calendar/feed/${await this.feedToken(u.id)}.ics`;
    return { url, webcal: url.replace(/^https?:/, 'webcal:') };
  }

  /** Makes a new link; calendars still using the old one stop updating. */
  @Post('feed-url/rotate')
  @UseGuards(RequireUser)
  async rotate(@CurrentUser() u: AuthUser) {
    await this.prisma.calendarFeed.upsert({ where: { userId: u.id }, update: { version: { increment: 1 } }, create: { userId: u.id, version: 2 } });
    return this.feedUrl(u);
  }

  /** Everything on the person's calendar between two dates. */
  private async items(userId: string, from: Date, to: Date) {
    const [attending, meetings, agenda] = await Promise.all([
      this.prisma.eventAttendance.findMany({ where: { userId, status: { in: [...ATTENDING, 'WAITLISTED'] }, event: { startsAt: { gte: from, lte: to } } }, include: { event: true } }),
      this.prisma.meeting.findMany({ where: { OR: [{ organizerId: userId }, { inviteeId: userId }], startsAt: { gte: from, lte: to } }, include: { organizer: person, invitee: person } }),
      // Agendas of Go Vilnius visits where the person is a delegate, once shared: only the items the visitor sees, and only those with a time.
      this.prisma.agendaItem.findMany({ where: { vipVisible: true, startTime: { not: null }, date: { gte: new Date(from.getTime() - 86_400_000), lte: to },
        visit: { shareTokenHash: { not: null }, status: { not: 'CANCELLED' }, delegates: { some: { userId } } } }, include: { visit: { select: { id: true, company: true } } } }),
    ]);
    const web = config().WEB_ORIGIN;
    const events = attending.map((a) => ({ kind: 'event' as const, id: a.eventId, title: a.event.title, startsAt: a.event.startsAt, endsAt: a.event.endsAt ?? new Date(a.event.startsAt.getTime() + 2 * 3600_000),
      location: [a.event.venueName, a.event.city].filter(Boolean).join(', '), status: a.event.cancelledAt ? 'CANCELLED' : a.status, link: `${web}/events/${a.eventId}`, updated: a.event.updatedAt, sequence: 0 }));
    const mtgs = meetings.map((m) => {
      const other = m.organizerId === userId ? m.invitee : m.organizer;
      return { kind: 'meeting' as const, id: m.id, title: `Meeting with ${other.displayName}`, startsAt: m.startsAt, endsAt: m.endsAt,
        location: m.mode === 'ONLINE' ? m.onlineUrl ?? 'Online' : m.location ?? '', status: m.status, link: `${web}/calendar`, updated: m.updatedAt, sequence: m.sequence,
        mine: m.organizerId === userId, with: { id: other.id, displayName: other.displayName }, note: m.note, mode: m.mode };
    });
    const visitItems = agenda.map((v) => {
      const at = (hhmm: string) => fromZonedTime(`${v.date.toISOString().slice(0, 10)}T${hhmm}:00`, 'Europe/Vilnius');
      const startsAt = at(v.startTime!);
      const endsAt = v.endTime && at(v.endTime) > startsAt ? at(v.endTime) : new Date(startsAt.getTime() + 3600_000);
      return { kind: 'visit' as const, id: v.id, title: `${v.title} (${v.visit.company})`, startsAt, endsAt, location: v.location ?? '', status: 'CONFIRMED',
        link: `${web}/visits/${v.visit.id}`, updated: v.updatedAt, sequence: 0, note: v.publicNote };
    }).filter((v) => v.startsAt >= from && v.startsAt <= to);
    return [...events, ...mtgs, ...visitItems].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
  }

  @Get('agenda')
  @UseGuards(RequireUser)
  agenda(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const start = from ? new Date(from) : new Date(Date.now() - 7 * 86_400_000);
    const end = to ? new Date(to) : new Date(Date.now() + 120 * 86_400_000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() - start.getTime() > 400 * 86_400_000) throw new BadRequestException('Choose a range of up to 400 days.');
    return this.items(u.id, start, end);
  }

  /** Public, but only with the secret link; works in any calendar app that can subscribe to a URL. */
  @Get('feed/:token')
  @Limit.tokenLink()
  async feed(@Param('token') raw: string, @Res() res: Response) {
    const [userId, version, mac] = raw.replace(/\.ics$/, '').split('.');
    const feed = userId ? await this.prisma.calendarFeed.findUnique({ where: { userId }, include: { user: { select: { status: true } } } }) : null;
    const expected = feed ? this.sign(feed.userId, feed.version) : '';
    const ok = !!feed && String(feed.version) === version && !!mac && mac.length === expected.length && timingSafeEqual(Buffer.from(mac), Buffer.from(expected)) && feed.user.status === 'ACTIVE';
    if (!ok) throw new NotFoundException('This calendar link is not valid any more. Get a new one from your Baltic Nexus calendar page.');
    const items = await this.items(feed!.userId, new Date(Date.now() - 30 * 86_400_000), new Date(Date.now() + 365 * 86_400_000));
    const ics: IcsItem[] = items.filter((i) => i.status !== 'DECLINED').map((i) => ({
      uid: i.kind === 'visit' ? `visit-item-${i.id}@baltic-nexus` : `${i.kind}-${i.id}@baltic-nexus`, start: i.startsAt, end: i.endsAt, title: i.title, location: i.location, url: i.link, updated: i.updated, sequence: i.sequence,
      ...(i.kind === 'visit' && i.note ? { description: i.note } : {}),
      status: i.status === 'CANCELLED' ? 'CANCELLED' : i.status === 'WAITLISTED' || i.status === 'PROPOSED' ? 'TENTATIVE' : 'CONFIRMED',
    }));
    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('cache-control', 'private, max-age=300');
    res.send(buildCalendar('Baltic Nexus', ics));
  }
}

/** What the dashboard shows on one screen. */
@Controller('dashboard')
@UseGuards(RequireUser)
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async get(@CurrentUser() u: AuthUser) {
    const now = new Date();
    const [attending, meetings, requests, proposals, profile, feedback, steps] = await Promise.all([
      this.prisma.eventAttendance.findMany({ where: { userId: u.id, status: { in: [...ATTENDING, 'WAITLISTED'] }, event: { startsAt: { gte: new Date(now.getTime() - 3 * 3600_000) } } },
        include: { event: { select: { id: true, title: true, startsAt: true, venueName: true, city: true, origin: true, cancelledAt: true } } }, orderBy: { event: { startsAt: 'asc' } }, take: 5 }),
      this.prisma.meeting.findMany({ where: { OR: [{ organizerId: u.id }, { inviteeId: u.id }], status: { in: ['ACCEPTED', 'PROPOSED'] }, endsAt: { gte: now } }, orderBy: { startsAt: 'asc' }, take: 5,
        include: { organizer: { select: { id: true, displayName: true } }, invitee: { select: { id: true, displayName: true } } } }),
      this.prisma.connection.count({ where: { addresseeId: u.id, status: 'PENDING' } }),
      this.prisma.meeting.count({ where: { inviteeId: u.id, status: 'PROPOSED', endsAt: { gte: now } } }),
      this.prisma.profile.findUnique({ where: { userId: u.id }, select: { interests: true, goals: true, headline: true, city: true } }),
      this.prisma.feedbackRequest.count({ where: { userId: u.id, respondedAt: null, expiresAt: { gt: now } } }),
      this.gettingStarted(u),
    ]);
    const [connections, attendingCount, meetingsThisWeek] = await Promise.all([
      this.prisma.connection.count({ where: { OR: [{ requesterId: u.id }, { addresseeId: u.id }], status: 'ACCEPTED' } }),
      this.prisma.eventAttendance.count({ where: { userId: u.id, status: { in: [...ATTENDING] }, event: { startsAt: { gte: now } } } }),
      this.prisma.meeting.count({ where: { OR: [{ organizerId: u.id }, { inviteeId: u.id }], status: 'ACCEPTED', startsAt: { gte: now, lte: new Date(now.getTime() + 7 * 86_400_000) } } }),
    ]);
    const going = new Set(attending.map((a) => a.event.id));
    const suggested = (await matchEvents(this.prisma, { cities: ['Vilnius'], audienceTags: [], topicTags: profile?.interests ?? [], formats: [], languages: [] }, 30))
      .filter((e) => !going.has(e.id)).slice(0, 5);
    return {
      attending: attending.map((a) => ({ status: a.status, ...a.event })),
      meetings: meetings.map((m) => ({ id: m.id, startsAt: m.startsAt, endsAt: m.endsAt, status: m.status, location: m.location, mode: m.mode, with: m.organizerId === u.id ? m.invitee : m.organizer, needsAnswer: m.inviteeId === u.id && m.status === 'PROPOSED' })),
      pendingConnectionRequests: requests, pendingMeetingProposals: proposals, pendingFeedback: feedback, suggestedEvents: suggested,
      pendingIdeaRequests: steps.pendingIdeaRequests,
      stats: { connections, upcomingEvents: attendingCount, meetingsThisWeek },
      checklist: {
        profile: !!(profile?.headline && profile.city), interestsAndGoals: !!(profile?.interests.length && profile.goals.length),
        role: u.accountType !== 'GENERAL' || steps.applied, organization: steps.organization, eventRegistered: steps.eventRegistered, connected: steps.connected,
        ideaPosted: u.accountType === 'STARTUP' || u.accountType === 'ENTREPRENEUR' ? steps.ideaPosted : null,
      },
    };
  }

  /** Facts behind the "Get started" checklist, read from the person's real data. */
  private async gettingStarted(u: AuthUser) {
    const [applied, organization, eventRegistered, connected, ideaPosted, pendingIdeaRequests] = await Promise.all([
      this.prisma.roleApplication.count({ where: { userId: u.id, status: { in: ['PENDING', 'APPROVED'] } } }),
      this.prisma.organizationMember.count({ where: { userId: u.id, status: 'ACTIVE' } }),
      this.prisma.eventAttendance.count({ where: { userId: u.id, status: { in: [...ATTENDING, 'WAITLISTED'] } } }),
      this.prisma.connection.count({ where: { OR: [{ requesterId: u.id }, { addresseeId: u.id }], status: 'ACCEPTED' } }),
      this.prisma.idea.count({ where: { authorUserId: u.id, status: { not: 'REMOVED' } } }),
      this.prisma.contactRequest.count({ where: { status: 'PENDING', idea: { authorUserId: u.id } } }),
    ]);
    return { applied: applied > 0, organization: organization > 0, eventRegistered: eventRegistered > 0, connected: connected > 0, ideaPosted: ideaPosted > 0, pendingIdeaRequests };
  }
}

@Module({ imports: [NetworkModule], controllers: [MeetingsController, CalendarController, DashboardController] })
export class CalendarModule {}
