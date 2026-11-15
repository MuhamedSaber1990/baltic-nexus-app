import { ABROAD_ALIASES, ABROAD_CITIES, CITY_ALIASES, HUB_CITIES, ONLINE_CITY, OTHER_BALTIC_CITIES, TOWN_ALIASES, ABROAD_COUNTRIES, OTHER_BALTIC_COUNTRIES } from './taxonomy.js';

export interface NormalizedEvent {
  externalId: string;
  title: string;
  url?: string;
  startsAt?: Date;
  endsAt?: Date;
  /** The source gives a date but no time; startsAt is then 09:00 Vilnius time and is not shown. */
  allDay?: boolean;
  venueName?: string;
  city?: string;
  country?: string;
  organizerName?: string;
  isOnline: boolean;
  text: string;
  /** Pages on other sites that the event's page links to (see linkKey), as evidence for duplicate detection. */
  links?: string[];
}

export type Verdict = { ok: true } | { ok: false; reason: string };

/**
 * Publication rules for imported records (MVP.md "Publication rules").
 * A record that fails is HELD for an admin with a human-readable reason, never published.
 */
export function evaluate(e: NormalizedEvent, now = new Date()): Verdict {
  if (!e.startsAt || Number.isNaN(e.startsAt.getTime())) return { ok: false, reason: 'No event date found' };
  if ((e.endsAt ?? e.startsAt) < now) return { ok: false, reason: 'Event is in the past' };
  if (e.isOnline && (!e.city || e.city === ONLINE_CITY)) return { ok: true };
  if (!e.city) return { ok: false, reason: 'No location found' };
  if (HUB_CITIES[e.city]) return { ok: true };
  if (OTHER_BALTIC_CITIES.includes(e.city)) return { ok: false, reason: `Outside Lithuania (${e.city})` };
  if (OTHER_BALTIC_COUNTRIES.includes(e.city)) return { ok: false, reason: `Outside Lithuania (${e.city})` };
  if (ABROAD_CITIES.includes(e.city) || ABROAD_COUNTRIES.includes(e.city)) return { ok: false, reason: `Outside the Baltics (${e.city})` };
  return { ok: false, reason: `Unrecognized city (${e.city})` };
}

/** Where a record is stored: its city, or the online city when it happens only online. */
export function placeOf(e: Pick<NormalizedEvent, 'city' | 'country' | 'isOnline'>): { city?: string; country?: string; format: 'IN_PERSON' | 'ONLINE' | 'HYBRID' } {
  if (e.isOnline && (!e.city || e.city === ONLINE_CITY)) return { city: ONLINE_CITY, country: 'Lithuania', format: 'ONLINE' };
  return { city: e.city, country: e.city ? HUB_CITIES[e.city] ?? e.country : undefined, format: e.isOnline ? 'HYBRID' : 'IN_PERSON' };
}

const NAMES = [...Object.keys(HUB_CITIES), ...Object.keys(CITY_ALIASES), ...OTHER_BALTIC_CITIES, ...ABROAD_CITIES, ...Object.keys(ABROAD_ALIASES),
  ...Object.keys(TOWN_ALIASES)];
// \b only knows ASCII letters, so "Šiauliai" never matched; look for any letter around the name instead.
const PATTERNS = NAMES.map((name) => ({ name, re: new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`, 'iu') }));

/** A university or college name followed by the name of its branch: academy, faculty or branch campus. */
const BRANCH_OF = /(?<![\p{L}\p{N}])\p{L}+(?:\s+\p{L}+)?\s+(?:universitet|kolegij)\p{L}*\s+(?=\p{L}+\s+(?:akademij|fakultet|filial)\p{L}*)/giu;

/** Finds the first known city named in a piece of text, in its standard spelling. */
export function detectCity(text: string): string | undefined {
  // "Vilniaus universiteto Šiaulių akademija" is in Šiauliai: blank out the university's own city (keeping
  // the positions) when a branch in another city follows it.
  text = text.replace(BRANCH_OF, (m) => ' '.repeat(m.length));
  let best: { city: string; idx: number } | undefined;
  for (const { name, re } of PATTERNS) {
    const idx = text.search(re);
    if (idx >= 0 && (!best || idx < best.idx)) best = { city: name, idx };
  }
  if (!best) return undefined;
  return CITY_ALIASES[best.city] ?? ABROAD_ALIASES[best.city] ?? TOWN_ALIASES[best.city] ?? (best.city === 'Kraków' ? 'Krakow' : best.city);
}
