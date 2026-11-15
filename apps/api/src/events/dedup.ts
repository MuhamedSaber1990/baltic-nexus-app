/** Duplicate scoring (MVP_BUILD_PLAN.md "Deduplication rule"). Pure functions so the rule is unit-tested. */
export const AUTO_MERGE = 0.9;
export const REVIEW = 0.7;

export function normalizeTitle(t: string): string {
  return t
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')       // strip accents
    .replace(/\p{Extended_Pictographic}/gu, ' ')             // strip emoji
    .toLowerCase()
    .replace(/\b(19|20)\d{2}\b/g, ' ')                       // edition years
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 1 within 30 minutes, falling linearly to 0 at 2 hours. */
export function timeProximity(a: Date, b: Date): number {
  const mins = Math.abs(a.getTime() - b.getTime()) / 60_000;
  if (mins <= 30) return 1;
  if (mins >= 120) return 0;
  return 1 - (mins - 30) / 90;
}

function norm(s?: string | null) { return s ? normalizeTitle(s) : ''; }

export function venueOrOrganizerMatch(a: { venueName?: string | null; organizerName?: string | null }, b: { venueName?: string | null; organizerName?: string | null }): number {
  const va = norm(a.venueName), vb = norm(b.venueName), oa = norm(a.organizerName), ob = norm(b.organizerName);
  if (va && vb && (va.includes(vb) || vb.includes(va))) return 1;
  if (oa && ob && oa === ob) return 1;
  return 0;
}

/** What the score needs to know about each event. `allDay`: the source gave a date but no time. */
export interface ScoredEvent { startsAt: Date; allDay?: boolean | null; venueName?: string | null; organizerName?: string | null }
export interface ScoreInput { titleSimilarity: number; a: ScoredEvent; b: ScoredEvent; /** One event's page links to the other's page. */ linked?: boolean }

/** A link from one event page to the other counts as a title match of at least this much. */
export const LINK_TITLE_FLOOR = 0.8;

export function score(i: ScoreInput) {
  // A page without a time says nothing about the hour, so the hour cannot count against the pair.
  const time = i.a.allDay || i.b.allDay ? 1 : timeProximity(i.a.startsAt, i.b.startsAt);
  const place = venueOrOrganizerMatch(i.a, i.b);
  const title = i.linked ? Math.max(i.titleSimilarity, LINK_TITLE_FLOOR) : i.titleSimilarity;
  const total = Math.round((0.5 * title + 0.3 * time + 0.2 * place) * 100) / 100;
  return { total, reasons: { titleSimilarity: Math.round(title * 100) / 100, timeProximity: Math.round(time * 100) / 100, venueOrOrganizerMatch: place, ...(i.linked ? { linked: true } : {}) } };
}

export function decide(total: number): 'MERGE' | 'REVIEW' | 'DISTINCT' {
  return total >= AUTO_MERGE ? 'MERGE' : total >= REVIEW ? 'REVIEW' : 'DISTINCT';
}

/** Trigram similarity, same method as PostgreSQL pg_trgm (words padded "  w "), on normalized titles. */
export function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (const w of normalizeTitle(s).split(' ').filter(Boolean)) {
    const p = `  ${w} `;
    for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3));
  }
  return out;
}
export function titleSimilarity(a: string, b: string): number {
  const A = trigrams(a), B = trigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

/** Names written in quotation marks in a title, normalized; one-word names (a venue or a brand) are left out. */
export function quotedNames(title: string): string[] {
  return [...title.matchAll(/[„“"«]([^„“”"«»]{3,160})[“”"»]/g)].map((m) => normalizeTitle(m[1]!)).filter((q) => q.split(' ').length >= 2);
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'del', 'apie', 'kaip']);
const words = (title: string) => new Set(normalizeTitle(title).split(' ').filter((w) => w.length >= 3 && !STOP.has(w)));

/**
 * How strongly two titles name the same event, 0 to 1. Different sites word the same event differently, so besides
 * the overall similarity of the letters two more signs count:
 *  - a quoted event name of one title appears in the other (0.9): „Stiprus regionas“ inside different wording;
 *  - the shorter title's words are nearly all in the longer one, at least three of them (0.85).
 */
export function titleMatch(a: string, b: string): number {
  let best = titleSimilarity(a, b);
  const na = ` ${normalizeTitle(a)} `, nb = ` ${normalizeTitle(b)} `;
  if (quotedNames(a).some((q) => nb.includes(` ${q} `)) || quotedNames(b).some((q) => na.includes(` ${q} `))) best = Math.max(best, 0.9);
  const wa = words(a), wb = words(b);
  let shared = 0; for (const w of wa) if (wb.has(w)) shared++;
  if (shared >= 3 && shared / Math.min(wa.size, wb.size) >= 0.8) best = Math.max(best, 0.85);
  return best;
}

/** A web address reduced to site and path, so the same page compares equal however the link was written. */
export function linkKey(url: string): string | undefined {
  try {
    const u = new URL(url);
    let path = u.pathname; try { path = decodeURIComponent(path); } catch { /* keep the raw path */ }
    return (u.hostname.replace(/^www\./, '') + path.replace(/\/+$/, '')).toLowerCase();
  } catch { return undefined; }
}

export interface PairEvent extends ScoredEvent { title: string; city?: string | null; url?: string | null; /** linkKey of each page on another site that this event's page links to. */ links?: string[] | null }

const localDay = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Vilnius' });
const linksTo = (from: PairEvent, to: PairEvent) => { const k = to.url ? linkKey(to.url) : undefined; return !!k && !!from.links?.includes(k); };

/**
 * The whole duplicate decision for two events. They are compared only when they fall on the same local date and are
 * in the same city, or when one page links to the other (a registration page often names no city).
 */
export function judgePair(a: PairEvent, b: PairEvent) {
  const linked = linksTo(a, b) || linksTo(b, a);
  const sameDay = localDay(a.startsAt) === localDay(b.startsAt);
  const sameCity = !!a.city && a.city === b.city;
  const s = score({ titleSimilarity: titleMatch(a.title, b.title), a, b, linked });
  const compared = sameDay && (sameCity || linked);
  const why = compared ? '' : [sameDay ? '' : 'different date', sameCity || linked ? '' : 'different or missing city'].filter(Boolean).join(', ');
  return { ...s, linked, compared, decision: compared ? decide(s.total) : ('NOT COMPARED' as const), why };
}

