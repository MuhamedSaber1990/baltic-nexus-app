import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { formatInTimeZone } from 'date-fns-tz';
import { csvCell } from '../reports/reports.module.js';
import { z } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireAdmin, type AuthUser } from '../common/auth.js';
import { AuditService } from '../common/audit.service.js';
import { IngestionService } from './ingestion.service.js';
import { EVENT_CITIES, countryOf } from './taxonomy.js';
import { crawlConfigSchema } from './adapters/crawl.js';
import { QueueService } from '../queue/queue.service.js';
import { config } from '../config.js';

const sourceBody = z.object({
  name: z.string().min(2), type: z.enum(['ICAL', 'RSS', 'API', 'PARTNER_FEED', 'ORGANIZER_SUBMISSION', 'MANUAL', 'CRAWL']),
  adapter: z.enum(['startup-lithuania', 'generic-rss', 'ical', 'crawl', 'generic']).default('generic'), url: z.url().optional(),
  termsUrl: z.url().optional(), termsNote: z.string().max(500).optional(), attributionText: z.string().max(200).optional(),
  fetchIntervalMinutes: z.number().int().min(15).max(10080).default(1440),
  crawlConfig: crawlConfigSchema.optional(),
}).refine((b) => b.type !== 'CRAWL' || (b.adapter === 'crawl' && !!b.url), { message: 'A crawl source needs the crawl reader and a listing URL', path: ['url'] });
const crawlPatch = crawlConfigSchema.partial();
const statusBody = z.object({ status: z.enum(['APPROVED', 'PAUSED', 'REJECTED', 'CANDIDATE']), termsChecked: z.boolean().optional() });
const eventPatch = z.object({
  title: z.string().min(3).optional(), summary: z.string().max(800).nullable().optional(), startsAt: z.coerce.date().optional(), endsAt: z.coerce.date().nullable().optional(),
  city: z.enum(EVENT_CITIES).optional(), venueName: z.string().max(200).nullable().optional(), format: z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']).optional(),
  priceType: z.enum(['FREE', 'PAID', 'UNKNOWN']).optional(), language: z.string().optional(), audienceTags: z.array(z.string()).optional(), topicTags: z.array(z.string()).optional(),
  organizerName: z.string().nullable().optional(), status: z.enum(['PUBLISHED', 'UNPUBLISHED', 'CANCELLED', 'PENDING_REVIEW']).optional(),
  address: z.string().max(300).nullable().optional(), canonicalUrl: z.url().max(500).nullable().optional(),
  organizerPageId: z.string().uuid().nullable().optional(),
}).refine((b) => !(b.startsAt && b.endsAt) || b.endsAt > b.startsAt, { message: 'The end must be after the start', path: ['endsAt'] });
const heldPublish = z.object({ city: z.enum(EVENT_CITIES), venueName: z.string().max(200).optional(), startsAt: z.coerce.date().optional(), endsAt: z.coerce.date().optional(), title: z.string().optional() });

@Controller('admin/events')
@UseGuards(RequireAdmin)
export class EventsAdminController {
  constructor(private readonly prisma: PrismaService, private readonly ingestion: IngestionService, private readonly audit: AuditService, private readonly queue: QueueService) {}

  // ---------- Source register
  @Get('sources')
  sources() { return this.prisma.eventSource.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }] }); }

  @Post('sources')
  async createSource(@Body(new ZodPipe(sourceBody)) b: z.infer<typeof sourceBody>, @CurrentUser() u: AuthUser) {
    const s = await this.prisma.eventSource.create({ data: { ...b, status: 'CANDIDATE' } });
    await this.audit.record(`user:${u.id}`, 'source.create', 'EventSource', s.id, { name: s.name });
    return s;
  }

  /** Approving requires a recorded terms check. */
  @Post('sources/:id/status')
  async setStatus(@Param('id') id: string, @Body(new ZodPipe(statusBody)) b: z.infer<typeof statusBody>, @CurrentUser() u: AuthUser) {
    const s = await this.prisma.eventSource.findUnique({ where: { id } });
    if (!s) throw new NotFoundException();
    if (b.status === 'APPROVED' && !s.termsCheckedAt && !b.termsChecked) throw new BadRequestException('Record the terms check before approving this source.');
    const updated = await this.prisma.eventSource.update({ where: { id }, data: {
      status: b.status, ...(b.termsChecked ? { termsCheckedAt: new Date() } : {}), ...(b.status === 'APPROVED' ? { approvedAt: new Date(), approvedByUserId: u.id } : {}),
    } });
    await this.audit.record(`user:${u.id}`, 'source.status', 'EventSource', id, { from: s.status, to: b.status });
    return updated;
  }

  /** Every fetch of every source, one row each, for the evaluation spreadsheets. Declared before the :id routes. */
  @Get('sources/runs.csv')
  async runsCsv(@CurrentUser() u: AuthUser, @Res() res: Response) {
    const runs = await this.prisma.auditEvent.findMany({ where: { action: 'source.fetch' }, orderBy: { createdAt: 'asc' } });
    const sources = new Map((await this.prisma.eventSource.findMany({ select: { id: true, name: true, type: true, adapter: true } })).map((x) => [x.id, x]));
    const rows = [['Run (Vilnius time)', 'Source', 'Type', 'Reader', 'Items', 'Published', 'To review', 'Merged', 'Held', 'Updated', 'Unchanged',
      'Listings', 'Pages', 'Skipped by robots', 'Parse failures', 'Fetch errors', 'Past', 'Without date', 'Excluded', 'Stopped at time budget']];
    for (const r of runs) {
      const c = (r.context ?? {}) as { items?: number; counts?: Record<string, number>; crawl?: Record<string, number | boolean> | null };
      const src = sources.get(r.recordId);
      const n = (v: unknown) => (v == null ? '' : String(v));
      rows.push([formatInTimeZone(r.createdAt, 'Europe/Vilnius', 'yyyy-MM-dd HH:mm'), src?.name ?? r.recordId, src?.type ?? '', src?.adapter ?? '', n(c.items),
        ...['published', 'review', 'merged', 'held', 'updated', 'unchanged'].map((k) => n(c.counts?.[k])),
        ...['listings', 'pagesFetched', 'skippedRobots', 'parseFailures', 'fetchErrors', 'past', 'noDate', 'excluded'].map((k) => n(c.crawl?.[k])), c.crawl ? (c.crawl.budgetHit ? 'yes' : 'no') : '']);
    }
    await this.audit.record(`user:${u.id}`, 'report.source_runs.export', 'Report', 'source-runs', { rows: rows.length - 1 });
    sendCsv(res, `source-runs-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  /** The last runs of one source, newest first. */
  @Get('sources/:id/runs')
  async runs(@Param('id') id: string) {
    const runs = await this.prisma.auditEvent.findMany({ where: { action: 'source.fetch', recordId: id }, orderBy: { createdAt: 'desc' }, take: 50 });
    return runs.map((r) => ({ at: r.createdAt, ...((r.context ?? {}) as object) }));
  }

  /** Changes the crawl settings of a source; fields left out keep their value. */
  @Patch('sources/:id/crawl')
  async setCrawl(@Param('id') id: string, @Body(new ZodPipe(crawlPatch)) b: z.infer<typeof crawlPatch>, @CurrentUser() u: AuthUser) {
    const s = await this.prisma.eventSource.findUnique({ where: { id } });
    if (!s) throw new NotFoundException();
    if (s.type !== 'CRAWL') throw new BadRequestException('Only crawl sources have crawl settings.');
    const merged = crawlConfigSchema.parse({ ...((s.crawlConfig as object | null) ?? {}), ...b });
    const updated = await this.prisma.eventSource.update({ where: { id }, data: { crawlConfig: merged } });
    await this.audit.record(`user:${u.id}`, 'source.crawl_settings', 'EventSource', id, { fields: Object.keys(b) });
    return updated;
  }

  @Post('sources/:id/withdraw')
  withdraw(@Param('id') id: string, @CurrentUser() u: AuthUser) { return this.ingestion.withdrawSource(id, `user:${u.id}`); }

  /** Feeds are fetched while you wait. A crawl reads many pages with pauses between them, so it runs as a job. */
  @Post('sources/:id/fetch')
  async fetchNow(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    const s = await this.prisma.eventSource.findUnique({ where: { id } });
    if (!s || s.status !== 'APPROVED' || !s.url) throw new BadRequestException('Only Approved sources with a URL can be fetched.');
    if (s.type === 'CRAWL') {
      try {
        await this.queue.add('events.fetch', { sourceId: id }, { jobId: `fetch-${id}-manual-${Date.now()}`, attempts: 1 });
      } catch (e) {
        // With inline jobs the crawl itself ran here; its failure is already on the source and with the admins.
        if (!config().JOBS_INLINE) throw e;
      }
      await this.audit.record(`user:${u.id}`, 'source.fetch_now', 'EventSource', id);
      return { queued: true as const };
    }
    const r = await this.ingestion.fetchSource(id);
    if (r.skipped) throw new BadRequestException('Only Approved sources with a URL can be fetched.');
    return r;
  }

  // ---------- Review queue: pending events and held imports
  @Get('review')
  async review() {
    const [pending, held, reports] = await Promise.all([
      this.prisma.event.findMany({ where: { status: 'PENDING_REVIEW' }, orderBy: { startsAt: 'asc' }, include: { links: { include: { source: { select: { name: true } } } } } }),
      this.prisma.rawEventRecord.findMany({ where: { status: 'HELD', NOT: { holdReason: { startsWith: 'Dismissed' } } }, orderBy: { startsAt: 'asc' }, include: { source: { select: { name: true } } } }),
      this.prisma.eventReport.findMany({ where: { status: 'OPEN' }, include: { event: { select: { id: true, title: true } } }, orderBy: { createdAt: 'desc' } }),
    ]);
    return { pending, held, reports };
  }

  @Patch(':id')
  async edit(@Param('id') id: string, @Body(new ZodPipe(eventPatch)) b: z.infer<typeof eventPatch>, @CurrentUser() u: AuthUser) {
    // Changing the organizer organization also changes the name shown on the listing.
    if (b.organizerPageId) {
      const org = await this.prisma.organization.findFirst({ where: { id: b.organizerPageId, status: 'ACTIVE' }, select: { name: true } });
      if (!org) throw new NotFoundException('That organization does not exist.');
      b.organizerName = org.name;
    }
    const e = await this.prisma.event.update({ where: { id }, data: {
      ...b, ...(b.city ? { country: countryOf(b.city) } : {}), ...(b.status === 'PUBLISHED' ? { publishedAt: new Date() } : {}),
    } });
    await this.audit.record(`user:${u.id}`, 'event.edit', 'Event', id, { fields: Object.keys(b) });
    return e;
  }

  /** Publish a held import after the admin supplies what was missing (usually the city). */
  @Post('held/:rawId/publish')
  async publishHeld(@Param('rawId') rawId: string, @Body(new ZodPipe(heldPublish)) b: z.infer<typeof heldPublish>, @CurrentUser() u: AuthUser) {
    const raw = await this.prisma.rawEventRecord.findUnique({ where: { id: rawId } });
    if (!raw || raw.status !== 'HELD') throw new NotFoundException();
    const startsAt = b.startsAt ?? raw.startsAt;
    if (!startsAt) throw new BadRequestException('A start date is required.');
    const e = await this.prisma.$transaction(async (tx) => {
      const ev = await tx.event.create({ data: { title: b.title ?? raw.title, startsAt, endsAt: b.endsAt ?? raw.endsAt, city: b.city, country: countryOf(b.city),
        venueName: b.venueName ?? raw.venueName, organizerName: raw.organizerName, canonicalUrl: raw.url, summary: raw.textExcerpt?.slice(0, 260),
        status: 'PUBLISHED', publishedAt: new Date(), audienceTags: ['Startups'], topicTags: ['Community and networking'] } });
      await tx.eventSourceLink.create({ data: { eventId: ev.id, sourceId: raw.sourceId, rawEventRecordId: raw.id, sourceUrl: raw.url } });
      await tx.rawEventRecord.update({ where: { id: raw.id }, data: { status: 'PUBLISHED', canonicalEventId: ev.id, holdReason: null } });
      await this.audit.record(`user:${u.id}`, 'event.publish_held', 'Event', ev.id, { rawId }, tx);
      return ev;
    });
    return e;
  }

  @Post('held/:rawId/dismiss')
  async dismissHeld(@Param('rawId') rawId: string, @CurrentUser() u: AuthUser) {
    const raw = await this.prisma.rawEventRecord.update({ where: { id: rawId }, data: { holdReason: `Dismissed by admin` } });
    await this.audit.record(`user:${u.id}`, 'event.dismiss_held', 'RawEventRecord', rawId);
    return raw;
  }

  @Post('reports/:id/resolve')
  async resolveReport(@Param('id') id: string, @Body(new ZodPipe(z.object({ outcome: z.enum(['RESOLVED', 'DISMISSED']) }))) b: { outcome: 'RESOLVED' | 'DISMISSED' }) {
    return this.prisma.eventReport.update({ where: { id }, data: { status: b.outcome, resolvedAt: new Date() } });
  }

  // ---------- Duplicates
  /**
   * Every duplicate decision for the evaluation: pairs the score put up for review (with the second opinion and the
   * admin's decision) and the pairs merged automatically at 0.9 or more. One row per pair.
   */
  @Get('duplicates/export.csv')
  async duplicatesCsv(@CurrentUser() u: AuthUser, @Res() res: Response) {
    const local = (d: Date | null | undefined) => (d ? formatInTimeZone(d, 'Europe/Vilnius', 'yyyy-MM-dd HH:mm') : '');
    const rows = [['Created (Vilnius time)', 'Decision', 'Decided by', 'Decided at', 'Score', 'Title similarity', 'Time proximity', 'Venue or organizer match',
      'Second opinion', 'Second opinion confidence', 'Second opinion model', 'Event A', 'A starts', 'A city', 'A sources', 'Event B', 'B starts', 'B city', 'B sources']];
    const candidates = await this.prisma.duplicateCandidate.findMany({ orderBy: { createdAt: 'asc' } });
    const eventIds = new Set(candidates.flatMap((c) => [c.eventAId, c.eventBId]));
    const autoMerges = await this.prisma.auditEvent.findMany({ where: { action: 'event.auto_merge' }, orderBy: { createdAt: 'asc' } });
    for (const m of autoMerges) eventIds.add(m.recordId);
    const events = new Map((await this.prisma.event.findMany({ where: { id: { in: [...eventIds] } }, include: { links: { include: { source: { select: { name: true } } } } } })).map((e) => [e.id, e]));
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: candidates.map((c) => c.reviewedByUserId).filter((x): x is string => !!x) } }, select: { id: true, displayName: true } })).map((x) => [x.id, x.displayName]));
    const ev = (id: string) => { const e = events.get(id); return e ? [e.title, local(e.startsAt), e.city, e.links.map((l) => l.source.name).join('; ')] : ['(deleted)', '', '', '']; };
    for (const c of candidates) {
      const r = c.matchReasons as { titleSimilarity?: number; timeProximity?: number; venueOrOrganizerMatch?: number };
      const decision = c.status === 'MERGED' ? (c.automatic ? 'merged by second opinion' : 'merged by admin') : c.status === 'NOT_DUPLICATE' ? 'kept separate by admin' : 'pending';
      rows.push([local(c.createdAt), decision, c.reviewedByUserId ? users.get(c.reviewedByUserId) ?? '' : c.automatic ? 'system' : '', local(c.reviewedAt), String(c.score),
        String(r.titleSimilarity ?? ''), String(r.timeProximity ?? ''), String(r.venueOrOrganizerMatch ?? ''), c.aiVerdict ?? '', c.aiConfidence == null ? '' : String(c.aiConfidence), c.aiModel ?? '',
        ...ev(c.eventAId), ...ev(c.eventBId)]);
    }
    const raws = new Map((await this.prisma.rawEventRecord.findMany({ where: { id: { in: autoMerges.map((m) => (m.context as { rawEventRecordId?: string } | null)?.rawEventRecordId).filter((x): x is string => !!x) } },
      select: { id: true, title: true, startsAt: true, city: true, source: { select: { name: true } } } })).map((x) => [x.id, x]));
    for (const m of autoMerges) {
      const c = (m.context ?? {}) as { rawEventRecordId?: string; score?: number; reasons?: { titleSimilarity?: number; timeProximity?: number; venueOrOrganizerMatch?: number } };
      const raw = c.rawEventRecordId ? raws.get(c.rawEventRecordId) : undefined;
      rows.push([local(m.createdAt), 'merged automatically', 'system', local(m.createdAt), String(c.score ?? ''), String(c.reasons?.titleSimilarity ?? ''), String(c.reasons?.timeProximity ?? ''),
        String(c.reasons?.venueOrOrganizerMatch ?? ''), '', '', '', ...ev(m.recordId), raw?.title ?? '(feed item)', local(raw?.startsAt), raw?.city ?? '', raw?.source.name ?? '']);
    }
    await this.audit.record(`user:${u.id}`, 'report.duplicates.export', 'Report', 'duplicates', { rows: rows.length - 1 });
    sendCsv(res, `duplicate-decisions-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  }

  @Get('duplicates')
  async duplicates() {
    const rows = await this.prisma.duplicateCandidate.findMany({ where: { status: 'PENDING' }, orderBy: { score: 'desc' } });
    const ids = rows.flatMap((r) => [r.eventAId, r.eventBId]);
    const events = await this.prisma.event.findMany({ where: { id: { in: ids } }, include: { links: { include: { source: { select: { name: true } } } } } });
    const byId = new Map(events.map((e) => [e.id, e]));
    const recentMerges = await this.prisma.auditEvent.findMany({ where: { action: { in: ['event.merge', 'event.auto_merge'] } }, orderBy: { createdAt: 'desc' }, take: 10 });
    const titles = new Map((await this.prisma.event.findMany({ where: { id: { in: recentMerges.map((m) => m.recordId) } }, select: { id: true, title: true } })).map((e) => [e.id, e.title]));
    return {
      pending: rows.map((r) => ({ ...r, a: byId.get(r.eventAId), b: byId.get(r.eventBId) })),
      recentMerges: recentMerges.map((m) => ({ ...m, title: titles.get(m.recordId) })),
    };
  }

  /** Keep the earlier-created event; the other one's sources move to it. */
  @Post('duplicates/:id/merge')
  async merge(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    const d = await this.prisma.duplicateCandidate.findUnique({ where: { id } });
    if (!d || d.status !== 'PENDING') throw new NotFoundException();
    const [a, b] = await Promise.all([this.prisma.event.findUniqueOrThrow({ where: { id: d.eventAId } }), this.prisma.event.findUniqueOrThrow({ where: { id: d.eventBId } })]);
    if (a.origin === 'NATIVE' && b.origin === 'NATIVE') throw new BadRequestException('Two native events cannot be merged. Cancel the extra one instead.');
    // A native event always survives a merge; otherwise the earlier one does.
    const [keep, drop] = b.origin === 'NATIVE' ? [b, a] : a.origin === 'NATIVE' ? [a, b] : a.createdAt <= b.createdAt ? [a, b] : [b, a];
    return this.ingestion.merge(keep.id, drop.id, `user:${u.id}`, d.id);
  }

  @Post('duplicates/:id/keep')
  async keepSeparate(@Param('id') id: string, @CurrentUser() u: AuthUser) {
    const d = await this.prisma.duplicateCandidate.update({ where: { id }, data: { status: 'NOT_DUPLICATE', reviewedAt: new Date(), reviewedByUserId: u.id } });
    // Pending events held only because of this pair can now be published.
    await this.prisma.event.updateMany({ where: { id: { in: [d.eventAId, d.eventBId] }, status: 'PENDING_REVIEW', submitterEmail: null }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
    await this.audit.record(`user:${u.id}`, 'event.keep_separate', 'DuplicateCandidate', id);
    return d;
  }

  @Post('merges/undo')
  async undo(@Body(new ZodPipe(z.object({ keepId: z.string(), dropId: z.string() }))) b: { keepId: string; dropId: string }, @CurrentUser() u: AuthUser) {
    await this.ingestion.undoMerge(b.keepId, b.dropId, `user:${u.id}`);
    return { ok: true };
  }
}

function sendCsv(res: Response, filename: string, rows: string[][]) {
  res.setHeader('content-type', 'text/csv; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('content-disposition', `attachment; filename="${filename}"`);
  res.send('\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'));
}
