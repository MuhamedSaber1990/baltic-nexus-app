import { describe, expect, it } from 'vitest';
import { MATCH_THRESHOLD, score } from '../src/matching/score.js';

const founder = { role: 'STARTUP' as const, interests: ['Fintech', 'AI and data'], goals: ['RAISE_FUNDING', 'FIND_CUSTOMERS'], industry: 'Payments' };
const investor = { role: 'INVESTOR' as const, interests: ['Fintech', 'Software and SaaS'], goals: ['INVEST'], industry: 'Venture capital' };
const bank = { role: 'BUSINESS' as const, interests: ['Fintech'], goals: ['OFFER_PILOTS', 'FIND_SUPPLIERS'], industry: 'payments' };

describe('match score', () => {
  it('rates complementary goals, shared interests and fitting roles highly, with readable reasons', () => {
    const m = score(founder, investor);
    expect(m.total).toBeGreaterThanOrEqual(MATCH_THRESHOLD);
    expect(m.reasons).toContain('You want to raise funding; they want to invest in startups');
    expect(m.reasons).toContain('Shared interests: Fintech');
    expect(score(founder, bank).reasons.some((r) => r.startsWith('Both in'))).toBe(true);
  });

  it('is symmetric and stays between 0 and 1', () => {
    for (const [a, b] of [[founder, investor], [founder, bank], [investor, bank]] as const) {
      expect(score(a, b).total).toBe(score(b, a).total);
      expect(score(a, b).total).toBeGreaterThanOrEqual(0);
      expect(score(a, b).total).toBeLessThanOrEqual(1);
    }
  });

  it('gives an empty profile only the small role part, below the threshold', () => {
    const empty = { role: 'GENERAL' as const, interests: [], goals: [] };
    const m = score(empty, investor);
    expect(m.total).toBe(0.06);
    expect(m.total).toBeLessThan(MATCH_THRESHOLD);
    expect(m.reasons).toEqual([]);
  });

  it('ranks a goal complement above a mere shared interest', () => {
    const sameInterestOnly = { role: 'INVESTOR' as const, interests: ['Fintech', 'AI and data'], goals: ['LEARN'] };
    expect(score(founder, investor).total).toBeGreaterThan(score(founder, sameInterestOnly).total);
  });
});
