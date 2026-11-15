import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { ADAPTERS } from './adapters/index.js';
import type { CrawlStats } from './adapters/crawl.js';
import { evaluate, placeOf, type NormalizedEvent } from './rules.js';
import { decide, judgePair } from './dedup.js';
import { suggestTags } from './taxonomy.js';
import type { Event, EventSource, Prisma } from '../generated/prisma/client.js';

type Outcome = 'published' | 'review' | 'merged' | 'held' | 'updated' | 'unchanged';
const SYSTEM = 'system:ingestion';

@Injectable()
export class IngestionService implements OnModuleInit {
  private readonly log = new Logger('Ingestion');
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService, private readonly audit: AuditService, private readonly mail: MailService) {}

  onModuleInit() {
    this.queue.register('events.fetch', (d: { sourceId: string }) => this.fetchSource(d.sourceId));
    this.queue.register('events.tick', () => this.tick());
  }

  /** Enqueue a fetch for every Approved automated source that is due. */
  async tick() {
    const sources = await this.prisma.eventSource.findMany({ where: { status: 'APPROVED', type: { in: ['ICAL', 'RSS', 'API', 'PARTNER_FEED', 'CRAWL'] } } });
    const now = Date.now();
    for (const s of sources) {
      const due = !s.lastFetchedAt || now - s.lastFetchedAt.getTime() >= s.fetchIntervalMinutes * 60_000;
      if (due) await this.queue.add('events.fetch', { sourceId: s.id }, { jobId: `fetch-${s.id}-${Math.floor(now / 600_000)}` });
    }
  }

  /** Fetch one source. The Approved check happens here, at run time, not when the job was queued. */
  async fetchSource(sourceId: string, adapters = ADAPTERS) {
    const src = await this.prisma.eventSource.findUnique({ where: { id: sourceId } });
    if (!src || src.status !== 'APPROVED' || !src.url) return { skipped: true as const };
    const adapter = adapters[src.adapter];
    if (!adapter) throw new Error(`Unknown adapter ${src.adapter}`);
    let items: NormalizedEvent[];
    let stats: CrawlStats | undefined;
    try {
      const res = await adapter(src);
      if (Array.isArray(res)) items = res; else { items = res.items; stats = res.stats; }
    } catch (e) {
      await this.prisma.eventSource.update({ where: { id: src.id }, data: { lastFetchedAt: new Date(), lastFetchStatus: `ERROR: ${String(e).slice(0, 200)}` } });
      await this.mail.alertAdmins(`source-${src.id}`, `Event source failed: ${src.name}`, `${String(e).slice(0, 500)}\n\nThe source keeps its existing events. Check Admin > Sources.`);
      throw e;
    }
    const counts: Record<Outcome, number> = { published: 0, review: 0, merged: 0, held: 0, updated: 0, unchanged: 0 };
    for (const item of items) counts[await this.processItem(src, item)]++;
    const crawl = stats ? ` · crawl: ${stats.listings} listings, ${stats.pagesFetched} pages, ${stats.skippedRobots} skipped by robots, ${stats.parseFailures} parse failures, ${stats.fetchErrors} fetch errors, ${stats.past} past, ${stats.noDate} without date${stats.excluded ? `, ${stats.excluded} excluded` : ''}${stats.budgetHit ? ', stopped at time budget' : ''}` : '';
    const status = `OK ${items.length} items: ${counts.published} published, ${counts.merged} merged, ${counts.review} to review, ${counts.held} held, ${counts.updated} updated${crawl}`;
    await this.prisma.eventSource.update({ where: { id: src.id }, data: { lastFetchedAt: new Date(), lastFetchStatus: status } });
    // One record per run, so the history of every source can be read back later.
    await this.audit.record(SYSTEM, 'source.fetch', 'EventSource', src.id, { items: items.length, counts, crawl: stats ? { ...stats } : null });
    this.log.log(`${src.name}: ${status}`);
    return { skipped: false as const, counts, stats };
  }

  async processItem(src: EventSource, read: NormalizedEvent, now = new Date()): Promise<Outcome> {
    // A date a reader could not make sense of counts as no date: the item is held, and the rest of the run goes on.
    const real = (d?: Date) => (d && !Number.isNaN(d.getTime()) ? d : undefined);
    const item: NormalizedEvent = { ...read, startsAt: real(read.startsAt), endsAt: real(read.endsAt) };
    const payloadHash = createHash('sha256').update(JSON.stringify(item)).digest('hex');
    const existing = await this.prisma.rawEventRecord.findUnique({ where: { sourceId_externalId: { sourceId: src.id, externalId: item.externalId } } });
    if (existing && existing.payloadHash === payloadHash && existing.processedAt) {
      if (existing.canonicalEventId) {
        await this.prisma.event.update({ where: { id: existing.canonicalEventId }, data: { lastCheckedAt: now } });
        await this.prisma.eventSourceLink.updateMany({ where: { eventId: existing.canonicalEventId, sourceId: src.id }, data: { lastSeenAt: now } });
      }
      return 'unchanged';
    }
    const verdict = evaluate(item, now);
    const place = placeOf(item);
    const city = place.city;
    const country = place.country ?? null;
    const rawData = {
      fetchedAt: now, payloadHash, title: item.title, url: item.url ?? null, startsAt: item.startsAt ?? null, endsAt: item.endsAt ?? null, allDay: item.allDay ?? false,
      venueName: item.venueName ?? null, city: city ?? null, country, organizerName: item.organizerName ?? null, isOnline: item.isOnline,
      textExcerpt: item.text.slice(0, 1500), processedAt: now,
    };
    const raw = await this.prisma.rawEventRecord.upsert({
      where: { sourceId_externalId: { sourceId: src.id, externalId: item.externalId } },
      create: { sourceId: src.id, externalId: item.externalId, ...rawData, status: 'REVIEW' },
      update: rawData,
    });

    if (!verdict.ok) {
      await this.prisma.rawEventRecord.update({ where: { id: raw.id }, data: { status: 'HELD', holdReason: verdict.reason } });
      if (raw.canonicalEventId) await this.prisma.event.update({ where: { id: raw.canonicalEventId }, data: { status: 'PENDING_REVIEW' } });
      return 'held';
    }

    // Known event whose source details changed: update it in place.
    if (raw.canonicalEventId) {
      await this.prisma.event.update({ where: { id: raw.canonicalEventId }, data: {
        title: item.title, startsAt: item.startsAt!, endsAt: item.endsAt ?? null, allDay: item.allDay ?? false, venueName: item.venueName ?? null, city: city!, country: country!, lastCheckedAt: now, outLinks: item.links ?? [],
      } });
      await this.prisma.rawEventRecord.update({ where: { id: raw.id }, data: { holdReason: null } });
      return 'updated';
    }

    const probe = { title: item.title, startsAt: item.startsAt!, allDay: item.allDay, city, venueName: item.venueName, organizerName: item.organizerName, url: item.url, links: item.links };
    const best = (await this.duplicateCandidates(probe))[0];
    if (best && decide(best.total) === 'MERGE') {
      await this.prisma.$transaction(async (tx) => {
        await tx.eventSourceLink.create({ data: { eventId: best.event.id, sourceId: src.id, rawEventRecordId: raw.id, sourceUrl: item.url ?? null } });
        await tx.rawEventRecord.update({ where: { id: raw.id }, data: { status: 'MERGED', canonicalEventId: best.event.id, holdReason: null } });
        await tx.event.update({ where: { id: best.event.id }, data: { lastCheckedAt: now } });
        await this.audit.record(SYSTEM, 'event.auto_merge', 'Event', best.event.id, { rawEventRecordId: raw.id, sourceId: src.id, score: best.total, reasons: best.reasons }, tx);
      });
      return 'merged';
    }

    const review = !!best && decide(best.total) === 'REVIEW';
    const tags = suggestTags(`${item.title} ${item.text}`);
    const event = await this.prisma.$transaction(async (tx) => {
      const ev = await tx.event.create({ data: {
        title: item.title, summary: summarize(item.text), startsAt: item.startsAt!, endsAt: item.endsAt ?? null, allDay: item.allDay ?? false, city: city!, country: country!,
        venueName: item.venueName ?? null, format: place.format, organizerName: item.organizerName ?? null, canonicalUrl: item.url ?? null, outLinks: item.links ?? [],
        audienceTags: tags.audiences, topicTags: tags.topics, language: guessLanguage(item.title + ' ' + item.text),
        status: review ? 'PENDING_REVIEW' : 'PUBLISHED', publishedAt: review ? null : now, lastCheckedAt: now,
      } });
      await tx.eventSourceLink.create({ data: { eventId: ev.id, sourceId: src.id, rawEventRecordId: raw.id, sourceUrl: item.url ?? null } });
      await tx.rawEventRecord.update({ where: { id: raw.id }, data: { status: review ? 'REVIEW' : 'PUBLISHED', canonicalEventId: ev.id, holdReason: null } });
      let candidateId: string | undefined;
      if (review && best) {
        const [a, b] = [ev.id, best.event.id].sort() as [string, string];
        candidateId = (await tx.duplicateCandidate.upsert({ where: { eventAId_eventBId: { eventAId: a, eventBId: b } }, update: {},
          create: { eventAId: a, eventBId: b, score: best.total, matchReasons: best.reasons } })).id;
      }
      return { ...ev, candidateId };
    });
    // A second opinion on the borderline pair, in the background.
    if (event.candidateId) await this.queue.add('ai.dedup', { candidateId: event.candidateId }, { jobId: `dedup-${event.candidateId}`, attempts: 1 }).catch(() => undefined);
    return event.status === 'PUBLISHED' ? 'published' : 'review';
  }

  /**
   * Same-local-date events in the same city scored against a probe, best first. Pairs already marked "not duplicate" are skipped.
   * A probe without a city (older callers) is compared with every city.
   */
  async duplicateCandidates(probe: { title: string; startsAt: Date; allDay?: boolean | null; city?: string | null; venueName?: string | null; organizerName?: string | null; url?: string | null; links?: string[] | null }, excludeId?: string) {
    const from = new Date(probe.startsAt.getTime() - 36 * 3600_000), to = new Date(probe.startsAt.getTime() + 36 * 3600_000);
    // The city is checked by judgePair, not here: a page that links to the probe's page is compared even when it names no city.
    const sameWindow = await this.prisma.event.findMany({ where: { status: { in: ['PUBLISHED', 'PENDING_REVIEW'] }, mergedIntoId: null, startsAt: { gte: from, lte: to }, ...(excludeId ? { id: { not: excludeId } } : {}) } });
    let rejected = new Set<string>();
    if (excludeId) {
      const nd = await this.prisma.duplicateCandidate.findMany({ where: { status: 'NOT_DUPLICATE', OR: [{ eventAId: excludeId }, { eventBId: excludeId }] } });
      rejected = new Set(nd.map((d) => (d.eventAId === excludeId ? d.eventBId : d.eventAId)));
    }
    return sameWindow
      .filter((e) => !rejected.has(e.id))
      .map((e) => ({ event: e, ...judgePair({ ...probe, city: probe.city ?? e.city }, { title: e.title, startsAt: e.startsAt, allDay: e.allDay, city: e.city, venueName: e.venueName, organizerName: e.organizerName, url: e.canonicalUrl, links: e.outLinks }) }))
      .filter((c) => c.compared)
      .sort((x, y) => y.total - x.total);
  }

  /** Merge drop into keep. Records exactly what moved so the merge can be undone. */
  async merge(keepId: string, dropId: string, actor: string, candidateId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const [keep, drop] = await Promise.all([tx.event.findUniqueOrThrow({ where: { id: keepId } }), tx.event.findUniqueOrThrow({ where: { id: dropId } })]);
      // A native event owns registrations, codes and invitations, so it can be kept but never merged away.
      if (drop.origin === 'NATIVE') throw new Error('A native event cannot be merged into another event; merge the imported copy into it instead.');
      const links = await tx.eventSourceLink.findMany({ where: { eventId: drop.id } });
      const raws = await tx.rawEventRecord.findMany({ where: { canonicalEventId: drop.id } });
      const saves = await tx.eventSave.findMany({ where: { eventId: drop.id } });
      await tx.eventSourceLink.updateMany({ where: { id: { in: links.map((l) => l.id) } }, data: { eventId: keep.id } });
      await tx.rawEventRecord.updateMany({ where: { id: { in: raws.map((r) => r.id) } }, data: { canonicalEventId: keep.id, status: 'MERGED' } });
      for (const s of saves) await tx.eventSave.upsert({ where: { userId_eventId: { userId: s.userId, eventId: keep.id } }, update: {}, create: { userId: s.userId, eventId: keep.id } });
      // People who said they attend the dropped copy now attend the kept event, unless they are already on it.
      const already = new Set((await tx.eventAttendance.findMany({ where: { eventId: keep.id }, select: { userId: true } })).map((a) => a.userId));
      const attendees = (await tx.eventAttendance.findMany({ where: { eventId: drop.id }, select: { userId: true } })).map((a) => a.userId).filter((id) => !already.has(id));
      for (const userId of attendees) await tx.eventAttendance.update({ where: { eventId_userId: { eventId: drop.id, userId } }, data: { eventId: keep.id } });
      const bookmarks = (await tx.personBookmark.findMany({ where: { eventId: drop.id }, select: { id: true } })).map((b) => b.id);
      await tx.personBookmark.updateMany({ where: { id: { in: bookmarks } }, data: { eventId: keep.id } });
      await tx.event.update({ where: { id: drop.id }, data: { status: 'UNPUBLISHED', mergedIntoId: keep.id } });
      if (keep.status === 'PENDING_REVIEW' && drop.status === 'PUBLISHED') await tx.event.update({ where: { id: keep.id }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
      const moved = { links: links.map((l) => l.id), raws: raws.map((r) => r.id), attendees, bookmarks, dropPreviousStatus: drop.status } as Prisma.InputJsonValue;
      if (candidateId) await tx.duplicateCandidate.update({ where: { id: candidateId }, data: { status: 'MERGED', reviewedAt: new Date(), reviewedByUserId: actor.startsWith('user:') ? actor.slice(5) : null, automatic: !actor.startsWith('user:') } });
      await this.audit.record(actor, 'event.merge', 'Event', keep.id, { dropId: drop.id, candidateId, moved }, tx);
      return { keep: keep.id, dropped: drop.id };
    });
  }

  /**
   * Withdraw a source, for example when its owner asks to be removed: stop fetching, unpublish events that only
   * this source listed, and remove its links from events other sources also list.
   */
  async withdrawSource(sourceId: string, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const src = await tx.eventSource.update({ where: { id: sourceId }, data: { status: 'REJECTED' } });
      const links = await tx.eventSourceLink.findMany({ where: { sourceId }, select: { id: true, eventId: true } });
      const eventIds = [...new Set(links.map((l) => l.eventId))];
      const others = await tx.eventSourceLink.groupBy({ by: ['eventId'], where: { eventId: { in: eventIds }, sourceId: { not: sourceId } } });
      const shared = new Set(others.map((o) => o.eventId));
      const onlyHere = eventIds.filter((id) => !shared.has(id));
      await tx.event.updateMany({ where: { id: { in: onlyHere }, status: { in: ['PUBLISHED', 'PENDING_REVIEW'] } }, data: { status: 'UNPUBLISHED' } });
      await tx.eventSourceLink.deleteMany({ where: { sourceId, eventId: { in: [...shared] } } });
      await this.audit.record(actor, 'source.withdraw', 'EventSource', sourceId, { name: src.name, unpublished: onlyHere.length, unlinked: shared.size }, tx);
      return { unpublished: onlyHere.length, unlinked: shared.size };
    });
  }

  /** Reverse a merge using its audit record. */
  async undoMerge(keepId: string, dropId: string, actor: string) {
    const rec = await this.prisma.auditEvent.findFirst({ where: { action: 'event.merge', recordId: keepId, context: { path: ['dropId'], equals: dropId } }, orderBy: { createdAt: 'desc' } });
    if (!rec) throw new Error('No merge record found');
    const ctx = rec.context as { candidateId?: string; moved: { links: string[]; raws: string[]; attendees?: string[]; bookmarks?: string[]; dropPreviousStatus: Event['status'] } };
    await this.prisma.$transaction(async (tx) => {
      await tx.eventSourceLink.updateMany({ where: { id: { in: ctx.moved.links } }, data: { eventId: dropId } });
      await tx.rawEventRecord.updateMany({ where: { id: { in: ctx.moved.raws } }, data: { canonicalEventId: dropId, status: 'PUBLISHED' } });
      for (const userId of ctx.moved.attendees ?? []) await tx.eventAttendance.updateMany({ where: { eventId: keepId, userId }, data: { eventId: dropId } });
      await tx.personBookmark.updateMany({ where: { id: { in: ctx.moved.bookmarks ?? [] } }, data: { eventId: dropId } });
      await tx.event.update({ where: { id: dropId }, data: { status: ctx.moved.dropPreviousStatus, mergedIntoId: null } });
      if (ctx.candidateId) await tx.duplicateCandidate.update({ where: { id: ctx.candidateId }, data: { status: 'NOT_DUPLICATE' } });
      await this.audit.record(actor, 'event.merge_undone', 'Event', keepId, { dropId }, tx);
    });
  }
}

function summarize(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  const cut = t.slice(0, 260);
  return cut.length < t.length ? cut.replace(/\s+\S*$/, '') + '…' : cut;
}

function guessLanguage(text: string): string {
  const lt = (text.match(/[ąčęėįšųūž]/gi) ?? []).length;
  return lt >= 4 ? 'lt' : 'en';
}
