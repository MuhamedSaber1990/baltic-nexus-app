import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { FACT_FIELDS, resolveFacts, scoreOrganization, type FactRow, type FinancialRow, type SourceName } from './scoring.js';
import { PlaceholderSource, SourceError, type CompanySource, type Observation } from './sources/types.js';
import { RegistrySource } from './sources/registry.js';
import { RekvizitaiSource } from './sources/rekvizitai.js';

/** OrgFinancial amounts are 32-bit integers in the schema; larger values are capped (and logged) until the column is widened. */
export const MAX_EUR = 2_147_483_647;
const cap = (n: number | null) => (n == null ? null : Math.max(-MAX_EUR, Math.min(MAX_EUR, n)));

export interface FactEntry { field: string; value: string }
export interface FinancialEntry { year: number; revenueEur: number | null; profitEur: number | null; employees: number | null }

/**
 * Stores observations from every source, resolves the current value per field, and keeps the trust score current.
 * Every change to facts, financials or verification goes through here so the score never goes stale.
 */
@Injectable()
export class TrustService implements OnModuleInit {
  private readonly log = new Logger('Trust');
  /** External sources by key. Tests and future sources can add to or replace entries. */
  readonly sources = new Map<string, CompanySource>();

  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService) {
    for (const s of [new RegistrySource(), new RekvizitaiSource(), new PlaceholderSource('vmi', 'ADMIN', 'State Tax Inspectorate (VMI)')]) this.sources.set(s.key, s);
  }

  onModuleInit() { this.queue.register('trust.daily', () => this.recomputeAll()); }

  /** Writes what a source (or a person) observed, then rescores. */
  async record(orgId: string, obs: { source: SourceName; sourceUrl: string | null; facts: FactEntry[]; financials: FinancialEntry[] }, observedAt = new Date()) {
    const facts = obs.facts.filter((f) => f.value.trim() !== '' || f.field === 'flags');
    if (obs.financials.some((r) => r.revenueEur !== cap(r.revenueEur) || r.profitEur !== cap(r.profitEur))) this.log.warn(`Amounts over €${MAX_EUR} capped for ${orgId}.`);
    await this.prisma.$transaction([
      this.prisma.orgFact.createMany({ data: facts.map((f) => ({ orgId, field: f.field, value: f.value.trim().slice(0, 1000), source: obs.source, sourceUrl: obs.sourceUrl, observedAt })) }),
      this.prisma.orgFinancial.createMany({ data: obs.financials.map((r) => ({ orgId, ...r, revenueEur: cap(r.revenueEur), profitEur: cap(r.profitEur), source: obs.source, sourceUrl: obs.sourceUrl, observedAt })) }),
    ]);
    return this.recompute(orgId);
  }

  /** Fetches from one or all external sources. Each source succeeds or fails on its own. */
  async refresh(orgId: string, which: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, select: { companyCode: true } });
    if (!org) throw new NotFoundException();
    const code = org.companyCode ?? (await this.prisma.orgFact.findFirst({ where: { orgId, field: 'companyCode' }, orderBy: { observedAt: 'desc' } }))?.value;
    const keys = which === 'all' ? ['registry', 'rekvizitai'] : [which];
    const results: { source: string; ok: boolean; facts?: number; financials?: number; error?: string }[] = [];
    for (const key of keys) {
      const src = this.sources.get(key);
      if (!src) { results.push({ source: key, ok: false, error: 'Unknown source.' }); continue; }
      if (!code) { results.push({ source: key, ok: false, error: 'Enter the company code first.' }); continue; }
      try {
        const obs: Observation = await src.lookup(code);
        await this.record(orgId, obs);
        results.push({ source: key, ok: true, facts: obs.facts.length, financials: obs.financials.length });
      } catch (e) {
        const msg = e instanceof SourceError ? e.message : `${src.label} could not be reached: ${(e as Error).message}`;
        this.log.warn(`Refresh ${key} for ${orgId}: ${msg}`);
        results.push({ source: key, ok: false, error: msg });
      }
    }
    const org2 = await this.prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { trustScore: true, trustTier: true } });
    return { results, score: org2.trustScore, tier: org2.trustTier };
  }

  /** Resolves the current facts onto the organization and stores a new assessment. */
  async recompute(orgId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: orgId }, include: { facts: true, financials: true } });
    if (!org) throw new NotFoundException();
    const facts: FactRow[] = org.facts;
    const financials: FinancialRow[] = org.financials;
    const current = resolveFacts(facts);
    const data: Prisma.OrganizationUpdateInput = {};
    for (const field of FACT_FIELDS) {
      const r = current[field];
      if (!r) continue;
      if (field === 'foundedAt') { const d = new Date(r.value); if (!Number.isNaN(d.getTime())) data.foundedAt = d; }
      else if (field === 'employees') { const n = Number.parseInt(r.value, 10); if (Number.isFinite(n)) data.employees = n; }
      else data[field] = r.value;
    }
    if (data.companyCode && data.companyCode !== org.companyCode) {
      const taken = await this.prisma.organization.findFirst({ where: { companyCode: data.companyCode as string, id: { not: orgId } }, select: { id: true } });
      if (taken) { this.log.warn(`Company code ${String(data.companyCode)} already belongs to another organization; not copied to ${orgId}.`); delete data.companyCode; }
    }
    const a = scoreOrganization({ facts, financials, verifiedAt: org.verifiedAt, verifiedBy: org.verifiedBy });
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.organization.update({ where: { id: orgId }, data: { ...data, trustScore: a.score, trustTier: a.tier, trustComputedAt: now } }),
      this.prisma.trustAssessment.create({ data: { orgId, score: a.score, tier: a.tier, breakdown: a.breakdown as unknown as Prisma.InputJsonValue, computedAt: now } }),
    ]);
    return a;
  }

  /** Daily: rescore every active organization (company age moves on even when nothing else changes). */
  async recomputeAll() {
    const orgs = await this.prisma.organization.findMany({ where: { status: 'ACTIVE' }, select: { id: true } });
    for (const o of orgs) await this.recompute(o.id);
    this.log.log(`Trust: rescored ${orgs.length} organizations`);
    return { rescored: orgs.length };
  }

  /** Marks an organization verified (by an admin, or by a hub as `hub:<orgId>`), or removes it. */
  async setVerified(orgId: string, by: string | null) {
    await this.prisma.organization.update({ where: { id: orgId }, data: by ? { verifiedAt: new Date(), verifiedBy: by } : { verifiedAt: null, verifiedBy: null } });
    return this.recompute(orgId);
  }

  /** Score, tier, the latest breakdown, the sources behind the facts and the score history. */
  async summary(orgId: string) {
    const [org, history, facts, financials] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { trustScore: true, trustTier: true, trustComputedAt: true, verifiedAt: true, verifiedBy: true } }),
      this.prisma.trustAssessment.findMany({ where: { orgId }, orderBy: { computedAt: 'desc' }, take: 30 }),
      this.prisma.orgFact.groupBy({ by: ['source'], where: { orgId }, _max: { observedAt: true }, _count: { _all: true } }),
      this.prisma.orgFinancial.groupBy({ by: ['source'], where: { orgId }, _max: { observedAt: true }, _count: { _all: true } }),
    ]);
    const sources = new Map<string, { source: string; lastObservedAt: Date | null; facts: number; financials: number; url: string | null }>();
    for (const f of facts) sources.set(f.source, { source: f.source, lastObservedAt: f._max.observedAt, facts: f._count._all, financials: 0, url: null });
    for (const f of financials) {
      const cur = sources.get(f.source) ?? { source: f.source, lastObservedAt: null, facts: 0, financials: 0, url: null };
      cur.financials = f._count._all;
      if (!cur.lastObservedAt || (f._max.observedAt && f._max.observedAt > cur.lastObservedAt)) cur.lastObservedAt = f._max.observedAt;
      sources.set(f.source, cur);
    }
    for (const s of sources.values()) {
      s.url = (await this.prisma.orgFact.findFirst({ where: { orgId, source: s.source as SourceName, sourceUrl: { startsWith: 'http' } }, orderBy: { observedAt: 'desc' }, select: { sourceUrl: true } }))?.sourceUrl ?? null;
    }
    return {
      score: org.trustScore, tier: org.trustTier, computedAt: org.trustComputedAt, verifiedAt: org.verifiedAt, verifiedByHub: org.verifiedBy?.startsWith('hub:') ?? false,
      breakdown: history[0]?.breakdown ?? [], sources: [...sources.values()],
      history: history.map((h) => ({ score: h.score, tier: h.tier, computedAt: h.computedAt })),
    };
  }
}
