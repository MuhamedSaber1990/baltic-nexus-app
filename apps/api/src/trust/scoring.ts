/**
 * Pure trust logic: picks the current value per field from all observations and scores an organization.
 * No database access here, so every rule can be tested with constructed facts.
 */

export type SourceName = 'REGISTRY' | 'REKVIZITAI' | 'ADMIN' | 'ORG';
export type Tier = 'DIAMOND' | 'GOLD' | 'SILVER' | 'BRONZE' | 'UNRATED';

/** Fields copied to the organization as its current registry facts. */
export const FACT_FIELDS = ['legalName', 'companyCode', 'vatCode', 'address', 'foundedAt', 'legalForm', 'employees', 'naceCode'] as const;
export type FactField = (typeof FACT_FIELDS)[number];
/** Fields only external sources and platform admins may set. */
export const CONTROL_FIELDS = ['status', 'flags'] as const;

/** Normalized registry status values. Anything else is kept as the source wrote it. */
export const ACTIVE_STATUS = 'ACTIVE';
export const NEGATIVE_FLAGS = ['liquidation', 'bankruptcy', 'tax_debt', 'deregistered', 'restructuring'] as const;

export interface FactRow { field: string; value: string; source: SourceName; sourceUrl: string | null; observedAt: Date }
export interface FinancialRow { year: number; revenueEur: number | null; profitEur: number | null; employees: number | null; source: SourceName; sourceUrl: string | null; observedAt: Date }
export interface Resolved { value: string; source: SourceName; sourceUrl: string | null; observedAt: Date }

/** Per field, the most recently observed value wins, whatever its source. */
export function resolveFacts(facts: FactRow[]): Record<string, Resolved> {
  const out: Record<string, Resolved> = {};
  for (const f of facts) {
    const cur = out[f.field];
    if (!cur || f.observedAt.getTime() > cur.observedAt.getTime()) out[f.field] = { value: f.value, source: f.source, sourceUrl: f.sourceUrl, observedAt: f.observedAt };
  }
  return out;
}

/** Per year, the most recently observed row wins. Sorted by year, oldest first. */
export function resolveFinancials(rows: FinancialRow[]): FinancialRow[] {
  const byYear = new Map<number, FinancialRow>();
  for (const r of rows) {
    const cur = byYear.get(r.year);
    if (!cur || r.observedAt.getTime() > cur.observedAt.getTime()) byYear.set(r.year, r);
  }
  return [...byYear.values()].sort((a, b) => a.year - b.year);
}

/** The newest value of a field from each source separately (used for flags: any source can raise one). */
export function latestPerSource(facts: FactRow[], field: string): FactRow[] {
  const by = new Map<SourceName, FactRow>();
  for (const f of facts) {
    if (f.field !== field) continue;
    const cur = by.get(f.source);
    if (!cur || f.observedAt.getTime() > cur.observedAt.getTime()) by.set(f.source, f);
  }
  return [...by.values()];
}

export interface BreakdownItem { key: string; label: string; points: number; max: number; reason: string; source: string | null; sourceUrl: string | null }
export interface Assessment { score: number; tier: Tier; breakdown: BreakdownItem[] }
export interface ScoreInput { facts: FactRow[]; financials: FinancialRow[]; verifiedAt: Date | null; verifiedBy: string | null; now?: Date }

export function tierFor(score: number): Tier {
  if (score >= 90) return 'DIAMOND';
  if (score >= 70) return 'GOLD';
  if (score >= 60) return 'SILVER';
  if (score >= 40) return 'BRONZE';
  return 'UNRATED';
}

const YEAR_MS = 365.25 * 24 * 3600_000;
const label = (s: SourceName | null | undefined) => s ?? null;
const pct = (x: number) => `${x >= 0 ? '+' : ''}${Math.round(x * 100)}%`;

/** Splits a flags value ("liquidation,tax_debt") into known and unknown non-empty items. */
export function parseFlags(value: string): string[] {
  return value.split(',').map((s) => s.trim().toLowerCase()).filter((s) => s && s !== 'none');
}

/** Scores an organization 0-100 by the published points table. Each item says why and from which source. */
export function scoreOrganization(input: ScoreInput): Assessment {
  const now = input.now ?? new Date();
  const facts = resolveFacts(input.facts);
  const fin = resolveFinancials(input.financials);
  const items: BreakdownItem[] = [];

  // 1. Registered and active in the registry (20). Only the registry or Rekvizitai can say so.
  const external = input.facts.filter((f) => f.source === 'REGISTRY' || f.source === 'REKVIZITAI');
  const status = resolveFacts(external.filter((f) => f.field === 'status')).status;
  const registered = status?.value === ACTIVE_STATUS;
  items.push({ key: 'registered', label: 'Registered and active in the registry', max: 20, points: registered ? 20 : 0,
    reason: !status ? 'No registry record found yet.' : registered ? 'The register lists the company as active.' : `The register lists the status as "${status.value}".`,
    source: label(status?.source), sourceUrl: status?.sourceUrl ?? null });

  // 2. Company age (0 under a year, 15 at ten years or more, linear between).
  const founded = facts.foundedAt;
  const foundedDate = founded ? new Date(founded.value) : null;
  let agePts = 0; let ageReason = 'No registration date known.';
  if (foundedDate && !Number.isNaN(foundedDate.getTime())) {
    const years = (now.getTime() - foundedDate.getTime()) / YEAR_MS;
    agePts = years < 1 ? 0 : years >= 10 ? 15 : Math.round((15 * (years - 1)) / 9);
    ageReason = `Registered ${founded!.value.slice(0, 10)}, ${Math.max(0, Math.floor(years))} full years ago.`;
  }
  items.push({ key: 'age', label: 'Company age', max: 15, points: agePts, reason: ageReason, source: label(founded?.source), sourceUrl: founded?.sourceUrl ?? null });

  // 3. Revenue history (at least two years) and 4. growth over the last two years.
  const withRevenue = fin.filter((r) => r.revenueEur != null);
  const last = withRevenue.at(-1); const prev = withRevenue.at(-2);
  items.push({ key: 'revenueHistory', label: 'Revenue history', max: 15, points: withRevenue.length >= 2 ? 15 : 0,
    reason: withRevenue.length >= 2 ? `Revenue known for ${withRevenue.length} years (${withRevenue[0].year}-${last!.year}).` : withRevenue.length === 1 ? `Revenue known only for ${last!.year}.` : 'No revenue figures yet.',
    source: label(last?.source), sourceUrl: last?.sourceUrl ?? null });
  let growthPts = 0; let growthReason = 'Needs revenue for two years.';
  if (last && prev) {
    const r0 = prev.revenueEur!; const r1 = last.revenueEur!;
    const g = r0 > 0 ? (r1 - r0) / r0 : r1 > 0 ? 1 : 0;
    growthPts = g >= 0.2 ? 15 : g >= -0.02 ? 7 + Math.round((8 * Math.max(0, g)) / 0.2) : 0;
    growthReason = `${prev.year} to ${last.year}: ${pct(g)} (20% or more earns all points, flat earns 7, decline earns none).`;
  }
  items.push({ key: 'growth', label: 'Revenue growth', max: 15, points: growthPts, reason: growthReason, source: label(last?.source), sourceUrl: last?.sourceUrl ?? null });

  // 5. Profitable last year (10).
  const withProfit = fin.filter((r) => r.profitEur != null).at(-1);
  items.push({ key: 'profitable', label: 'Profitable last year', max: 10, points: withProfit && withProfit.profitEur! > 0 ? 10 : 0,
    reason: withProfit ? `${withProfit.year}: ${withProfit.profitEur! > 0 ? 'profit' : 'no profit'} of €${withProfit.profitEur!.toLocaleString('en-US')}.` : 'No profit figures yet.',
    source: label(withProfit?.source), sourceUrl: withProfit?.sourceUrl ?? null });

  // 6. Employees (10 at 50 or more, scaled below).
  const empFact = facts.employees;
  const empFin = fin.filter((r) => r.employees != null).at(-1);
  const useFact = empFact && (!empFin || empFact.observedAt.getTime() >= empFin.observedAt.getTime());
  const employees = useFact ? Number(empFact.value) : empFin?.employees ?? null;
  const empPts = employees != null && Number.isFinite(employees) ? Math.min(10, Math.round((10 * Math.max(0, employees)) / 50)) : 0;
  items.push({ key: 'employees', label: 'Employees', max: 10, points: empPts, reason: employees != null ? `${employees} employees (50 or more earns all points).` : 'Number of employees unknown.',
    source: label(useFact ? empFact.source : empFin?.source), sourceUrl: (useFact ? empFact.sourceUrl : empFin?.sourceUrl) ?? null });

  // 7. Verified by a startup hub or an admin (10).
  const byHub = input.verifiedBy?.startsWith('hub:');
  items.push({ key: 'verified', label: 'Verified by a startup hub or an admin', max: 10, points: input.verifiedAt ? 10 : 0,
    reason: input.verifiedAt ? (byHub ? 'Confirmed as a member by a partner startup hub.' : 'Verified by a Baltic Nexus admin.') : 'Not verified yet.',
    source: input.verifiedAt ? (byHub ? 'HUB' : 'ADMIN') : null, sourceUrl: null });

  // 8. No negative flags from any source (5). Needs at least one independent check.
  const flagged = latestPerSource(input.facts, 'flags').flatMap((f) => parseFlags(f.value).map((flag) => ({ flag, f })));
  const statusFlag = status && status.value !== ACTIVE_STATUS && /liquid|bankrupt|deregist|restruct/i.test(status.value) ? status : null;
  const checked = input.facts.some((f) => f.source !== 'ORG');
  const clean = checked && !flagged.length && !statusFlag;
  const firstFlag = flagged[0]?.f ?? statusFlag;
  items.push({ key: 'noFlags', label: 'No negative flags', max: 5, points: clean ? 5 : 0,
    reason: !checked ? 'No independent source checked yet.' : clean ? 'No liquidation, bankruptcy or tax debt reported by any source.'
      : `Flagged: ${[...new Set([...flagged.map((x) => x.flag.replace('_', ' ')), ...(statusFlag ? [statusFlag.value] : [])])].join(', ')}.`,
    source: label(firstFlag?.source), sourceUrl: firstFlag?.sourceUrl ?? null });

  const score = Math.max(0, Math.min(100, items.reduce((s, i) => s + i.points, 0)));
  return { score, tier: tierFor(score), breakdown: items };
}
