import { Body, Controller, Delete, ForbiddenException, Get, HttpException, NotFoundException, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser, type AuthedRequest } from '../common/auth.js';
import { AUDIENCES, HUB_CITIES, TOPICS } from './taxonomy.js';
import type { Prisma } from '../generated/prisma/client.js';

const listQuery = z.object({
  city: z.string().optional(), country: z.string().optional(), audience: z.string().optional(), topic: z.string().optional(),
  format: z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']).optional(), price: z.enum(['FREE', 'PAID', 'UNKNOWN']).optional(),
  lang: z.string().optional(), q: z.string().max(100).optional(), days: z.coerce.number().int().min(1).max(365).optional(),
});

const submission = z.object({
  title: z.string().min(3).max(200), organizerName: z.string().min(2).max(120), city: z.enum(['Vilnius', 'Riga', 'Tallinn']),
  startsAt: z.coerce.date(), endsAt: z.coerce.date().optional(), venueName: z.string().max(200).optional(),
  canonicalUrl: z.url().max(500), format: z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']), priceType: z.enum(['FREE', 'PAID']),
  audienceTags: z.array(z.string()).max(6).default([]), topicTags: z.array(z.string()).max(4).default([]),
  summary: z.string().max(600).optional(), language: z.enum(['en', 'lt', 'lv', 'et']).default('en'),
  submitterEmail: z.email(), permissionConfirmed: z.literal(true),
});

const report = z.object({ reason: z.enum(['WRONG_DETAILS', 'CHANGED', 'CANCELLED', 'DUPLICATE', 'OTHER']), message: z.string().max(1000).optional(), email: z.email().optional() });

/** Small in-memory rate limit for public forms (X-04). */
const hits = new Map<string, number[]>();
function limit(key: string, max: number, windowMs: number) {
  const now = Date.now(); const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= max) throw new HttpException('Too many submissions. Please try again later.', 429);
  arr.push(now); hits.set(key, arr);
}

export function publicEvent(e: any, savedIds?: Set<string>) {
  return {
    id: e.id, title: e.title, summary: e.summary, startsAt: e.startsAt, endsAt: e.endsAt, timezone: e.timezone, city: e.city, country: e.country,
    venueName: e.venueName, format: e.format, priceType: e.priceType, language: e.language, audienceTags: e.audienceTags, topicTags: e.topicTags,
    organizerName: e.organizerName, canonicalUrl: e.canonicalUrl, lastCheckedAt: e.lastCheckedAt,
    sourceCount: e.links?.length ?? undefined,
    saved: savedIds ? savedIds.has(e.id) : undefined,
  };
}

@Controller('events')
export class EventsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('meta')
  meta() { return { cities: Object.keys(HUB_CITIES), audiences: AUDIENCES, topics: TOPICS }; }

  @Get()
  async list(@Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>, @CurrentUser() u?: AuthUser) {
    const where: Prisma.EventWhereInput = {
      status: 'PUBLISHED', mergedIntoId: null, OR: [{ endsAt: { gte: new Date() } }, { endsAt: null, startsAt: { gte: new Date(Date.now() - 6 * 3600_000) } }],
      ...(q.city ? { city: q.city } : {}), ...(q.country ? { country: q.country } : {}), ...(q.format ? { format: q.format } : {}),
      ...(q.price ? { priceType: q.price } : {}), ...(q.lang ? { language: q.lang } : {}),
      ...(q.audience ? { audienceTags: { has: q.audience } } : {}), ...(q.topic ? { topicTags: { has: q.topic } } : {}),
      ...(q.days ? { startsAt: { lte: new Date(Date.now() + q.days * 86_400_000) } } : {}),
      ...(q.q ? { AND: [{ OR: [{ title: { contains: q.q, mode: 'insensitive' } }, { organizerName: { contains: q.q, mode: 'insensitive' } }, { venueName: { contains: q.q, mode: 'insensitive' } }] }] } : {}),
    };
    const events = await this.prisma.event.findMany({ where, orderBy: { startsAt: 'asc' }, take: 200, include: { links: { select: { id: true } } } });
    const saved = u ? new Set((await this.prisma.eventSave.findMany({ where: { userId: u.id }, select: { eventId: true } })).map((s) => s.eventId)) : undefined;
    return events.map((e) => publicEvent(e, saved));
  }

  @Get(':id')
  async detail(@Param('id') id: string, @CurrentUser() u?: AuthUser) {
    const e = await this.prisma.event.findUnique({ where: { id }, include: { links: { include: { source: true } } } });
    if (!e || e.status !== 'PUBLISHED') {
      if (e?.mergedIntoId) return { redirectTo: e.mergedIntoId };
      throw new NotFoundException();
    }
    const saved = u ? await this.prisma.eventSave.findUnique({ where: { userId_eventId: { userId: u.id, eventId: id } } }) : null;
    return {
      ...publicEvent(e), saved: !!saved,
      sources: e.links.map((l) => ({ name: l.source.name, type: l.source.type, url: l.sourceUrl, attribution: l.source.attributionText, lastSeenAt: l.lastSeenAt })),
    };
  }

  @Get(':id/ics')
  async ics(@Param('id') id: string, @Res() res: Response) {
    const e = await this.prisma.event.findFirst({ where: { id, status: 'PUBLISHED' } });
    if (!e) throw new NotFoundException();
    const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const esc = (s: string) => s.replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Baltic Nexus//Events Hub//EN', 'BEGIN:VEVENT', `UID:${e.id}@baltic-nexus`,
      `DTSTAMP:${fmt(new Date())}`, `DTSTART:${fmt(e.startsAt)}`, `DTEND:${fmt(e.endsAt ?? new Date(e.startsAt.getTime() + 2 * 3600_000))}`,
      `SUMMARY:${esc(e.title)}`, `LOCATION:${esc(e.venueName && e.venueName.includes(e.city) ? e.venueName : [e.venueName, e.city].filter(Boolean).join(', '))}`, e.canonicalUrl ? `URL:${e.canonicalUrl}` : '',
      `DESCRIPTION:${esc((e.summary ?? '') + (e.canonicalUrl ? `\n${e.canonicalUrl}` : ''))}`, 'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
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
  async report(@Param('id') id: string, @Body(new ZodPipe(report)) b: z.infer<typeof report>, @Req() req: AuthedRequest) {
    limit(`report:${req.ip}`, 10, 3600_000);
    const e = await this.prisma.event.findUnique({ where: { id } });
    if (!e) throw new NotFoundException();
    await this.prisma.eventReport.create({ data: { eventId: id, reason: b.reason, message: b.message, reporterEmail: b.email, reporterUserId: req.user?.id } });
    return { ok: true };
  }

  /** Organizer submission: always waits for admin approval. Facebook or LinkedIn event links are stored as links only. */
  @Post('submissions')
  async submit(@Body(new ZodPipe(submission)) b: z.infer<typeof submission>, @Req() req: AuthedRequest) {
    limit(`submit:${req.ip}`, 5, 3600_000);
    if (b.endsAt && b.endsAt <= b.startsAt) throw new ForbiddenException('End must be after start');
    const src = await this.prisma.eventSource.findFirst({ where: { type: 'ORGANIZER_SUBMISSION' } });
    const e = await this.prisma.event.create({ data: {
      title: b.title, organizerName: b.organizerName, city: b.city, country: HUB_CITIES[b.city]!, startsAt: b.startsAt, endsAt: b.endsAt,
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
      ?? { cities: ['Vilnius'], audienceTags: [], topicTags: [], formats: [], languages: [], digestFrequency: 'NONE' };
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
    status: 'PUBLISHED', mergedIntoId: null, startsAt: { gte: new Date(), lte: new Date(Date.now() + days * 86_400_000) },
    ...(p.cities.length ? { city: { in: p.cities } } : {}), ...(p.formats.length ? { format: { in: p.formats as any } } : {}),
    ...(p.languages.length ? { language: { in: p.languages } } : {}),
  }, orderBy: { startsAt: 'asc' } });
  return events
    .map((e) => ({ e, matched: [...e.audienceTags.filter((a) => p.audienceTags.includes(a)), ...e.topicTags.filter((t) => p.topicTags.includes(t))] }))
    .filter((r) => r.matched.length > 0 || (!p.audienceTags.length && !p.topicTags.length))
    .map((r) => ({ ...publicEvent(r.e), matched: r.matched }));
}
