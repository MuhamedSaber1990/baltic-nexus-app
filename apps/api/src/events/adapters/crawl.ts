import { z } from 'zod';
import { contentHtml, decodeEntities, parseEventPage, parseListingEvents, publishedAt, safeFetch, type ImportedEvent } from '../page-reader.js';
import { linkKey } from '../dedup.js';
import { detectCity, type NormalizedEvent } from '../rules.js';
import { HUB_CITIES, ONLINE_CITY, countryIn } from '../taxonomy.js';
import type { SourceLike } from './index.js';
import { ALLOW_ALL, parseRobots, type RobotsRules } from './robots.js';
import { htmlToText, parseLtDate, parseOrganizer, parsePlace, parseProseDate, plainLetters, type ParsedWhen } from './text.js';

/**
 * Crawl adapter: reads an organizer's public event listing and the event pages it links to, with the same
 * page reader people use when they import one event from a link. Three ways to get events, tried in order:
 * events embedded in the listing as schema.org JSON-LD; linked pages with JSON-LD or Open Graph data; and,
 * when a page has neither, the date, place and organizer found in its text.
 *
 * It only reads what the site allows: robots.txt is honoured (Disallow and Crawl-delay), requests to one host
 * are spaced out, the number of pages and the time per run are capped, and only event facts are kept.
 */

const compiles = (p: string) => { try { new RegExp(p, 'i'); return true; } catch { return false; } };
const pattern = z.string().trim().min(1).max(300).refine(compiles, 'Not a valid regular expression');

export const crawlConfigSchema = z.object({
  /** Listing pages besides the source URL. */
  listingUrls: z.array(z.url().max(500)).max(2).default([]),
  /** Regular expression an event link must match (tested against the whole address, case-insensitive). */
  linkPattern: pattern.optional(),
  /** Regular expression of event links to leave out (tested like linkPattern), e.g. a category that is off topic. */
  excludePattern: pattern.optional(),
  /** Regular expression of the link to the next listing page, when the listing is paged. */
  nextPattern: pattern.optional(),
  maxPages: z.number().int().min(1).max(100).default(30),
  delayMs: z.number().int().min(250).max(30_000).default(1500),
  respectRobots: z.boolean().default(true),
}).strict();
export type CrawlConfig = z.infer<typeof crawlConfigSchema>;

export const DEFAULT_LINK_PATTERN = /event|rengin/i;
const LISTING_PAGES = 3;
const PAST_GRACE_MS = 86_400_000;
/** A page linking to this many event pages is another listing, not an event (its text names the first event's date). */
const LISTING_LINKS = 8;
const NOT_PAGES = /\.(pdf|jpe?g|png|gif|webp|svg|ics|zip|docx?|xlsx?|mp4|mp3)$/i;
const PAGINATION = /\/page\/\d+\/?$|[?&](page|paged|p)=\d+/i;
// Category, tag and archive pages list events; read as a page, they would pass for the first event they mention.
// A listing root in another language or section ("/en/events/", "/renginiai/") has no event slug after it.
const LISTING_ROOT = /\/(events?|rengin(iai|ys)|kalendorius|calendar|news-events|veranstaltungen)\/?$/i;
const GROUPING = /\/(categor(y|ies)|[a-z-]*-categor(y|ies)|tags?|kategorij[a-z]*|temos|topics?|archiv[a-z]*|author|autorius)\//i;
const TRACKING = /^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$)/i;

export type SafeFetcher = (url: string, opts?: { contentType?: RegExp }) => Promise<{ url: string; html: string }>;
export interface CrawlDeps { fetch?: SafeFetcher; sleep?: (ms: number) => Promise<void>; now?: () => number; budgetMs?: number }
/** `noDate` counts pages that gave no event: no readable date, or a listing reached through an event-like link. */
export interface CrawlStats {
  listings: number; pagesFetched: number; skippedRobots: number; parseFailures: number; fetchErrors: number; past: number; noDate: number; excluded: number; budgetHit: boolean;
}

const host = (u: URL) => u.hostname.toLowerCase().replace(/^www\./, '');

/** A link without its fragment and tracking parameters, so the same page is counted once. */
export function cleanUrl(u: URL): string {
  const c = new URL(u.toString());
  c.hash = '';
  for (const k of [...c.searchParams.keys()]) if (TRACKING.test(k)) c.searchParams.delete(k);
  return c.toString();
}

const NOT_EVENT_HOSTS = /(^|\.)(facebook|instagram|linkedin|twitter|x|youtube|youtu|tiktok|google|goo|apple|microsoft|whatsapp|t|telegram|wa)\.[a-z.]+$/;

/**
 * Pages on other sites that an event page links to, as linkKey values, in page order, each once (at most 40).
 * A registration page or the organizer's own page of the event is usually among them. Social networks, home pages
 * and the page's own site are left out.
 */
export function outLinks(html: string, pageUrl: string): string[] {
  const own = new URL(pageUrl).hostname.replace(/^www\./, '');
  const out: string[] = [];
  for (const m of contentHtml(html).matchAll(/<a\b[^>]*\bhref="(https?:\/\/[^"]+)"/gi)) {
    let u: URL; try { u = new URL(decodeEntities(m[1]!)); } catch { continue; }
    const host = u.hostname.replace(/^www\./, '');
    if (host === own || host.endsWith(`.${own}`) || NOT_EVENT_HOSTS.test(host) || u.pathname.replace(/\/+$/, '') === '') continue;
    const key = linkKey(u.toString());
    if (key && !out.includes(key)) out.push(key);
    if (out.length >= 40) break;
  }
  return out;
}

/** Links on a listing that look like event pages on the same site, in page order, each once. */
export function collectLinks(html: string, baseUrl: string, linkPattern?: RegExp, exclude?: RegExp): string[] {
  const base = new URL(baseUrl);
  const out: string[] = [];
  const seen = new Set<string>([cleanUrl(base)]);
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#][^"']*)["']/gi)) {
    let u: URL;
    try { u = new URL(m[1]!.trim(), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || host(u) !== host(base) || NOT_PAGES.test(u.pathname) || /\/feed\/?$/i.test(u.pathname) || PAGINATION.test(u.toString()) || GROUPING.test(u.pathname) || LISTING_ROOT.test(u.pathname)) continue;
    const matches = linkPattern ? linkPattern.test(u.toString()) : DEFAULT_LINK_PATTERN.test(u.pathname);
    if (!matches || exclude?.test(u.toString())) continue;
    const clean = cleanUrl(u);
    if (seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/** The next listing page: a link matching `nextPattern`, else `<link rel="next">` or a rel="next" anchor. */
export function nextListing(html: string, baseUrl: string, nextPattern?: RegExp): string | undefined {
  const base = new URL(baseUrl);
  const candidates = nextPattern
    ? [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]!).filter((h) => nextPattern.test(h))
    : [...html.matchAll(/<(?:link|a)\b[^>]*\brel\s*=\s*["']next["'][^>]*\bhref\s*=\s*["']([^"']+)["']/gi), ...html.matchAll(/<(?:link|a)\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*\brel\s*=\s*["']next["']/gi)].map((m) => m[1]!);
  for (const h of candidates) {
    try { const u = new URL(h, base); if (host(u) === host(base) && cleanUrl(u) !== cleanUrl(base)) return cleanUrl(u); } catch { /* not a link */ }
  }
  return undefined;
}

const iso = (s: string | null) => { if (!s) return undefined; const d = new Date(s); return Number.isNaN(d.getTime()) ? undefined : d; };

/** The text of a page's own content block, with entities decoded, for the prose fallbacks. */
export const pageText = (html: string) => plainLetters(decodeEntities(htmlToText(contentHtml(html))));

/** Values that follow a label on a page ("Pradžia: 2026-09-10 09:00", "Vieta: Šiaulių arena"), whether in the same element or the next. */
function labelledValues(html: string, labels: string): string[] {
  // Only text counts: scripts, styles, the head and what is written inside tags (a meta description, a title attribute) are left out.
  const h = html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<([a-z][a-z0-9]*)\b[^>]*>/gi, '<$1>');
  const re = new RegExp(`(?<![\\p{L}])(?:${labels})\\s*:\\s*(?:<[^>]+>\\s*)*([^<]{3,200})`, 'gu');
  return [...h.matchAll(re)].map((m) => plainLetters(decodeEntities(m[1]!)).replace(/\s+/g, ' ').trim()).filter((v) => /\p{L}|\d/u.test(v));
}

/** The event's start from a labelled field. A value with a time is preferred to one that gives only the day. */
function labelledWhen(html: string, ref: Date): ParsedWhen | undefined {
  const found = labelledValues(html, 'Pradžia|Renginio data|Data|Kada').map((v) => parseLtDate(v, ref) ?? parseProseDate(v)).filter((w): w is ParsedWhen => !!w);
  return found.find((w) => !w.allDay) ?? found[0];
}

/** The venue from a labelled field: the first value that reads as a place, not as another label or a link. */
function labelledVenue(html: string): string | undefined {
  return labelledValues(html, 'Renginio vieta|Konferencijos vieta|Vieta').map((v) => v.replace(/[\s.;,]+$/, '')).find((v) => v.length >= 3 && v.length <= 140 && !/[:*]$/.test(v) && !/^(https?:|www\.)/i.test(v));
}

/** One event page as a feed item: structured data first, then labelled fields, then the page's own text. */
export function readEventPage(html: string, pageUrl: string, ref: Date): NormalizedEvent | undefined {
  const page = toNormalized(parseEventPage(html, pageUrl), pageUrl, pageText(html), ref, { when: labelledWhen(html, ref), venue: labelledVenue(html) });
  const links = outLinks(html, pageUrl);
  if (page && links.length) page.links = links;
  return page;
}

/**
 * An imported page as a feed item. `body` is the page's own text, used when the structured data lacks a date,
 * place or organizer; a listing passes an empty body because its text describes every event at once. `ref` is
 * when the page was published: a date written without a year ("gegužės 9 d.") is the next one after it.
 */
export function toNormalized(e: ImportedEvent, pageUrl: string, body: string, ref: Date, labelled: { when?: ParsedWhen; venue?: string } = {}): NormalizedEvent | undefined {
  let when: ParsedWhen | undefined;
  let startsAt = iso(e.startsAt), endsAt = iso(e.endsAt);
  if (!startsAt && (body || labelled.when)) {
    const prose = body ? parseProseDate(body) ?? parseLtDate(body, ref) : undefined;
    const day = (w: ParsedWhen) => w.startsAt.toLocaleDateString('sv-SE', { timeZone: 'Europe/Vilnius' });
    // A labelled field wins, except that a field giving only the day takes the time from the text when the text agrees on the day.
    when = !labelled.when ? prose : labelled.when.allDay && prose && !prose.allDay && day(prose) === day(labelled.when) ? prose : labelled.when;
    startsAt = when?.startsAt; endsAt = when?.endsAt;
  }
  if (!startsAt) return undefined;
  const place = !e.city && !e.venueName && body ? parsePlace(body, when === labelled.when ? undefined : when?.index) : undefined;
  const venueName = e.venueName ?? labelled.venue ?? place?.venueName;
  // Only a city we know: a page may give "Lithuania" or a street as its locality.
  const known = (c: string | null | undefined) => (c ? (c === ONLINE_CITY ? c : detectCity(c)) : undefined);
  // A venue the page labels itself says where the event is; a city from meta tags may be the organizer's own.
  const lithuanian = (c: string | undefined) => !!c && !!HUB_CITIES[c];
  const venueCity = known(labelled.venue);
  // A country in the labelled venue ("Logroño, Ispanija"), or where the text says the event takes place
  // ("vyks ... Brėmene, Vokietijoje"), means an event abroad, unless a Lithuanian place is named there too.
  const abroadVenue = labelled.venue && !lithuanian(venueCity) ? countryIn(labelled.venue) : undefined;
  const takesPlace = body ? /(?<![\p{L}])vyks(?![\p{L}]).{0,160}/su.exec(body)?.[0] : undefined;
  const placeInText = takesPlace && !/nuotol|online|internetu/i.test(takesPlace) ? detectCity(takesPlace) : undefined;
  const abroadText = takesPlace && !/nuotol|online|internetu/i.test(takesPlace) && !lithuanian(placeInText) ? placeInText ?? countryIn(takesPlace) : undefined;
  const city = (e.source === 'jsonld' ? known(e.city) : undefined) ?? abroadVenue ?? venueCity ?? abroadText ?? known(e.city) ?? known(venueName) ?? known(e.address) ?? place?.city;
  // A venue named "Online" is an online event even when the page calls its format in person.
  const isOnline = city === ONLINE_CITY || e.format === 'ONLINE' || e.format === 'HYBRID' || (e.format == null && !!place?.isOnline && !venueName);
  const url = cleanUrl(new URL(e.canonicalUrl ?? pageUrl));
  const title = plainLetters(e.title ?? '').trim();
  return {
    externalId: url, title, url, startsAt, endsAt, allDay: when ? when.allDay : e.allDay,
    venueName: venueName ?? undefined, city: city ?? undefined, country: undefined,
    // Meta tags only name the site, so an organizer written in the page text is the better answer there.
    organizerName: (e.source === 'jsonld' ? e.organizerName : undefined) ?? (body ? parseOrganizer(body) : undefined) ?? e.organizerName ?? undefined, isOnline,
    text: [e.summary, body].filter(Boolean).join('\n').slice(0, 2000),
  };
}

class BudgetExceeded extends Error {}

export async function crawlSite(src: SourceLike, deps: CrawlDeps = {}): Promise<{ items: NormalizedEvent[]; stats: CrawlStats }> {
  const cfg = crawlConfigSchema.parse(src.crawlConfig ?? {});
  const fetch = deps.fetch ?? safeFetch;
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const budgetMs = deps.budgetMs ?? 120_000;
  const started = now();
  const linkRe = cfg.linkPattern ? new RegExp(cfg.linkPattern, 'i') : undefined;
  const nextRe = cfg.nextPattern ? new RegExp(cfg.nextPattern, 'i') : undefined;
  const excludeRe = cfg.excludePattern ? new RegExp(cfg.excludePattern, 'i') : undefined;
  const excluded = (e: NormalizedEvent) => !!excludeRe && (excludeRe.test(e.url ?? '') || excludeRe.test(e.title));
  const stats: CrawlStats = { listings: 0, pagesFetched: 0, skippedRobots: 0, parseFailures: 0, fetchErrors: 0, past: 0, noDate: 0, excluded: 0, budgetHit: false };
  const robots = new Map<string, Promise<RobotsRules>>();
  const lastRequest = new Map<string, number>();

  const rulesFor = (u: URL) => {
    if (!cfg.respectRobots) return Promise.resolve(ALLOW_ALL);
    const h = host(u);
    if (!robots.has(h)) robots.set(h, fetch(`${u.origin}/robots.txt`, { contentType: /text|plain/i }).then((r) => parseRobots(r.html)).catch(() => ALLOW_ALL));
    return robots.get(h)!;
  };
  /** One polite request: robots checked, spaced from the host's previous request, within the run's time budget. */
  const get = async (url: string): Promise<{ url: string; html: string } | undefined> => {
    if (now() - started > budgetMs) throw new BudgetExceeded();
    const u = new URL(url);
    const rules = await rulesFor(u);
    if (!rules.allows(u.pathname + u.search)) { stats.skippedRobots++; return undefined; }
    const wait = Math.max(cfg.delayMs, rules.crawlDelayMs ?? 0) - (now() - (lastRequest.get(host(u)) ?? -Infinity));
    if (wait > 0) await sleep(wait);
    lastRequest.set(host(u), now());
    const res = await fetch(url);
    stats.pagesFetched++;
    const final = new URL(res.url);
    if (host(final) !== host(u)) {
      lastRequest.set(host(final), now());
      if (!(await rulesFor(final)).allows(final.pathname + final.search)) { stats.skippedRobots++; return undefined; }
    }
    return res;
  };

  const items = new Map<string, NormalizedEvent>();
  const keep = (e: NormalizedEvent | undefined) => {
    if (!e) { stats.noDate++; return; }
    if (excluded(e)) { stats.excluded++; return; }
    if ((e.endsAt ?? e.startsAt)!.getTime() < now() - PAST_GRACE_MS) { stats.past++; return; }
    if (!items.has(e.externalId)) items.set(e.externalId, e);
  };
  const pages: string[] = [];
  const queued = new Set<string>();
  /** Events from a listing that still need their page for the place, by URL. */
  const partial = new Map<string, NormalizedEvent>();

  try {
    for (const first of [src.url!, ...cfg.listingUrls]) {
      let url: string | undefined = first;
      for (let page = 0; url && page < LISTING_PAGES; page++) {
        let res: { url: string; html: string } | undefined;
        try { res = await get(url); } catch (e) {
          if (e instanceof BudgetExceeded) throw e;
          if (url === src.url) throw e; // the main listing failing is a source failure, not a page problem
          stats.fetchErrors++; break;
        }
        if (!res) break;
        stats.listings++;
        queued.add(cleanUrl(new URL(res.url))); // a listing page is never followed as an event page
        queued.add(cleanUrl(new URL(url)));
        const embedded = parseListingEvents(res.html, res.url);
        const covered = new Set<string>();
        for (const e of embedded) {
          const n = toNormalized(e, res.url, '', new Date(now()));
          if (n) covered.add(n.externalId);
          // A listing often gives only the date: read the event's own page for the place, unless it is online.
          if (n && !n.city && !n.isOnline && n.url && !queued.has(n.url)) { partial.set(n.url, n); queued.add(n.url); pages.push(n.url); continue; }
          keep(n);
        }
        for (const link of collectLinks(res.html, res.url, linkRe, excludeRe)) {
          if (covered.has(link) || queued.has(link)) continue;
          queued.add(link);
          pages.push(link);
        }
        url = nextListing(res.html, res.url, nextRe);
      }
    }
    for (const url of pages.slice(0, cfg.maxPages)) {
      const base = partial.get(url);
      partial.delete(url);
      let res: { url: string; html: string } | undefined;
      try { res = await get(url); } catch (e) {
        if (e instanceof BudgetExceeded) throw e;
        stats.fetchErrors++; if (base) keep(base); continue;
      }
      if (!res) { if (base) keep(base); continue; }
      if (!base && collectLinks(res.html, res.url, linkRe).length >= LISTING_LINKS) { stats.noDate++; continue; }
      let page: NormalizedEvent | undefined;
      try { page = readEventPage(res.html, res.url, publishedAt(res.html) ?? new Date(now())); } catch { stats.parseFailures++; if (base) keep(base); continue; }
      const links = page?.links ?? [];
      // The listing's date and title stand; the page adds what the listing lacked.
      keep(base ? { ...base, venueName: base.venueName ?? page?.venueName, city: base.city ?? page?.city, isOnline: base.isOnline || !!page?.isOnline,
        organizerName: base.organizerName ?? page?.organizerName, text: base.text || page?.text || '', ...(links.length ? { links } : {}) } : page);
    }
  } catch (e) {
    if (!(e instanceof BudgetExceeded)) throw e;
    stats.budgetHit = true;
  }
  // Listing events whose page was not reached (page cap or time budget) are kept with what the listing gave.
  for (const base of partial.values()) keep(base);
  return { items: [...items.values()], stats };
}
