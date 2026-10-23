import { BadRequestException, Body, Controller, HttpException, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { AuditService } from '../common/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { can } from '../common/permissions.js';
import { config } from '../config.js';
import { findOrganizer, organizerHost, type OrgRef } from '../directory/organizer-match.js';
import { IngestionService } from './ingestion.service.js';
import { TOPICS, AUDIENCES, EVENT_CITIES, ONLINE_CITY, countryOf } from './taxonomy.js';
import { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { ImportRefused, parseEventPage, safeFetch, type ImportedEvent } from './page-reader.js';

// The page reader used to live here; keep its names for existing imports.
export { ImportRefused, decodeEntities, isBlockedAddress, isEvent, jsonLdNodes, parseEventPage, parseListingEvents, safeFetch, type ImportedEvent } from './page-reader.js';

const PER_USER = { limit: 10, windowMs: 10 * 60_000 };

// ---------------------------------------------------------------- endpoint

const hits = new Map<string, number[]>();
function allow(userId: string, now = Date.now()) {
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < PER_USER.windowMs);
  if (recent.length >= PER_USER.limit) { hits.set(userId, recent); return false; }
  recent.push(now); hits.set(userId, recent);
  if (hits.size > 10_000) for (const [k, v] of hits) if (!v.some((t) => now - t < PER_USER.windowMs)) hits.delete(k);
  return true;
}

/** What the person reviewed and saves: the event, and either an existing organization or the organizer the page named. */
const importBody = z.object({
  title: z.string().trim().min(3).max(200), summary: z.string().trim().max(2000).optional(),
  startsAt: z.coerce.date(), endsAt: z.coerce.date().optional(), allDay: z.boolean().optional(),
  venueName: z.string().trim().max(200).optional(), address: z.string().trim().max(300).optional(), city: z.enum(EVENT_CITIES).default('Vilnius'),
  canonicalUrl: z.url().max(500), format: z.enum(['IN_PERSON', 'ONLINE', 'HYBRID']), priceType: z.enum(['FREE', 'PAID', 'UNKNOWN']).default('UNKNOWN'),
  topicTags: z.array(z.enum(TOPICS as unknown as [string, ...string[]])).max(6).default([]),
  audienceTags: z.array(z.enum(AUDIENCES as unknown as [string, ...string[]])).max(6).default([]),
  language: z.enum(['en', 'lt', 'lv', 'et']).default('en'),
  organizerOrgId: z.string().uuid().optional(),
  organizer: z.object({ name: z.string().trim().min(2).max(160), url: z.url().max(500).nullable().optional() }).optional(),
}).refine((b) => !!b.organizerOrgId || !!b.organizer, { message: 'Choose the organizer', path: ['organizer'] })
  .refine((b) => !b.endsAt || b.endsAt > b.startsAt, { message: 'The end must be after the start', path: ['endsAt'] });
type ImportBody = z.infer<typeof importBody>;

const slugify = (name: string) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'organization';

@Controller('events')
export class EventImportController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService, private readonly ingestion: IngestionService) {}

  /** Reads an event page and returns what it found, for the person to review before saving. Nothing is stored. */
  @Post('import-url')
  @UseGuards(RequireUser)
  async importUrl(@CurrentUser() u: AuthUser, @Body(new ZodPipe(z.object({ url: z.string().trim().min(4).max(2000) }))) b: { url: string }) {
    if (!allow(u.id)) throw new HttpException(`You can import ${PER_USER.limit} links every 10 minutes. Try again shortly.`, HttpStatus.TOO_MANY_REQUESTS);
    try {
      const page = await safeFetch(b.url);
      const found = parseEventPage(page.html, page.url);
      if (!found.title) throw new ImportRefused('No event details were found on this page. Fill in the form instead.');
      const matchedOrg = await findOrganizer(this.prisma, found.organizerName, found.organizerUrl);
      return { ...found, matchedOrg };
    } catch (e) {
      if (e instanceof ImportRefused) throw new BadRequestException(e.message);
      if (e instanceof HttpException) throw e;
      throw new BadRequestException('The page could not be read. Check the link, or fill in the form instead.');
    }
  }
}

/**
 * Saves a reviewed import as a listing credited to its organizer. The organizer is an existing organization
 * (chosen, or matched by website or name) or a new, unclaimed organization page with just the name and website.
 * Listings are kept accurate by platform admins; people mark that they are going, as for other listings.
 */
@Controller('events')
export class EventImportSaveController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService, private readonly ingestion: IngestionService) {}

  @Post('import')
  @UseGuards(RequireUser)
  async save(@CurrentUser() u: AuthUser, @Body(new ZodPipe(importBody)) b: ImportBody) {
    if (!allow(`save:${u.id}`)) throw new HttpException(`You can add ${PER_USER.limit} events every 10 minutes. Try again shortly.`, HttpStatus.TOO_MANY_REQUESTS);
    const org = await this.organizer(u, b);
    const direct = can(u, 'events.createDirect');
    const src = await this.prisma.eventSource.findFirst({ where: { type: 'ORGANIZER_SUBMISSION' } });
    const e = await this.prisma.event.create({ data: {
      title: b.title, summary: b.summary ?? null, startsAt: b.startsAt, endsAt: b.endsAt ?? null, allDay: b.allDay ?? false, city: b.city, country: countryOf(b.city),
      venueName: b.venueName ?? null, address: b.address ?? null, format: b.format, priceType: b.priceType, language: b.language,
      topicTags: b.topicTags, audienceTags: b.audienceTags, canonicalUrl: b.canonicalUrl,
      origin: 'EXTERNAL', organizerPageId: org.id, organizerName: org.name, createdByUserId: u.id,
      status: direct ? 'PUBLISHED' : 'PENDING_REVIEW', publishedAt: direct ? new Date() : null,
    } });
    if (src) await this.prisma.eventSourceLink.create({ data: { eventId: e.id, sourceId: src.id, sourceUrl: b.canonicalUrl } });
    // The same event may already be listed from a feed or an earlier import: flag it for the admins.
    const best = (await this.ingestion.duplicateCandidates({ title: e.title, startsAt: e.startsAt, city: e.city, venueName: e.venueName, organizerName: e.organizerName }, e.id))[0];
    if (best && best.total >= 0.7) {
      const [a, c] = [e.id, best.event.id].sort() as [string, string];
      await this.prisma.duplicateCandidate.upsert({ where: { eventAId_eventBId: { eventAId: a, eventBId: c } }, update: {}, create: { eventAId: a, eventBId: c, score: best.total, matchReasons: best.reasons } });
    }
    await this.audit.record(`user:${u.id}`, 'event.import', 'Event', e.id, { organizerId: org.id, createdOrganizer: org.created, source: b.canonicalUrl });
    if (!direct) await this.mail.alertAdmins(`import-${e.id}`, 'An imported event is waiting for review', `${u.displayName} added "${e.title}" from ${b.canonicalUrl}. Review it: ${config().WEB_ORIGIN}/admin/events`);
    return { id: e.id, status: e.status, organizer: { id: org.id, slug: org.slug, name: org.name, created: org.created } };
  }

  private async organizer(u: AuthUser, b: ImportBody): Promise<OrgRef & { created: boolean }> {
    if (b.organizerOrgId) {
      const o = await this.prisma.organization.findFirst({ where: { id: b.organizerOrgId, status: 'ACTIVE' }, select: { id: true, slug: true, name: true, kind: true } });
      if (!o) throw new BadRequestException('That organization does not exist.');
      return { ...o, created: false };
    }
    const found = await findOrganizer(this.prisma, b.organizer!.name, b.organizer!.url);
    if (found) return { ...found, created: false };
    const base = slugify(b.organizer!.name);
    let slug = base;
    for (let i = 2; await this.prisma.organization.findUnique({ where: { slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
    const host = organizerHost(b.organizer!.url);
    const o = await this.prisma.organization.create({ data: { slug, kind: 'BUSINESS', name: b.organizer!.name, website: host ? b.organizer!.url! : null, city: b.city === ONLINE_CITY ? null : b.city, country: 'Lithuania', createdById: 'system:import' },
      select: { id: true, slug: true, name: true, kind: true } });
    await this.audit.record(`user:${u.id}`, 'org.create_unclaimed', 'Organization', o.id, { from: b.canonicalUrl });
    return { ...o, created: true };
  }
}
