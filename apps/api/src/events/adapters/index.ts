import Parser from 'rss-parser';
import ical, { type VEvent } from 'node-ical';
import type { NormalizedEvent } from '../rules.js';
import { htmlToText, parseHeaderDate, parseOrganizer, parsePlace, parseProseDate, plainLetters } from './text.js';
import { detectCity } from '../rules.js';
import { crawlSite, type CrawlStats } from './crawl.js';

export interface SourceLike { id: string; adapter: string; url: string | null; crawlConfig?: unknown }
/** What an adapter returns: the items, and for crawls the figures of the run. */
export type AdapterResult = NormalizedEvent[] | { items: NormalizedEvent[]; stats?: CrawlStats };
export type Fetcher = (url: string) => Promise<string>;

// The same identity as the crawler, so a site owner sees one reader and can find out who it is.
const UA = 'BalticNexusEventImport/1.0 (+https://balticnexus.dpdns.org)';
export const httpFetch: Fetcher = async (url) => {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`GET ${url} -> ${r.status}`);
  return r.text();
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The page repeats the title (in <title>, menus, etc.). Use the occurrence directly followed by a date header. */
export function headerDateAfterTitle(page: string, title: string, ref: Date) {
  const needle = title.replace(/\p{Extended_Pictographic}/gu, '').trim().slice(0, 25);
  for (let i = page.indexOf(needle); i >= 0; i = page.indexOf(needle, i + 1)) {
    const w = parseHeaderDate(page.slice(i, i + title.length + 200), ref);
    if (w) return w;
  }
  return undefined;
}

/** Startup Lithuania: RSS for the list, each event page header for the date (feed text as fallback). */
export async function startupLithuania(src: SourceLike, get: Fetcher = httpFetch, delayMs = 400): Promise<NormalizedEvent[]> {
  const feed = await new Parser({ customFields: { item: [['content:encoded', 'contentEncoded']] } }).parseString(await get(src.url!));
  const out: NormalizedEvent[] = [];
  for (const it of feed.items) {
    const title = plainLetters(it.title ?? '').trim();
    const body = plainLetters(htmlToText((it as any).contentEncoded ?? it.content ?? ''));
    const ref = it.pubDate ? new Date(it.pubDate) : new Date();
    let when = undefined as ReturnType<typeof parseHeaderDate>;
    if (it.link) {
      try {
        const page = plainLetters(htmlToText(await get(it.link)));
        when = headerDateAfterTitle(page, title, ref);
      } catch { /* page unavailable: fall back to feed text */ }
      if (delayMs) await pause(delayMs);
    }
    const prose = parseProseDate(body);
    const startsAt = when?.startsAt ?? prose?.startsAt;
    const endsAt = when?.endsAt ?? prose?.endsAt;
    const place = parsePlace(body, prose?.index);
    out.push({
      externalId: it.guid ?? it.link ?? title, title, url: it.link, startsAt, endsAt,
      venueName: place.venueName, city: place.city, country: undefined, organizerName: parseOrganizer(body),
      isOnline: place.isOnline && !place.venueName, text: body.slice(0, 2000),
    });
  }
  return out;
}

/** Generic RSS: dates and places from the item text only. */
export async function genericRss(src: SourceLike, get: Fetcher = httpFetch): Promise<NormalizedEvent[]> {
  const feed = await new Parser().parseString(await get(src.url!));
  return feed.items.map((it) => {
    const body = plainLetters(htmlToText(it.content ?? it.contentSnippet ?? ''));
    const when = parseProseDate(body);
    const place = parsePlace(body, when?.index);
    return { externalId: it.guid ?? it.link ?? it.title ?? '', title: plainLetters(it.title ?? '').trim(), url: it.link, startsAt: when?.startsAt, endsAt: when?.endsAt,
      venueName: place.venueName, city: place.city, organizerName: parseOrganizer(body), isOnline: place.isOnline && !place.venueName, text: body.slice(0, 2000) };
  });
}

/** iCal feeds: structured start/end/location. */
const URL_RE = /https?:\/\/\S+/g;

/** A city named as the place of the event ("... in London", "... at Kaunas"), which beats a city in a community name. */
function placeCity(title: string): string | undefined {
  for (const m of title.matchAll(/\b(?:in|at)\s+(\p{Lu}[\p{L}-]+(?:\s\p{Lu}[\p{L}-]+)?)/gu)) {
    const c = detectCity(m[1]!);
    if (c) return c;
  }
  return undefined;
}

export async function icalFeed(src: SourceLike, get: Fetcher = httpFetch): Promise<NormalizedEvent[]> {
  const data = ical.sync.parseICS(await get(src.url!));
  const out: NormalizedEvent[] = [];
  for (const v of Object.values(data)) {
    if (!v || v.type !== 'VEVENT') continue;
    const ev = v as VEvent;
    const rawLoc: string | undefined = typeof ev.location === 'string' ? ev.location : (ev.location as any)?.val;
    const desc: string = typeof ev.description === 'string' ? ev.description : (ev.description as any)?.val ?? '';
    const summary: string = typeof ev.summary === 'string' ? ev.summary : (ev.summary as any)?.val ?? '';
    // Luma exports put a link to the event in LOCATION and the public page and address in DESCRIPTION.
    const locIsLink = !!rawLoc && /^https?:\/\//.test(rawLoc.trim());
    const pageLink = /Get up-to-date information at:\s*(https?:\/\/\S+)/i.exec(desc)?.[1];
    const address = /Address:\s*\n([^\n]+)/i.exec(desc)?.[1]?.trim();
    const loc = locIsLink ? (address && !/check event page/i.test(address) ? address : undefined) : rawLoc;
    const url = (typeof ev.url === 'string' ? ev.url : (ev.url as any)?.val) ?? pageLink ?? (locIsLink ? rawLoc!.trim() : undefined);
    const prose = desc.replace(URL_RE, ' ');
    const city = (loc ? detectCity(loc) : undefined) ?? placeCity(summary) ?? detectCity(summary) ?? detectCity(prose);
    const online = /\b(online|zoom|teams|google meet|webinar)\b/i.test(`${loc ?? ''} ${prose}`) && !(loc && detectCity(loc));
    out.push({ externalId: ev.uid, title: summary, url, startsAt: ev.start ? new Date(ev.start) : undefined, endsAt: ev.end ? new Date(ev.end) : undefined,
      venueName: loc?.slice(0, 140), city, organizerName: (ev.organizer as any)?.params?.CN,
      isOnline: online, text: htmlToText(prose).slice(0, 2000) });
  }
  return out;
}

export const ADAPTERS: Record<string, (s: SourceLike) => Promise<AdapterResult>> = {
  'startup-lithuania': (s) => startupLithuania(s),
  'generic-rss': (s) => genericRss(s),
  ical: (s) => icalFeed(s),
  crawl: (s) => crawlSite(s),
};
