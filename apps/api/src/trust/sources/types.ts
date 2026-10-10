import type { SourceName } from '../scoring.js';

/** What one source reported about one company at one moment. Stored as OrgFact / OrgFinancial rows. */
export interface Observation {
  source: SourceName;
  /** The page or API call the values came from. */
  sourceUrl: string;
  facts: { field: string; value: string }[];
  financials: { year: number; revenueEur: number | null; profitEur: number | null; employees: number | null }[];
}

/**
 * A pluggable external source of company facts. Add a new source by implementing this and listing it in
 * TrustService's source list; nothing else needs to change.
 */
export interface CompanySource {
  /** Used in `?source=` on the admin refresh endpoint. */
  readonly key: string;
  readonly source: SourceName;
  readonly label: string;
  /** Fetches and parses the company with this code. Throws SourceError with a message an admin can act on. */
  lookup(companyCode: string): Promise<Observation>;
}

export class SourceError extends Error {}

/** Placeholder for future sources (e.g. the State Tax Inspectorate or Sodra open data). Always explains that it is not connected. */
export class PlaceholderSource implements CompanySource {
  constructor(readonly key: string, readonly source: SourceName, readonly label: string) {}
  lookup(): Promise<Observation> { return Promise.reject(new SourceError(`${this.label} is not connected yet.`)); }
}

export const USER_AGENT = 'BalticNexusBot/1.0 (+https://balticnexus.dpdns.org; company trust checks)';

/** Strips tags and decodes the few entities company pages use. */
export function htmlText(s: string): string {
  return s.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ').trim();
}

/** "1 234 567,89 €" / "1,2 mln. €" / "-12 345" → whole euros. */
export function parseEuros(raw: string): number | null {
  const s = raw.replace(/ /g, ' ').replace(/€|eur/gi, '').trim().toLowerCase();
  const m = /(-|−)?\s*([\d\s.,]+)\s*(mlrd|mln|tūkst|tuks|k)?/.exec(s);
  if (!m) return null;
  let num = m[2].replace(/\s/g, '');
  if (/,\d{1,2}$/.test(num)) num = num.replace(/\./g, '').replace(',', '.');
  else num = num.replace(/,/g, m[3] ? '.' : '');
  let v = Number(num);
  if (!Number.isFinite(v)) return null;
  const mult = m[3]?.startsWith('mlrd') ? 1e9 : m[3]?.startsWith('mln') ? 1e6 : m[3] ? 1e3 : 1;
  v = Math.round(v * mult);
  return m[1] ? -v : v;
}
