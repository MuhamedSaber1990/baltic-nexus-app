import type { FundraisingOpportunity, StartupProfile } from '../generated/prisma/client.js';

/**
 * The anonymous card: the only startup shape investors see before an accepted, disclosed introduction.
 * Never add company name, website, LinkedIn, email, phone, logo or deck metadata here.
 */
export function anonymousCard(s: StartupProfile, o?: FundraisingOpportunity | null) {
  const raising = o?.fundraisingStatus === 'CURRENTLY_FUNDRAISING';
  return {
    id: s.id,
    incorporationCountry: s.incorporationCountry,
    headquartersCountry: s.headquartersCountry,
    primarySector: s.primarySector,
    sectorTags: s.sectorTags,
    shortSummary: s.shortSummary,
    stage: o?.stage ?? null,
    fundraisingStatus: o?.fundraisingStatus ?? 'NOT_CURRENTLY_FUNDRAISING',
    amount: raising && o ? { mode: o.amountMode, minEur: o.amountMinEur, maxEur: o.amountMaxEur } : null,
    plannedUseOfFunds: raising ? o?.plannedUseOfFunds ?? null : null,
    traction: o?.tractionSummary ? { summary: o.tractionSummary, metricLabel: o.tractionMetricLabel, metricValue: o.tractionMetricValue, period: o.tractionPeriod, verified: o.tractionVerified } : null,
  };
}

/** Guards the "summary must not identify the company" rule before opt-in. */
export function identifyingProblems(s: Pick<StartupProfile, 'companyName' | 'website' | 'shortSummary'>, o?: Pick<FundraisingOpportunity, 'tractionSummary'> | null): string[] {
  const out: string[] = [];
  const text = `${s.shortSummary} ${o?.tractionSummary ?? ''}`.toLowerCase();
  const core = s.companyName.toLowerCase().replace(/\b(uab|oü|ou|sia|as|ab|ltd|inc|gmbh)\b|\(.*?\)/g, '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter((w) => w.length > 3 && !['demo', 'fictional'].includes(w));
  for (const w of core) if (text.includes(w)) out.push(`The summary or traction mentions "${w}", which may identify the company.`);
  try {
    const host = new URL(s.website).hostname.replace(/^www\./, '').split('.')[0]!;
    if (host.length > 3 && text.includes(host)) out.push(`The summary or traction mentions "${host}" from the website address.`);
  } catch { /* invalid website is validated elsewhere */ }
  return out;
}

export const BALTIC = ['EE', 'LV', 'LT'];
export const isEligible = (inc: string, hq: string) => BALTIC.includes(inc) || BALTIC.includes(hq);
