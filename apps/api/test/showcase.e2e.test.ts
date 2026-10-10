import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
let S: any;
let identifyingProblems: (i: any) => string[];

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  S = await import('../dist/seed/seed-showcase.js');
  ({ identifyingProblems } = await import('../dist/ideas/ideas.service.js'));
});
afterAll(async () => {
  if (S && prisma) await S.removeShowcase(prisma);
  await app?.close();
});

const sampleIdeas = () => prisma.idea.findMany({ where: { author: S.sampleUserWhere }, include: { sections: true } });

describe('Showcase sample data', () => {
  it('creates labelled organizations with genuine trust scores, people and ideas, and refreshes without duplicating', async () => {
    const made = await S.seedShowcase(prisma);
    expect(made).toMatchObject({ organizations: 12, people: 16, ideas: 8, hubConfirmed: 2 });
    await S.seedShowcase(prisma);

    const orgs = await prisma.organization.findMany({ where: S.sampleOrgWhere, include: { _count: { select: { members: true, facts: true, financials: true } } } });
    expect(orgs).toHaveLength(12);
    for (const o of orgs) {
      expect(o.isSample).toBe(true);
      expect(o.name.endsWith(' (sample)')).toBe(true);
      expect(o.companyCode).toMatch(/^9999\d{5}$/);
      expect(o.trustScore).not.toBeNull();
      expect(o._count.members).toBeGreaterThanOrEqual(1);
      expect(o._count.facts).toBeGreaterThan(0);
    }
    const tiers = new Set(orgs.map((o: any) => o.trustTier));
    expect(tiers.size).toBeGreaterThanOrEqual(3);
    // Fictional companies earn no registry points, so no sample reaches Diamond.
    expect(tiers.has('DIAMOND')).toBe(false);
    expect(tiers.has('GOLD') || tiers.has('SILVER')).toBe(true);
    expect(tiers.has('UNRATED')).toBe(true);

    // Hub-confirmed startups are verified and scored higher than before the confirmation.
    const hub = orgs.find((o: any) => o.kind === 'STARTUP_HUB');
    const confirmed = await prisma.hubMembership.findMany({ where: { hubOrgId: hub.id, confirmedAt: { not: null } } });
    expect(confirmed).toHaveLength(2);
    for (const m of confirmed) {
      const s = orgs.find((o: any) => o.id === m.startupOrgId);
      expect(s.verifiedAt).not.toBeNull();
      expect(s.verifiedBy).toBe(`hub:${hub.id}`);
      const [after, before] = await prisma.trustAssessment.findMany({ where: { orgId: s.id }, orderBy: { computedAt: 'desc' }, take: 2 });
      expect(after.score).toBe(s.trustScore);
      expect(after.score).toBeGreaterThan(before.score);
      expect(after.breakdown.find((b: any) => b.key === 'verified').points).toBe(10);
    }

    const users = await prisma.user.findMany({ where: S.sampleUserWhere, include: { profile: true } });
    expect(users).toHaveLength(16);
    expect(users.every((u: any) => u.displayName.endsWith(' (sample)') && !u.emailVerifiedAt && !u.isDemo && u.profile?.discoverable)).toBe(true);
    expect(users.filter((u: any) => u.verifiedInvestorAt)).toHaveLength(2);

    const ideas = await sampleIdeas();
    expect(ideas).toHaveLength(8);
    expect(ideas.filter((i: any) => i.visibility === 'UNLISTED' && i.unlistedTokenHash)).toHaveLength(1);
    for (const i of ideas) {
      expect(i.status).toBe('ACTIVE');
      expect(i.publishedAt).not.toBeNull();
      expect(i.summary.length).toBeLessThanOrEqual(280);
      expect(identifyingProblems(i)).toEqual([]);
      expect(i.sections).toHaveLength(8);
      const locked = new Set(i.sections.filter((s: any) => s.locked).map((s: any) => s.kind));
      for (const k of ['FINANCIALS', 'DESIGN_DOC', 'PORTFOLIO']) expect(locked.has(k)).toBe(true);
      for (const k of ['PROBLEM', 'SOLUTION', 'MONETIZATION', 'PITCH_VIDEO']) expect(locked.has(k)).toBe(false);
      // Unlocked section texts would pass the identifying-text check too.
      for (const s of i.sections.filter((x: any) => !x.locked)) expect(identifyingProblems({ ...i, summary: s.body, tractionSummary: null, useOfFunds: null })).toEqual([]);
      expect(i.sections.find((s: any) => s.kind === 'PITCH_VIDEO').url).toMatch(/^https:\/\/vimeo\.com\//);
    }
    expect(ideas.filter((i: any) => i.kind === 'PITCH')).toHaveLength(5);
    expect(ideas.filter((i: any) => i.kind === 'PATENT')).toHaveLength(2);
  }, 180_000);

  it('shows Investors the public sample ideas without locked section bodies', async () => {
    if (!(await prisma.organization.count({ where: S.sampleOrgWhere }))) await S.seedShowcase(prisma);
    const inv = await persona(app, prisma, 'showcase-investor', { accountType: 'INVESTOR' });
    const ideas = await sampleIdeas();
    for (const i of ideas) {
      const list = (await inv.agent.get('/api/ideas').query({ q: i.summary.slice(0, 40) }).expect(200)).body;
      expect(list.some((c: any) => c.id === i.id)).toBe(i.visibility === 'PUBLIC');
      if (i.visibility !== 'PUBLIC') continue;
      const res = await inv.agent.get(`/api/ideas/${i.id}`).expect(200);
      const json = JSON.stringify(res.body);
      for (const s of i.sections) {
        if (s.locked) expect(json).not.toContain(s.body);
        else expect(json).toContain(s.body);
      }
      expect(json).not.toContain(i.companyName);
    }
  }, 120_000);

  it('removes only showcase sample rows', async () => {
    if (!(await prisma.organization.count({ where: S.sampleOrgWhere }))) await S.seedShowcase(prisma);
    const real = await prisma.organization.create({ data: { slug: `sample-not-showcase-${RUN}`, name: 'Real company', kind: 'BUSINESS', createdById: 'test' } });
    const otherSample = await prisma.organization.create({ data: { slug: `other-sample-${RUN}`, name: 'Other sample', kind: 'GOVERNMENT_AGENCY', createdById: S.SAMPLE_ACTOR, isSample: true } });
    const removed = await S.removeShowcase(prisma);
    expect(removed).toMatchObject({ organizations: 12, users: 16, ideas: 8 });
    expect(await prisma.organization.count({ where: S.sampleOrgWhere })).toBe(0);
    expect(await prisma.user.count({ where: S.sampleUserWhere })).toBe(0);
    expect(await prisma.idea.count({ where: { contactEmail: { endsWith: `@${S.SAMPLE_EMAIL_DOMAIN}` } } })).toBe(0);
    expect(await prisma.organization.findUnique({ where: { id: real.id } })).not.toBeNull();
    expect(await prisma.organization.findUnique({ where: { id: otherSample.id } })).not.toBeNull();
    await prisma.organization.deleteMany({ where: { id: { in: [real.id, otherSample.id] } } });
  }, 120_000);
});
