import { Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser, type AuthedRequest } from '../common/auth.js';
import { AUDIENCES, EVENT_CITIES, TOPICS, TOWN_NAMES, countryOf } from './taxonomy.js';
import { EventPlatformService } from './platform.service.js';
import { buildCalendar } from '../calendar/ics.js';
import { config } from '../config.js';
import { Limit } from '../common/rate-limit.js';
import type { Prisma } from '../generated/prisma/client.js';

/** One value or several (repeated parameters: ?topic=A&topic=B). */
const many = <T extends z.ZodType<string>>(item: T) => z.union([item, z.array(item).max(30)]).optional().transform((v) => (v == null ? [] : Array.isArray(v) ? v : [v]));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const listQuery = z.object({
  city: many(z.string().max(40)), country: z.string().optional(), audience: many(z.string().max(80)), topic: many(z.string().max(80)),
  format: many(z.enum(['IN_PERSON', 'ONLINE', 'HYBRID'])), price: many(z.enum(['FREE', 'PAID', 'UNKNOWN'])),
  lang: many(z.string().max(5)), q: z.string().max(100).optional(), days: z.coerce.number().int().min(1).max(365).optional(),
  /** Date range in Vilnius days, inclusive. */
  from: day, to: day,
  /** Paging. The list is short, so the default is the whole list; the total is sent in X-Total-Count. */
  limit: z.coerce.number().int().min(1).max(200).default(200), offset: z.coerce.number().int().min(0).default(0),
});

/** The UTC moment a Vilnius calendar day starts. */
function vilniusDayStart(d: string) {
  const guess = new Date(`${d}T00:00:00Z`);
  const local = new Date(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(guess).replace(' ', 'T') + 'Z');
  return new Date(guess.getTime() - (local.getTime() - guess.getTime()));
}

const submission = z.object({
  title: z.string().min(3).max(200), organizerName: z.string().min(2).max(120), city: z.enum(EVENT_CITIES),
  startsAt: z.coerce.date(), endsAt: z.coerce.date().optional(), venueName: z.string().max(200).optional(),
  canonicalUrl: z.url().max(500), format: z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']), priceType: z.enum(['FREE', 'PAID']),
  audienceTags: z.array(z.string()).max(6).default([]), topicTags: z.array(z.string()).max(4).default([]),
  summary: z.string().max(600).optional(), language: z.enum(['en', 'lt', 'lv', 'et']).default('en'),
  submitterEmail: z.email(), permissionConfirmed: z.literal(true),
  // Spam trap: hidden from people, filled in by bots.
  website: z.string().max(200).optional(),
});

const report = z.object({ reason: z.enum(['WRONG_DETAILS', 'CHANGED', 'CANCELLED', 'DUPLICATE', 'OTHER']), message: z.string().max(1000).optional(), email: z.email().optional() });

export function publicEvent(e: any, savedIds?: Set<string>) {
  return {
    id: e.id, title: e.title, summary: e.summary, startsAt: e.startsAt, endsAt: e.endsAt, allDay: e.allDay, timezone: e.timezone, city: e.city, country: e.country,
    venueName: e.venueName, format: e.format, priceType: e.priceType, language: e.language, audienceTags: e.audienceTags, topicTags: e.topicTags,
    organizerName: e.organizerName, canonicalUrl: e.canonicalUrl, lastCheckedAt: e.lastCheckedAt, origin: e.origin, visibility: e.visibility,
    capacity: e.capacity, cancelledAt: e.cancelledAt,
    sourceCount: e.links?.length ?? undefined,
    saved: savedIds ? savedIds.has(e.id) : undefined,
  };
}

@Controller('events')
export class EventsController {
  constructor(private readonly prisma: PrismaService, private readonly platform: EventPlatformService) {}

  @Get('meta')
  meta() { return { cities: EVENT_CITIES, towns: TOWN_NAMES, audiences: AUDIENCES, topics: TOPICS }; }

  @Get()
  async list(@Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>, @Res({ passthrough: true }) res: Response, @CurrentUser() u?: AuthUser) {
    const where: Prisma.EventWhereInput = {
      status: 'PUBLISHED', visibility: 'PUBLIC', mergedIntoId: null, OR: [{ endsAt: { gte: new Date() } }, { endsAt: null, startsAt: { gte: new Date(Date.now() - 6 * 3600_000) } }],
      ...(q.city.length ? { city: { in: q.city } } : {}), ...(q.country ? { country: q.country } : {}), ...(q.format.length ? { format: { in: q.format } } : {}),
      ...(q.price.length ? { priceType: { in: q.price } } : {}), ...(q.lang.length ? { language: { in: q.lang } } : {}),
      // Within a group any checked value matches; groups combine.
      ...(q.audience.length ? { audienceTags: { hasSome: q.audience } } : {}), ...(q.topic.length ? { topicTags: { hasSome: q.topic } } : {}),
      ...(q.days || q.from || q.to ? { startsAt: {
        ...(q.from ? { gte: vilniusDayStart(q.from) } : {}),
        ...(q.days || q.to ? { lte: new Date(Math.min(q.days ? Date.now() + q.days * 86_400_000 : Infinity, q.to ? vilniusDayStart(q.to).getTime() + 86_400_000 - 1 : Infinity)) } : {}),
      } } : {}),
      ...(q.q ? { AND: [{ OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { organizerName: { contains: q.q, mode: 'insensitive' } }, { venueName: { contains: q.q, mode: 'insensitive' } }] }] } : {}),
    };
    const [events, total] = await Promise.all([
      this.prisma.event.findMany({ where, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take: q.limit, skip: q.offset, include: { links: { select: { id: true } } } }),
      this.prisma.event.count({ where }),
    ]);
    res.setHeader('X-Total-Count', String(total));
    const saved = u ? new Set((await this.prisma.eventSave.findMany({ where: { userId: u.id }, select: { eventId: true } })).map((s) => s.eventId)) : undefined;
    return events.map((e) => publicEvent(e, saved));
  }

  @Get(':id')
  async detail(@Param('id') id: string, @CurrentUser() u?: AuthUser) {
    const e = await this.prisma.event.findUnique({ where: { id }, include: { links: { include: { source: true } }, organizerPage: { select: { slug: true, name: true } } } });
    if (e?.mergedIntoId) return { redirectTo: e.mergedIntoId };
    if (!e) throw new NotFoundException();
    const organizer = await this.platform.isOrganizer(u, e);
    // Organizers also see their events while they wait for approval, and after cancelling.
    // The person who added an event from a link also sees it while it waits for review.
    const addedByMe = !!u && e.createdByUserId === u.id && e.status === 'PENDING_REVIEW';
    if (e.status !== 'PUBLISHED' && !(organizer || addedByMe || (e.status === 'CANCELLED' && e.origin === 'NATIVE'))) throw new NotFoundException();
    if (e.visibility === 'PRIVATE' && !(await this.platform.canSeePrivate(u, e))) {
      return { id: e.id, title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, organizerName: e.organizerName, origin: e.origin, visibility: 'PRIVATE', restricted: true };
    }
    const [saved, mine, counts, invitation] = await Promise.all([
      u ? this.prisma.eventSave.findUnique({ where: { userId_eventId: { userId: u.id, eventId: id } } }) : null,
      this.platform.attendanceOf(id, u?.id),
      this.prisma.eventAttendance.groupBy({ by: ['status'], where: { eventId: id }, _count: true }),
      u ? this.prisma.eventInvite.findFirst({ where: { eventId: id, email: u.email, status: 'PENDING', expiresAt: { gt: new Date() } }, select: { id: true } }) : null,
    ]);
    const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
    return {
      ...publicEvent(e), saved: !!saved, status: e.status, address: e.address, waitlistEnabled: e.waitlistEnabled, registrationClosesAt: e.registrationClosesAt,
      guestListVisibility: e.guestListVisibility, organizerPage: e.organizerPage,
      attendance: { going: n('GOING') + n('REGISTERED') + n('CHECKED_IN'), registered: n('REGISTERED') + n('CHECKED_IN'), waitlisted: n('WAITLISTED'), checkedIn: n('CHECKED_IN') },
      mine: mine && mine.status !== 'CANCELLED' ? { status: mine.status, listed: mine.listed } : null,
      invited: !!invitation, isOrganizer: organizer,
      sources: e.links.map((l) => ({ name: l.source.name, type: l.source.type, url: l.sourceUrl, attribution: l.source.attributionText, lastSeenAt: l.lastSeenAt })),
    };
  }

  @Get(':id/ics')
  async ics(@Param('id') id: string, @Res() res: Response, @CurrentUser() u?: AuthUser) {
    const e = await this.prisma.event.findFirst({ where: { id, status: 'PUBLISHED' } });
    if (!e || (e.visibility === 'PRIVATE' && !(await this.platform.canSeePrivate(u, e)))) throw new NotFoundException();
    const body = buildCalendar(e.title, [{ uid: `event-${e.id}@baltic-nexus`, start: e.startsAt, end: e.endsAt ?? new Date(e.startsAt.getTime() + 2 * 3600_000), title: e.title,
      location: e.venueName && e.venueName.includes(e.city) ? e.venueName : [e.venueName, e.address, e.city].filter(Boolean).join(', '),
      description: e.summary, url: `${config().WEB_ORIGIN}/events/${e.id}`, status: e.cancelledAt ? 'CANCELLED' : 'CONFIRMED', updated: e.updatedAt }]);
    res.setHeader('content-type', 'text/calendar; charset=utf-8');
    res.setHeader('content-disposition', `attachment; filename="event-${e.id.slice(0, 8)}.ics"`);
    res.send(body);
  }

  @Post(':id/save') @UseGuards(RequireUser)
  async save(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    await this.prisma.eventSave.upsert({ where: { userId_eventId: { userId: u.id, eventId: id } }, update: {}, create: { userId: u.id, eventId: id } });
    return { saved: true };
  }

  @Delete(':id/save') @UseGuards(RequireUser)
  async unsave(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    await this.prisma.eventSave.deleteMany({ where: { userId: u.id, eventId: id } });
    return { saved: false };
  }

  @Post(':id/report')
  @Limit.report()
  async report(@Param('id') id: string, @Body(new ZodPipe(report)) b: z.infer<typeof report>, @Req() req: AuthedRequest) {
    const e = await this.prisma.event.findUnique({ where: { id } });
    if (!e) throw new NotFoundException();
    await this.prisma.eventReport.create({ data: { eventId: id, reason: b.reason, message: b.message, reporterEmail: b.email, reporterUserId: req.user?.id } });
    return { ok: true };
  }

  /** Organizer submission: always waits for admin approval. Facebook or LinkedIn event links are stored as links only. */
  @Post('submissions')
  @Limit.submission()
  async submit(@Body(new ZodPipe(submission)) b: z.infer<typeof submission>, @Req() req: AuthedRequest) {
    if (b.website) return { id: 'received', status: 'PENDING_REVIEW' }; // looks normal to the bot, stores nothing
    if (b.endsAt && b.endsAt <= b.startsAt) throw new ForbiddenException('End must be after start');
    const src = await this.prisma.eventSource.findFirst({ where: { type: 'ORGANIZER_SUBMISSION' } });
    const e = await this.prisma.event.create({ data: {
      title: b.title, organizerName: b.organizerName, city: b.city, country: countryOf(b.city), startsAt: b.startsAt, endsAt: b.endsAt,
      venueName: b.venueName, canonicalUrl: b.canonicalUrl, format: b.format, priceType: b.priceType, audienceTags: b.audienceTags, topicTags: b.topicTags,
      summary: b.summary, language: b.language, submitterEmail: b.submitterEmail, createdByUserId: req.user?.id, status: 'PENDING_REVIEW',
    } });
    if (src) await this.prisma.eventSourceLink.create({ data: { eventId: e.id, sourceId: src.id, sourceUrl: b.canonicalUrl } });
    return { id: e.id, status: e.status };
  }
}

const interests = z.object({
  cities: z.array(z.string()).max(3), audienceTags: z.array(z.string()).max(6), topicTags: z.array(z.string()).max(14),
  formats: z.array(z.enum(['IN_PERSON', 'ONLINE', 'HYBRID'])).max(3), languages: z.array(z.string()).max(4), digestFrequency: z.enum(['NONE', 'WEEKLY']),
});

/** Saved interests, "For you" and saved events for the signed-in user. */
@Controller('me')
@UseGuards(RequireUser)
export class InterestsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('interests')
  async get(@CurrentUser() u: AuthUser) {
    return (await this.prisma.eventInterestProfile.findUnique({ where: { userId: u.id } }))
      ?? { cities: [], audienceTags: [], topicTags: [], formats: [], languages: [], digestFrequency: 'NONE' };
  }

  @Put('interests')
  async put(@CurrentUser() u: AuthUser, @Body(new ZodPipe(interests)) b: z.infer<typeof interests>) {
    return this.prisma.eventInterestProfile.upsert({ where: { userId: u.id }, update: b, create: { userId: u.id, ...b } });
  }

  @Get('for-you')
  async forYou(@CurrentUser() u: AuthUser) {
    const p = await this.prisma.eventInterestProfile.findUnique({ where: { userId: u.id } });
    if (!p) return [];
    return matchEvents(this.prisma, p);
  }

  @Get('saved-events')
  async saved(@CurrentUser() u: AuthUser) {
    const s = await this.prisma.eventSave.findMany({ where: { userId: u.id, event: { status: 'PUBLISHED' } }, include: { event: true }, orderBy: { event: { startsAt: 'asc' } } });
    return s.map((x) => publicEvent(x.event, new Set([x.eventId])));
  }
}

export async function matchEvents(prisma: PrismaService, p: { cities: string[]; audienceTags: string[]; topicTags: string[]; formats: string[]; languages: string[] }, days = 60) {
  const events = await prisma.event.findMany({ where: {
    status: 'PUBLISHED', visibility: 'PUBLIC', mergedIntoId: null, startsAt: { gte: new Date(), lte: new Date(Date.now() + days * 86_400_000) },
    ...(p.cities.length ? { city: { in: p.cities } } : {}), ...(p.formats.length ? { format: { in: p.formats as any } } : {}),
    ...(p.languages.length ? { language: { in: p.languages } } : {}),
  }, orderBy: { startsAt: 'asc' } });
  return events
    .map((e) => ({ e, matched: [...e.audienceTags.filter((a) => p.audienceTags.includes(a)), ...e.topicTags.filter((t) => p.topicTags.includes(t))] }))
    .filter((r) => r.matched.length > 0 || (!p.audienceTags.length && !p.topicTags.length))
    .map((r) => ({ ...publicEvent(r.e), matched: r.matched }));
}
