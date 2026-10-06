import { ABROAD_CITIES, HUB_CITIES, OTHER_BALTIC_CITIES } from './taxonomy.js';

export interface NormalizedEvent {
  externalId: string;
  title: string;
  url?: string;
  startsAt?: Date;
  endsAt?: Date;
  venueName?: string;
  city?: string;
  country?: string;
  organizerName?: string;
  isOnline: boolean;
  text: string;
}

export type Verdict = { ok: true } | { ok: false; reason: string };

/**
 * Publication rules for imported records (MVP.md "Publication rules").
 * A record that fails is HELD for an admin with a human-readable reason, never published.
 */
export function evaluate(e: NormalizedEvent, now = new Date()): Verdict {
  if (!e.startsAt || Number.isNaN(e.startsAt.getTime())) return { ok: false, reason: 'No event date found' };
  if ((e.endsAt ?? e.startsAt) < now) return { ok: false, reason: 'Event is in the past' };
  if (e.isOnline && !e.city) return { ok: false, reason: 'Online only, no city' };
  if (!e.city) return { ok: false, reason: 'No location found' };
  if (HUB_CITIES[e.city]) return { ok: true };
  if (OTHER_BALTIC_CITIES.includes(e.city)) return { ok: false, reason: `City outside hub (${e.city})` };
  if (ABROAD_CITIES.includes(e.city)) return { ok: false, reason: `Outside the Baltics (${e.city})` };
  return { ok: false, reason: `Unrecognized city (${e.city})` };
}

/** Finds the first known city named in a piece of text. Hub cities win over others. */
export function detectCity(text: string): string | undefined {
  const all = [...Object.keys(HUB_CITIES), ...OTHER_BALTIC_CITIES, ...ABROAD_CITIES];
  let best: { city: string; idx: number } | undefined;
  for (const c of all) {
    const idx = text.search(new RegExp(`\\b${c}\\b`, 'i'));
    if (idx >= 0 && (!best || idx < best.idx)) best = { city: c, idx };
  }
  if (!best) return undefined;
  return best.city === 'Klaipeda' ? 'Klaipėda' : best.city === 'Kraków' ? 'Krakow' : best.city;
}
