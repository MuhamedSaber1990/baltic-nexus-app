import { config } from '../config.js';
import type { PrismaService } from '../prisma.service.js';
import type { Locale } from '../common/i18n.js';

/**
 * The organization that runs visits (a city's investment agency, for example). It is part of every visit, signs the
 * emails and appears on the visitor's agenda. Which organization it is comes from HOST_ORG_SLUG.
 */
export interface Host { id: string | null; name: string; city: string | null }

/** Used when the host organization has not been created yet. */
const FALLBACK: Host = { id: null, name: 'The visit team', city: null };

let cached: { host: Host; at: number } | undefined;

export async function loadHost(prisma: PrismaService): Promise<Host> {
  if (cached && Date.now() - cached.at < 60_000) return cached.host;
  const o = await prisma.organization.findUnique({ where: { slug: config().HOST_ORG_SLUG }, select: { id: true, name: true, city: true } });
  if (!o) return FALLBACK; // not cached, so the host is found as soon as it is created
  const host = { id: o.id, name: o.name, city: o.city };
  cached = { host, at: Date.now() };
  return host;
}

/** Forget the cached host, for tests that create or rename it. */
export function resetHostCache() { cached = undefined; }

/**
 * The place a visit goes to, in the forms sentences need: English, and Lithuanian accusative ("į Vilnių") and
 * locative ("Vilniuje"). Cities without forms here, or no city, fall back to Lithuania.
 */
const LT_FORMS: Record<string, { acc: string; loc: string }> = {
  Vilnius: { acc: 'Vilnių', loc: 'Vilniuje' }, Kaunas: { acc: 'Kauną', loc: 'Kaune' }, Klaipėda: { acc: 'Klaipėdą', loc: 'Klaipėdoje' },
  Šiauliai: { acc: 'Šiaulius', loc: 'Šiauliuose' }, Panevėžys: { acc: 'Panevėžį', loc: 'Panevėžyje' }, Alytus: { acc: 'Alytų', loc: 'Alytuje' },
  Marijampolė: { acc: 'Marijampolę', loc: 'Marijampolėje' }, Palanga: { acc: 'Palangą', loc: 'Palangoje' },
};
export function placeOf(host: Host) {
  const lt = host.city ? LT_FORMS[host.city] : undefined;
  return lt && host.city ? { en: host.city, ltAcc: lt.acc, ltLoc: lt.loc } : { en: 'Lithuania', ltAcc: 'Lietuvą', ltLoc: 'Lietuvoje' };
}

/** The host's name as an email signature line: plain in English, in Lithuanian quotation marks in Lithuanian. */
export const signature = (host: Host, l: Locale) => (l === 'lt' ? `„${host.name}“` : host.name);
