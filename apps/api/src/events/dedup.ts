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

export interface ScoreInput { titleSimilarity: number; a: { startsAt: Date; venueName?: string | null; organizerName?: string | null }; b: { startsAt: Date; venueName?: string | null; organizerName?: string | null } }

export function score(i: ScoreInput) {
  const time = timeProximity(i.a.startsAt, i.b.startsAt);
  const place = venueOrOrganizerMatch(i.a, i.b);
  const total = Math.round((0.5 * i.titleSimilarity + 0.3 * time + 0.2 * place) * 100) / 100;
  return { total, reasons: { titleSimilarity: Math.round(i.titleSimilarity * 100) / 100, timeProximity: Math.round(time * 100) / 100, venueOrOrganizerMatch: place } };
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
