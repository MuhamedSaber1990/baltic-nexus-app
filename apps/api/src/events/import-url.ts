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
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { lookup } from 'node:dns/promises';
import zlib from 'node:zlib';
import { ZodPipe } from '../common/zod.pipe.js';
import { CurrentUser, RequireUser, type AuthUser } from '../common/auth.js';
import { suggestTags } from './taxonomy.js';
import { detectCity } from './rules.js';

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const PER_USER = { limit: 10, windowMs: 10 * 60_000 };

// ---------------------------------------------------------------- address safety

const blocked = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['2001:db8::', 32], ['100::', 64]] as const) blocked.addSubnet(net, bits, 'ipv6');

/** True for private, loopback, link-local (incl. cloud metadata), multicast and reserved addresses. */
export function isBlockedAddress(addr: string): boolean {
  const v = isIP(addr);
  if (v === 4) return blocked.check(addr, 'ipv4');
  if (v === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(addr);
    if (mapped) return blocked.check(mapped[1]!, 'ipv4');
    return blocked.check(addr, 'ipv6');
  }
  return true;
}

export class ImportRefused extends Error {}

/** Resolves the host and refuses it when any of its addresses is not public. Returns the address to connect to. */
async function resolvePublic(host: string): Promise<{ address: string; family: number }> {
  const bare = host.replace(/^\[|\]$/g, '');
  const addrs = isIP(bare) ? [{ address: bare, family: isIP(bare) }] : await lookup(bare, { all: true, verbatim: true }).catch(() => []);
  if (!addrs.length) throw new ImportRefused('This address could not be found.');
  if (addrs.some((a) => isBlockedAddress(a.address))) throw new ImportRefused('This address is not allowed.');
  return addrs[0]!;
}

function checkUrl(raw: string | URL): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new ImportRefused('Enter a full link starting with https://.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new ImportRefused('Only http and https links can be imported.');
  if (u.username || u.password) throw new ImportRefused('Links with a user name or password are not allowed.');
  if (u.port && !['80', '443', '8080', '8443'].includes(u.port)) throw new ImportRefused('This port is not allowed.');
  return u;
}

/** One request to an already checked address: the socket connects to that exact address, so DNS can't change in between. */
function requestOnce(u: URL, target: { address: string; family: number }, deadline: number): Promise<{ status: number; location?: string; body: Buffer; contentType: string }> {
  return new Promise((resolve, reject) => {
    const pinned: LookupFunction = (_h, opts, cb) => {
      if ((opts as { all?: boolean }).all) (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [target]);
      else cb(null, target.address, target.family);
    };
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method: 'GET', lookup: pinned, timeout: Math.max(1, deadline - Date.now()),
      headers: { 'user-agent': 'BalticNexusEventImport/1.0 (+https://balticnexus.dpdns.org)', accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'gzip, deflate, br', 'accept-language': 'en,lt;q=0.8' } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400) { res.resume(); resolve({ status, location: res.headers.location, body: Buffer.alloc(0), contentType: '' }); return; }
      const enc = String(res.headers['content-encoding'] ?? '').toLowerCase();
      const stream = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES) { req.destroy(); reject(new ImportRefused('The page is larger than 2 MB.')); return; }
        chunks.push(c);
      });
      stream.on('end', () => resolve({ status, body: Buffer.concat(chunks), contentType: String(res.headers['content-type'] ?? '') }));
      stream.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new ImportRefused('The page took too long to answer.')), Math.max(1, deadline - Date.now()));
    req.on('close', () => clearTimeout(timer));
    req.on('timeout', () => req.destroy(new ImportRefused('The page took too long to answer.')));
    req.on('error', reject);
    req.end();
  });
}

/** Fetches a public web page safely: http(s) only, public addresses only (also after redirects), 3 redirects, 8 s, 2 MB, no cookies. */
export async function safeFetch(raw: string): Promise<{ url: string; html: string }> {
  const deadline = Date.now() + TIMEOUT_MS;
  let u = checkUrl(raw);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = await resolvePublic(u.hostname);
    const res = await requestOnce(u, target, deadline);
    if (res.status >= 300 && res.status < 400) {
      if (!res.location) throw new ImportRefused('The page redirected without an address.');
      u = checkUrl(new URL(res.location, u));
      continue;
    }
    if (res.status >= 400) throw new ImportRefused(`The page answered with error ${res.status}.`);
    if (res.contentType && !/html|xml/i.test(res.contentType)) throw new ImportRefused('The link is not a web page.');
    return { url: u.toString(), html: res.body.toString('utf8') };
  }
  throw new ImportRefused('The page redirected too many times.');
}

// ---------------------------------------------------------------- parsing

export interface ImportedEvent {
  source: 'jsonld' | 'meta';
  title: string | null; summary: string | null; imageUrl: string | null;
  startsAt: string | null; endsAt: string | null;
  venueName: string | null; address: string | null; city: string | null;
  organizerName: string | null; organizerUrl: string | null; priceType: 'FREE' | 'PAID' | null; format: 'IN_PERSON' | 'ONLINE' | 'HYBRID' | null;
  canonicalUrl: string | null;
  topicTags: string[]; audienceTags: string[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const clean = (s: unknown, max = 300): string | null => {
  if (typeof s !== 'string') return null;
  const t = decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
const iso = (s: unknown): string | null => {
  if (typeof s !== 'string' || !s.trim()) return null;
  const d = new Date(s.trim());
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const absolute = (s: unknown, base: string): string | null => {
  if (typeof s !== 'string' || !s.trim()) return null;
  try { const u = new URL(decodeEntities(s.trim()), base); return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null; } catch { return null; }
};
const first = <T>(v: T | T[] | undefined | null): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

type Node = Record<string, unknown>;
const EVENT_TYPES = new Set(['Event', 'Festival', 'Hackathon', 'EventSeries', 'CourseInstance', 'Conference']);
function isEvent(n: Node) {
  const t = n['@type'];
  const types = (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === 'string').map((x) => x.replace(/^.*[/#:]/, ''));
  return types.some((x) => EVENT_TYPES.has(x) || /Event$/.test(x));
}

/** All objects in the JSON-LD blocks, flattening arrays and @graph. */
function jsonLdNodes(html: string): Node[] {
  const out: Node[] = [];
  const visit = (v: unknown, depth = 0) => {
    if (depth > 6 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) { for (const x of v) visit(x, depth + 1); return; }
    const n = v as Node;
    out.push(n);
    if (n['@graph']) visit(n['@graph'], depth + 1);
  };
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    const text = m[1]!.trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    try { visit(JSON.parse(text)); } catch {
      // Some sites leave raw newlines in strings; try once more without them.
      try { visit(JSON.parse(text.replace(/[\r\n\t]+/g, ' '))); } catch { /* not JSON */ }
    }
  }
  return out;
}

function nameOf(v: unknown): string | null {
  const x = first(v as unknown[]);
  if (typeof x === 'string') return clean(x, 160);
  if (x && typeof x === 'object') return clean((x as Node).name, 160);
  return null;
}

/** The organizer's own website, when the page gives one. */
function urlOf(v: unknown, base: string): string | null {
  const x = first(v as unknown[]);
  if (x && typeof x === 'object') return absolute((x as Node).url ?? (x as Node)['@id'], base);
  return null;
}

function addressOf(a: unknown): { address: string | null; city: string | null } {
  const x = first(a as unknown[]);
  if (typeof x === 'string') return { address: clean(x, 300), city: null };
  if (x && typeof x === 'object') {
    const p = x as Node;
    const country = typeof p.addressCountry === 'object' && p.addressCountry ? (p.addressCountry as Node).name : p.addressCountry;
    const parts = [p.streetAddress, p.postalCode, p.addressLocality, country].map((s) => clean(s, 120)).filter(Boolean);
    return { address: parts.length ? parts.join(', ') : null, city: clean(p.addressLocality, 80) };
  }
  return { address: null, city: null };
}

function fromJsonLd(n: Node, base: string): ImportedEvent {
  const locations = (Array.isArray(n.location) ? n.location : n.location ? [n.location] : []) as unknown[];
  let venueName: string | null = null; let address: string | null = null; let city: string | null = null; let online = false; let physical = false;
  for (const l of locations) {
    if (typeof l === 'string') { venueName ??= clean(l, 200); physical = true; continue; }
    const p = l as Node;
    const t = String(p['@type'] ?? '');
    if (/Virtual/i.test(t)) { online = true; continue; }
    physical = true;
    venueName ??= clean(p.name, 200);
    const a = addressOf(p.address);
    address ??= a.address; city ??= a.city;
  }
  const mode = String(first(n.eventAttendanceMode as unknown[]) ?? '');
  const format = /Mixed/i.test(mode) ? 'HYBRID' : /Online/i.test(mode) ? 'ONLINE' : /Offline/i.test(mode) ? 'IN_PERSON' : online && physical ? 'HYBRID' : online ? 'ONLINE' : physical ? 'IN_PERSON' : null;
  const offers = (Array.isArray(n.offers) ? n.offers : n.offers ? [n.offers] : []) as Node[];
  const prices = offers.map((o) => Number(String(o?.price ?? o?.lowPrice ?? '').replace(',', '.'))).filter((p) => Number.isFinite(p));
  const free = n.isAccessibleForFree === true || n.isAccessibleForFree === 'true' || offers.some((o) => o?.isAccessibleForFree === true);
  const priceType = free || (prices.length > 0 && prices.every((p) => p === 0)) ? 'FREE' : prices.some((p) => p > 0) ? 'PAID' : null;
  const img = first(n.image as unknown[]);
  return {
    source: 'jsonld', title: clean(n.name, 200), summary: clean(n.description, 2000),
    imageUrl: absolute(typeof img === 'object' && img ? (img as Node).url : img, base),
    startsAt: iso(n.startDate), endsAt: iso(n.endDate), venueName, address, city,
    organizerName: nameOf(n.organizer), organizerUrl: urlOf(n.organizer, base), priceType, format, canonicalUrl: absolute(n.url, base) ?? null, topicTags: [], audienceTags: [],
  };
}

/** Attributes of every <meta> and <link> tag, lower-cased names. */
function tags(html: string, name: 'meta' | 'link') {
  const out: Record<string, string>[] = [];
  for (const m of html.matchAll(new RegExp(`<${name}\\b([^>]*)>`, 'gi'))) {
    const attrs: Record<string, string> = {};
    for (const a of m[1]!.matchAll(/([a-zA-Z_:.-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) attrs[a[1]!.toLowerCase()] = decodeEntities(a[3] ?? a[4] ?? a[5] ?? '');
    out.push(attrs);
  }
  return out;
}

function fromMeta(html: string, base: string): ImportedEvent {
  const metas = tags(html, 'meta');
  const get = (...keys: string[]) => {
    for (const k of keys) {
      const hit = metas.find((m) => [m.property, m.name, m.itemprop].some((v) => v?.toLowerCase() === k) && m.content?.trim());
      if (hit) return hit.content!;
    }
    return null;
  };
  const timeAttr = (prop: string) => new RegExp(`<time\\b[^>]*itemprop=["']${prop}["'][^>]*datetime=["']([^"']+)["']|<time\\b[^>]*datetime=["']([^"']+)["'][^>]*itemprop=["']${prop}["']`, 'i').exec(html);
  const st = timeAttr('startDate'); const en = timeAttr('endDate');
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const canonical = tags(html, 'link').find((l) => l.rel?.toLowerCase() === 'canonical')?.href;
  const price = get('event:price', 'product:price:amount', 'og:price:amount');
  const location = get('event:location', 'og:location', 'event:venue', 'location');
  return {
    source: 'meta', title: clean(get('og:title', 'twitter:title') ?? titleTag, 200), summary: clean(get('og:description', 'twitter:description', 'description'), 2000),
    imageUrl: absolute(get('og:image', 'og:image:url', 'twitter:image'), base),
    startsAt: iso(get('event:start_time', 'og:start_time', 'startdate', 'event:start_date') ?? st?.[1] ?? st?.[2]),
    endsAt: iso(get('event:end_time', 'og:end_time', 'enddate', 'event:end_date') ?? en?.[1] ?? en?.[2]),
    venueName: clean(location, 200), address: clean(get('event:address', 'og:street-address', 'place:location:address'), 300), city: clean(get('og:locality', 'event:city'), 80),
    organizerName: clean(get('event:organizer', 'og:site_name', 'author'), 160), organizerUrl: null,
    priceType: price == null ? null : Number(price.replace(',', '.')) === 0 ? 'FREE' : 'PAID', format: null,
    canonicalUrl: absolute(get('og:url') ?? canonical, base), topicTags: [], audienceTags: [],
  };
}

/** Suggested topics and audiences from the title and description, using the Events Hub's keyword hints. */
function guessTags(e: ImportedEvent): Pick<ImportedEvent, 'topicTags' | 'audienceTags'> {
  const s = suggestTags([e.title, e.summary].filter(Boolean).join(' '));
  return { topicTags: s.topics, audienceTags: s.audiences };
}

/** Pre-fill data from a page: schema.org Event JSON-LD first (also inside @graph and arrays), then Open Graph and meta tags. */
export function parseEventPage(html: string, pageUrl: string): ImportedEvent {
  const meta = fromMeta(html, pageUrl);
  const node = jsonLdNodes(html).find(isEvent);
  const base = node ? fromJsonLd(node, pageUrl) : meta;
  // Fill gaps in the JSON-LD from the meta tags.
  const merged: ImportedEvent = { ...base };
  for (const k of Object.keys(meta) as (keyof ImportedEvent)[]) if (merged[k] == null && meta[k] != null) (merged as unknown as Record<string, unknown>)[k] = meta[k];
  merged.canonicalUrl ??= pageUrl;
  // Page titles often end with the site's name ("Demo night - Startup Lithuania"); the event title doesn't need it.
  const site = clean(tags(html, 'meta').find((t) => (t.property ?? t.name) === 'og:site_name')?.content, 160);
  for (const suffix of [site, merged.organizerName].filter((x): x is string => !!x)) {
    const m = merged.title?.match(new RegExp(`^(.{3,}?)\\s*[-–—|·:]\\s*${suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
    if (m) { merged.title = m[1]!.trim(); break; }
  }
  // Store the city in its standard spelling ("Kaune" or "Kaunas, Lithuania" become "Kaunas"), or Online.
  merged.city = detectCity([merged.city, merged.address, merged.venueName].filter(Boolean).join(' ')) ?? (merged.format === 'ONLINE' ? ONLINE_CITY : null);
  return { ...merged, ...guessTags(merged) };
}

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
  startsAt: z.coerce.date(), endsAt: z.coerce.date().optional(),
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
      title: b.title, summary: b.summary ?? null, startsAt: b.startsAt, endsAt: b.endsAt ?? null, city: b.city, country: countryOf(b.city),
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
