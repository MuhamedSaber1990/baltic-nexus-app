import { GOALS, type Goal } from '../common/taxonomy.js';

export type Role = 'GENERAL' | 'INVESTOR' | 'BUSINESS' | 'STARTUP' | 'ENTREPRENEUR';
export interface MatchProfile { role: Role; interests: string[]; goals: string[]; industry?: string | null }
export interface Match { total: number; parts: { goals: number; interests: number; roles: number; context: number }; reasons: string[] }

/** How naturally two roles meet. Symmetric; unknown pairs get a low base. */
const ROLE_FIT: Record<string, number> = {
  'INVESTOR|STARTUP': 1, 'ENTREPRENEUR|INVESTOR': 0.8, 'BUSINESS|STARTUP': 0.9, 'BUSINESS|ENTREPRENEUR': 0.7, 'BUSINESS|INVESTOR': 0.6,
  'BUSINESS|BUSINESS': 0.6, 'INVESTOR|INVESTOR': 0.4, 'STARTUP|STARTUP': 0.4, 'ENTREPRENEUR|STARTUP': 0.5, 'ENTREPRENEUR|ENTREPRENEUR': 0.4,
};
const roleFit = (a: Role, b: Role) => (a === 'GENERAL' || b === 'GENERAL' ? 0.3 : ROLE_FIT[[a, b].sort().join('|')] ?? 0.3);

const label = (g: string) => (GOALS as Record<string, { label: string }>)[g]?.label.toLowerCase() ?? g;

/** Share of A's goals that someone with B's goals can help with. */
function goalFit(a: string[], b: string[]): { score: number; pairs: [string, string][] } {
  if (!a.length) return { score: 0, pairs: [] };
  const pairs: [string, string][] = [];
  let hit = 0;
  for (const g of a) {
    const wants = (GOALS as Record<string, { complements: readonly string[] }>)[g]?.complements ?? [];
    const match = b.find((x) => wants.includes(x));
    if (match) { hit++; pairs.push([g, match]); }
  }
  return { score: hit / a.length, pairs };
}

/**
 * Match score from 0 to 1: 40% complementary goals (both directions), 30% shared interests (overlap
 * coefficient, so people with many interests aren't penalized), 20% role fit, 10% same industry.
 * Pure and deterministic; the reasons explain the score in plain words.
 */
export function score(me: MatchProfile, them: MatchProfile): Match {
  const ab = goalFit(me.goals, them.goals);
  const ba = goalFit(them.goals, me.goals);
  const goals = me.goals.length && them.goals.length ? (ab.score + ba.score) / 2 : 0;
  const shared = me.interests.filter((i) => them.interests.includes(i));
  const interests = me.interests.length && them.interests.length ? shared.length / Math.min(me.interests.length, them.interests.length) : 0;
  const roles = roleFit(me.role, them.role);
  const sameIndustry = !!me.industry && !!them.industry && me.industry.trim().toLowerCase() === them.industry.trim().toLowerCase();
  const context = sameIndustry ? 1 : 0;
  const total = Math.round((0.4 * goals + 0.3 * interests + 0.2 * roles + 0.1 * context) * 100) / 100;

  const reasons: string[] = [];
  for (const [mine, theirs] of ab.pairs.slice(0, 2)) reasons.push(mine === theirs ? `You both want to ${label(mine)}` : `You want to ${label(mine)}; they want to ${label(theirs)}`);
  for (const [theirs, mine] of ba.pairs.filter(([t]) => !ab.pairs.some(([, x]) => x === t)).slice(0, 1)) reasons.push(`They want to ${label(theirs)}, which fits your goal to ${label(mine)}`);
  if (shared.length) reasons.push(`Shared interests: ${shared.slice(0, 3).join(', ')}`);
  if (sameIndustry) reasons.push(`Both in ${them.industry}`);
  return { total, parts: { goals, interests, roles, context }, reasons };
}

export const MATCH_THRESHOLD = 0.35;
export type { Goal };
