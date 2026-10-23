import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { lookup } from 'node:dns/promises';
import zlib from 'node:zlib';
import { suggestTags } from './taxonomy.js';
import { ONLINE_CITY } from './taxonomy.js';
import { detectCity } from './rules.js';
import { allDayOn } from './adapters/text.js';

/**
 * Reads one public web page and finds the event on it. Shared by the import-from-link form and the crawl
 * adapter, and kept apart from the HTTP controllers so the adapters can use it without pulling in the API.
 */

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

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

/**
 * Fetches a public web page safely: http(s) only, public addresses only (also after redirects), 3 redirects, 8 s, 2 MB, no cookies.
 * `contentType` says which responses count as a page (default html or xml; robots.txt is plain text).
 */
export async function safeFetch(raw: string, opts: { contentType?: RegExp } = {}): Promise<{ url: string; html: string }> {
  const accept = opts.contentType ?? /html|xml/i;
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
    if (res.contentType && !accept.test(res.contentType)) throw new ImportRefused('The link is not a web page.');
    return { url: u.toString(), html: res.body.toString('utf8') };
  }
  throw new ImportRefused('The page redirected too many times.');
}

// ---------------------------------------------------------------- parsing

export interface ImportedEvent {
  source: 'jsonld' | 'meta';
  title: string | null; summary: string | null; imageUrl: string | null;
  startsAt: string | null; endsAt: string | null;
  /** The page gives dates without times (see `when`). */
  allDay: boolean;
  venueName: string | null; address: string | null; city: string | null;
  organizerName: string | null; organizerUrl: string | null; priceType: 'FREE' | 'PAID' | null; format: 'IN_PERSON' | 'ONLINE' | 'HYBRID' | null;
  canonicalUrl: string | null;
  topicTags: string[]; audienceTags: string[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'",
  // Named letters and quotes that Lithuanian pages use.
  scaron: 'š', zcaron: 'ž', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', euro: '€', shy: '' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    if (e === 'Scaron') return 'Š';
    if (e === 'Zcaron') return 'Ž';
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
const DATE_ONLY = /^(\d{4}-\d{2}-\d{2})$/;
const MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.0+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const END_OF_DAY = /^(\d{4}-\d{2}-\d{2})T23:59(?::59(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
/**
 * Start and end of an event. A date without a time, or a day from midnight to 23:59:59 (how calendar plugins
 * write all-day events), is a whole day: the calendar date as written, never shifted by the offset, which some
 * sites get wrong ("2026-11-06T00:00:00+00:00" for a Vilnius event).
 */
function when(start: unknown, end: unknown): Pick<ImportedEvent, 'startsAt' | 'endsAt' | 'allDay'> {
  const s = typeof start === 'string' ? start.trim() : '';
  const e = typeof end === 'string' ? end.trim() : '';
  const sDay = DATE_ONLY.exec(s)?.[1] ?? MIDNIGHT.exec(s)?.[1];
  const eDay = !e ? undefined : DATE_ONLY.exec(e)?.[1] ?? END_OF_DAY.exec(e)?.[1];
  if (sDay && (!e || eDay)) {
    const w = allDayOn(sDay, eDay);
    return { startsAt: w.startsAt.toISOString(), endsAt: w.endsAt?.toISOString() ?? null, allDay: true };
  }
  return { startsAt: iso(start), endsAt: iso(end), allDay: false };
}
const absolute = (s: unknown, base: string): string | null => {
  if (typeof s !== 'string' || !s.trim()) return null;
  try { const u = new URL(decodeEntities(s.trim()), base); return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null; } catch { return null; }
};
const first = <T>(v: T | T[] | undefined | null): T | undefined => (Array.isArray(v) ? v[0] : v ?? undefined);

type Node = Record<string, unknown>;
const EVENT_TYPES = new Set(['Event', 'Festival', 'Hackathon', 'EventSeries', 'CourseInstance', 'Conference']);
export function isEvent(n: Node) {
  const t = n['@type'];
  const types = (Array.isArray(t) ? t : [t]).filter((x): x is string => typeof x === 'string').map((x) => x.replace(/^.*[/#:]/, ''));
  return types.some((x) => EVENT_TYPES.has(x) || /Event$/.test(x));
}

/** All objects in the JSON-LD blocks, flattening arrays and @graph. */
export function jsonLdNodes(html: string): Node[] {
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
    ...when(n.startDate, n.endDate), venueName, address, city,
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
    ...when(get('event:start_time', 'og:start_time', 'startdate', 'event:start_date') ?? st?.[1] ?? st?.[2],
      get('event:end_time', 'og:end_time', 'enddate', 'event:end_date') ?? en?.[1] ?? en?.[2]),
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
  return finishEvent(node ? fromJsonLd(node, pageUrl) : meta, meta, html, pageUrl);
}

/** Every schema.org Event on a page, for listings that embed their events (a calendar page with one JSON-LD block per event). */
export function parseListingEvents(html: string, pageUrl: string): ImportedEvent[] {
  const meta = fromMeta(html, pageUrl);
  return jsonLdNodes(html).filter(isEvent).map((n) => finishEvent(fromJsonLd(n, pageUrl), meta, html, pageUrl, true));
}

/** Fills gaps from the meta tags, tidies the title, normalizes the city and suggests tags. */
function finishEvent(base: ImportedEvent, meta: ImportedEvent, html: string, pageUrl: string, listing = false): ImportedEvent {
  const merged: ImportedEvent = { ...base };
  // Fill gaps from the meta tags. Not on a listing: its title, summary, image and link describe the listing, not each event.
  if (!listing) {
    for (const k of Object.keys(meta) as (keyof ImportedEvent)[]) if (merged[k] == null && meta[k] != null) (merged as unknown as Record<string, unknown>)[k] = meta[k];
    // Whole-day or not belongs to the start time it came with.
    if (base.startsAt == null && meta.startsAt != null) merged.allDay = meta.allDay;
    merged.canonicalUrl ??= pageUrl;
    const place = placeFromMarkup(html);
    merged.venueName ??= place.venueName; merged.address ??= place.address; merged.city ??= place.city;
  }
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

// ---------------------------------------------------------------- page details beyond the event data

/** Text of the first element with this attribute value pattern, e.g. class="tribe-venue" or itemprop="addressLocality". */
function markupText(html: string, attr: 'class' | 'itemprop', value: RegExp): string | null {
  // Scan opening tags rather than whole elements, so a match nested inside another tagged element is still seen.
  for (const m of html.matchAll(new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\b${attr}\\s*=\\s*["']([^"']*)["'][^>]*>`, 'gi'))) {
    if (!m[2]!.split(/\s+/).some((c) => value.test(c))) continue;
    const el = balanced(html, m.index!, m[1]!.toLowerCase());
    const t = el ? clean(el.slice(m[0].length), 200) : null;
    if (t) return t;
  }
  return null;
}

/**
 * The venue as a page marks it up outside JSON-LD: schema.org microdata (itemprop) and the venue block of
 * The Events Calendar, a common WordPress plugin (tribe-venue, tribe-street-address, tribe-locality).
 */
export function placeFromMarkup(html: string): { venueName: string | null; address: string | null; city: string | null } {
  const city = markupText(html, 'itemprop', /^addressLocality$/i) ?? markupText(html, 'class', /^tribe-locality$/i);
  const street = markupText(html, 'itemprop', /^streetAddress$/i) ?? markupText(html, 'class', /^tribe-street-address$/i);
  const venueName = markupText(html, 'class', /^tribe-venue$/i);
  return { venueName, address: [street, city].filter(Boolean).join(', ') || null, city };
}

/** When the page was published, from JSON-LD or meta tags. Pages that name a date without a year are read relative to it. */
export function publishedAt(html: string): Date | undefined {
  for (const n of jsonLdNodes(html)) {
    const v = iso(n.datePublished) ?? iso(n.dateCreated);
    if (v) return new Date(v);
  }
  const m = /<meta\b[^>]*(?:property|name|itemprop)\s*=\s*["'](?:article:published_time|datePublished|og:published_time)["'][^>]*content\s*=\s*["']([^"']+)["']/i.exec(html)
    ?? /<meta\b[^>]*content\s*=\s*["']([^"']+)["'][^>]*(?:property|name|itemprop)\s*=\s*["'](?:article:published_time|datePublished|og:published_time)["']/i.exec(html);
  const v = iso(m?.[1]);
  return v ? new Date(v) : undefined;
}

/** Class names of the element that holds an article or event's own text on common site builders. */
const CONTENT_CLASS = /^(tribe-events-single|tribe-events-single-event-description|entry-content|post-content|event-content|event-description|single-event|event-details|em-event-content|mec-single-event|article-content|content-body|node__content)$/i;

/**
 * The page's own text: the element a site builder uses for the article or event, else <article> or <main>,
 * else the body without header, navigation, sidebars and footer. Sidebars list other events, so their dates
 * and places must not be read as this event's.
 */
export function contentHtml(html: string): string {
  const body = html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ');
  for (const m of body.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bclass\s*=\s*["']([^"']*)["'][^>]*>/gi)) {
    if (!m[2]!.split(/\s+/).some((c) => CONTENT_CLASS.test(c))) continue;
    const inner = balanced(body, m.index!, m[1]!.toLowerCase());
    if (inner && inner.replace(/<[^>]*>/g, '').trim().length > 80) return inner;
  }
  for (const tag of ['article', 'main']) {
    const at = body.search(new RegExp(`<${tag}\\b`, 'i'));
    const inner = at >= 0 ? balanced(body, at, tag) : undefined;
    if (inner && inner.replace(/<[^>]*>/g, '').trim().length > 80) return inner;
  }
  return body.replace(/<(header|nav|aside|footer)\b[\s\S]*?<\/\1>/gi, ' ');
}

/** The element starting at `start`, up to its matching closing tag (nested elements of the same name counted). */
function balanced(html: string, start: number, tag: string): string | undefined {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = start;
  let depth = 0;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0].endsWith('/>')) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return undefined;
}
