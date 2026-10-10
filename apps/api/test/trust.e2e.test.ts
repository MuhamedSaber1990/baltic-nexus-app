import { readFileSync } from 'node:fs';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';
import { latestPerSource, resolveFacts, resolveFinancials, scoreOrganization, tierFor, type FactRow, type FinancialRow } from '../src/trust/scoring.js';
import { jarStatus, parseRegistry } from '../src/trust/sources/registry.js';
import { parseRekvizitaiCompany, parseRekvizitaiFinances, parseRekvizitaiSearch, robotsAllows } from '../src/trust/sources/rekvizitai.js';
import { parseEuros } from '../src/trust/sources/types.js';

const fx = (p: string) => readFileSync(new URL(`./fixtures/${p}`, import.meta.url), 'utf8');
const NOW = new Date('2026-10-10T12:00:00Z');
const at = (iso: string) => new Date(iso);
const fact = (field: string, value: string, source: FactRow['source'], observedAt = '2026-01-01'): FactRow => ({ field, value, source, sourceUrl: null, observedAt: at(observedAt) });
const year = (y: number, revenueEur: number | null, profitEur: number | null = null, employees: number | null = null, source: FinancialRow['source'] = 'REKVIZITAI', observedAt = '2026-01-01'): FinancialRow =>
  ({ year: y, revenueEur, profitEur, employees, source, sourceUrl: null, observedAt: at(observedAt) });
const points = (a: ReturnType<typeof scoreOrganization>, key: string) => a.breakdown.find((b) => b.key === key)!.points;

describe('Fact resolution', () => {
  it('takes the most recently observed value per field across sources', () => {
    const r = resolveFacts([
      fact('legalName', 'OLD UAB', 'REGISTRY', '2026-01-01'), fact('legalName', 'NEW UAB', 'ORG', '2026-03-01'), fact('legalName', 'MIDDLE UAB', 'REKVIZITAI', '2026-02-01'),
      fact('vatCode', 'LT1', 'ADMIN', '2026-05-01'), fact('vatCode', 'LT0', 'REGISTRY', '2026-04-01'),
    ]);
    expect(r.legalName).toMatchObject({ value: 'NEW UAB', source: 'ORG' });
    expect(r.vatCode).toMatchObject({ value: 'LT1', source: 'ADMIN' });
    const f = resolveFinancials([year(2024, 100, null, null, 'ORG', '2026-01-01'), year(2024, 120, null, null, 'REKVIZITAI', '2026-02-01'), year(2023, 90)]);
    expect(f.map((x) => [x.year, x.revenueEur])).toEqual([[2023, 90], [2024, 120]]);
    expect(latestPerSource([fact('flags', 'tax_debt', 'ADMIN', '2026-01-01'), fact('flags', '', 'ADMIN', '2026-02-01'), fact('flags', 'liquidation', 'REGISTRY')], 'flags').map((x) => x.value).sort()).toEqual(['', 'liquidation']);
  });
});

describe('Trust score', () => {
  const full = (): FactRow[] => [fact('status', 'ACTIVE', 'REGISTRY'), fact('flags', '', 'REGISTRY'), fact('foundedAt', '2010-01-01', 'REGISTRY'), fact('employees', '60', 'REKVIZITAI')];
  const fin = [year(2024, 1_000_000, 50_000), year(2025, 1_300_000, 80_000)];

  it('gives every rule its full points, explained, for a strong company', () => {
    const a = scoreOrganization({ facts: full(), financials: fin, verifiedAt: NOW, verifiedBy: 'admin:x', now: NOW });
    expect(a.breakdown.map((b) => [b.key, b.points, b.max])).toEqual([
      ['registered', 20, 20], ['age', 15, 15], ['revenueHistory', 15, 15], ['growth', 15, 15], ['profitable', 10, 10], ['employees', 10, 10], ['verified', 10, 10], ['noFlags', 5, 5],
    ]);
    expect(a.score).toBe(100);
    expect(a.tier).toBe('DIAMOND');
    expect(a.breakdown.find((b) => b.key === 'registered')!.source).toBe('REGISTRY');
    expect(a.breakdown.every((b) => b.reason.length > 0)).toBe(true);
  });

  it('applies each rule as published', () => {
    const base = { verifiedAt: null, verifiedBy: null, now: NOW };
    // Registered: only registry or Rekvizitai can say the company is active.
    expect(points(scoreOrganization({ ...base, facts: [fact('status', 'ACTIVE', 'ORG')], financials: [] }), 'registered')).toBe(0);
    expect(points(scoreOrganization({ ...base, facts: [fact('status', 'BANKRUPT', 'REGISTRY')], financials: [] }), 'registered')).toBe(0);
    // Age: 0 under a year, 15 at ten years, linear between.
    const age = (d: string) => points(scoreOrganization({ ...base, facts: [fact('foundedAt', d, 'REGISTRY')], financials: [] }), 'age');
    expect(age('2026-01-01')).toBe(0);
    expect(age('2016-10-01')).toBe(15);
    expect(age('2021-04-10')).toBe(8); // 5.5 years: 15 * 4.5 / 9 = 7.5
    // Revenue history needs two years; growth: 20% = 15, flat = 7, decline = 0.
    const g = (r0: number, r1: number) => points(scoreOrganization({ ...base, facts: [], financials: [year(2024, r0), year(2025, r1)] }), 'growth');
    expect(points(scoreOrganization({ ...base, facts: [], financials: [year(2025, 100)] }), 'revenueHistory')).toBe(0);
    expect(points(scoreOrganization({ ...base, facts: [], financials: [year(2024, 100), year(2025, 100)] }), 'revenueHistory')).toBe(15);
    expect([g(100, 120), g(100, 100), g(100, 110), g(100, 80)]).toEqual([15, 7, 11, 0]);
    // Profitable last year.
    expect(points(scoreOrganization({ ...base, facts: [], financials: [year(2024, 1, 10), year(2025, 1, -5)] }), 'profitable')).toBe(0);
    // Employees scaled to 50.
    expect(points(scoreOrganization({ ...base, facts: [fact('employees', '25', 'REGISTRY')], financials: [] }), 'employees')).toBe(5);
    // Negative flags from any source remove the 5 points.
    expect(points(scoreOrganization({ ...base, facts: [...full(), fact('flags', 'tax_debt', 'ADMIN')], financials: [] }), 'noFlags')).toBe(0);
    expect(points(scoreOrganization({ ...base, facts: full(), financials: [] }), 'noFlags')).toBe(5);
    // Tiers.
    expect([tierFor(95), tierFor(90), tierFor(75), tierFor(60), tierFor(45), tierFor(39)]).toEqual(['DIAMOND', 'DIAMOND', 'GOLD', 'SILVER', 'BRONZE', 'UNRATED']);
  });
});

describe('Source parsers', () => {
  it('parses Registry Centre (JAR) responses, including bankrupt and deregistered companies', () => {
    const o = parseRegistry(JSON.parse(fx('registry/123033512-select.json')), '123033512');
    const f = Object.fromEntries(o.facts.map((x) => [x.field, x.value]));
    expect(f).toMatchObject({ companyCode: '123033512', legalName: 'MAXIMA LT, UAB', foundedAt: '1995-03-17', legalForm: 'Uždaroji akcinė bendrovė', status: 'ACTIVE', flags: '' });
    expect(o.sourceUrl).toContain('get.data.gov.lt');
    const raw = parseRegistry(JSON.parse(fx('registry/123033512.json')), '123033512');
    expect(raw.facts.find((x) => x.field === 'status')?.value).toBe('ACTIVE');
    const b = Object.fromEntries(parseRegistry(JSON.parse(fx('registry/110306950-bankrupt-select.json')), '110306950').facts.map((x) => [x.field, x.value]));
    expect(b).toMatchObject({ status: 'BANKRUPT', flags: 'bankruptcy' });
    const d = Object.fromEntries(parseRegistry(JSON.parse(fx('registry/110000291-deregistered-select.json')), '110000291').facts.map((x) => [x.field, x.value]));
    expect(d.status).toBe('DEREGISTERED');
    expect(jarStatus(7, 'Under liquidation', false)).toEqual({ status: 'LIQUIDATION', flags: ['liquidation'] });
    expect(() => parseRegistry({ _data: [] }, '1')).toThrow(/no legal entity/);
  });

  it('parses Rekvizitai search, company and revenue history pages, and honours robots.txt', () => {
    expect(parseRekvizitaiSearch(fx('rekvizitai/search.html'))).toBe('https://rekvizitai.vz.lt/imone/maxima_lt_uab/');
    const o = parseRekvizitaiCompany(fx('rekvizitai/maxima_lt_uab.html'), 'https://rekvizitai.vz.lt/imone/maxima_lt_uab/');
    const f = Object.fromEntries(o.facts.map((x) => [x.field, x.value]));
    expect(f).toMatchObject({ companyCode: '123033512', vatCode: 'LT230335113', foundedAt: '1995-03-17', employees: '10912', address: 'Naugarduko g. 84, LT-03160 Vilnius', status: 'ACTIVE', flags: '' });
    expect(o.financials).toEqual([{ year: 2025, revenueEur: 2_328_765_000, profitEur: 152_707_000, employees: null }]);
    const gone = Object.fromEntries(parseRekvizitaiCompany(fx('rekvizitai/mb_projektai.html'), 'x').facts.map((x) => [x.field, x.value]));
    expect(gone.status).toBe('DEREGISTERED');
    expect(gone.flags).toContain('bankruptcy');
    const hist = parseRekvizitaiFinances(fx('rekvizitai/maxima_lt_uab-apyvarta.html'));
    expect(hist.length).toBeGreaterThanOrEqual(10);
    expect(hist.at(-1)).toEqual({ year: 2025, revenueEur: 2_328_765_000, profitEur: 152_707_000, employees: null });
    expect(hist.find((h) => h.year === 2024)).toMatchObject({ revenueEur: 2_208_938_000, profitEur: 123_930_000 });
    const robots = fx('rekvizitai/robots.txt');
    expect(robotsAllows(robots, '/imone/maxima_lt_uab/')).toBe(true);
    expect(robotsAllows(robots, '/imones/1/?company_code=1')).toBe(true);
    expect(robotsAllows(robots, '/api/x')).toBe(false);
    expect([parseEuros('2 328 765 000 €'), parseEuros('-12 345,67 €'), parseEuros('1,2 mln. €')]).toEqual([2_328_765_000, -12_346, 1_200_000]);
  });
});

let app: INestApplication;
let prisma: any;
beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

/** A company code unique to this run, so repeated runs never collide on the unique code. */
const CODE = String(300_000_000 + (parseInt(RUN, 36) % 99_999_999));

describe('Organizations and trust (API)', () => {
  it('only lets platform admins create government agencies and startup hubs', async () => {
    const { agent: business } = await persona(app, prisma, 'tr-business', { accountType: 'BUSINESS' });
    const { agent: admin } = await persona(app, prisma, 'tr-admin', { platformRole: 'ADMIN' });
    expect((await business.post('/api/organizations').send({ kind: 'STARTUP_HUB', name: `Hub ${RUN}` })).status).toBe(403);
    expect((await business.post('/api/organizations').send({ kind: 'GOVERNMENT_AGENCY', name: `Agency ${RUN}` })).status).toBe(403);
    await admin.post('/api/organizations').send({ kind: 'GOVERNMENT_AGENCY', name: `Agency ${RUN}` }).expect(201);
    const own = (await business.post('/api/organizations').send({ kind: 'BUSINESS', name: `Plain ${RUN}` }).expect(201)).body;
    expect((await business.patch(`/api/organizations/${own.id}`).send({ kind: 'STARTUP_HUB' })).status).toBe(403);
  });

  it('refreshes from the registry and Rekvizitai, resolves facts and scores', async () => {
    const { RegistrySource } = await import('../dist/trust/sources/registry.js');
    const { RekvizitaiSource } = await import('../dist/trust/sources/rekvizitai.js');
    const { TrustService } = await import('../dist/trust/trust.service.js');
    const swap = (s: string) => s.replaceAll('123033512', CODE);
    const respond = (body: string, status = 200) => Promise.resolve(new Response(body, { status }));
    const seen: string[] = [];
    const fake = ((url: string) => {
      seen.push(url);
      if (url.includes('get.data.gov.lt')) return respond(swap(fx('registry/123033512-select.json')));
      if (url.endsWith('/robots.txt')) return respond(fx('rekvizitai/robots.txt'));
      if (url.includes('/imones/1/')) return respond(fx('rekvizitai/search.html'));
      if (url.endsWith('/apyvarta/')) return respond(fx('rekvizitai/maxima_lt_uab-apyvarta.html'));
      if (url.includes('/imone/maxima_lt_uab/')) return respond(swap(fx('rekvizitai/maxima_lt_uab.html')));
      return respond('', 404);
    }) as unknown as typeof fetch;
    const trust = app.get(TrustService);
    trust.sources.set('registry', new RegistrySource(fake));
    trust.sources.set('rekvizitai', new RekvizitaiSource(fake, 0));

    const { agent: owner } = await persona(app, prisma, 'tr-owner', { accountType: 'BUSINESS' });
    const { agent: admin } = await persona(app, prisma, 'tr-admin2', { platformRole: 'ADMIN' });
    const org = (await owner.post('/api/organizations').send({ kind: 'BUSINESS', name: `Market ${RUN}`, facts: { companyCode: CODE, legalName: 'Typed By Owner' } }).expect(201)).body;
    expect(org.companyCode).toBe(CODE);
    expect((await owner.post(`/api/admin/organizations/${org.id}/refresh`)).status).toBe(403);

    const r = (await admin.post(`/api/admin/organizations/${org.id}/refresh?source=all`).expect(201)).body;
    expect(r.results.map((x: any) => [x.source, x.ok, x.error])).toEqual([['registry', true, undefined], ['rekvizitai', true, undefined]]);
    expect(seen.some((u) => u.includes(`company_code=${CODE}`))).toBe(true);

    const view = (await owner.get(`/api/organizations/${org.slug}`).expect(200)).body;
    // Rekvizitai was observed last, so its values win; the registry's legal form stays.
    expect(view.legalName).toBe('MAXIMA LT, UAB');
    expect(view.facts.legalName.source).toBe('REKVIZITAI');
    expect(view.facts.legalForm).toMatchObject({ value: 'Uždaroji akcinė bendrovė', source: 'REGISTRY' });
    expect(view.vatCode).toBe('LT230335113');
    expect(view.employees).toBe(10912);
    // Amounts are capped at the 32-bit column limit (Maxima's €2.3 billion does not fit).
    expect(view.financials.at(-1)).toMatchObject({ year: 2025, revenueEur: 2_147_483_647, profitEur: 152_707_000, source: 'REKVIZITAI' });

    const t = (await owner.get(`/api/organizations/${org.slug}/trust`).expect(200)).body;
    const by = Object.fromEntries(t.breakdown.map((b: any) => [b.key, b.points]));
    expect(by).toMatchObject({ registered: 20, age: 15, revenueHistory: 15, profitable: 10, employees: 10, verified: 0, noFlags: 5 });
    expect(by.growth).toBe(7); // both capped years look flat
    expect(t.score).toBe(82);
    expect(t.tier).toBe('GOLD');
    expect(t.sources.map((s: any) => s.source).sort()).toEqual(['ORG', 'REGISTRY', 'REKVIZITAI']);
    expect(t.history.length).toBeGreaterThanOrEqual(2);

    // A tax debt flag entered by an admin removes the clean-record points; admin verification adds 10.
    await admin.post(`/api/admin/organizations/${org.id}/facts`).send({ flags: ['tax_debt'] }).expect(201);
    expect((await admin.post(`/api/admin/organizations/${org.id}/verify`).expect(201)).body.score).toBe(87);
    const list = (await admin.get(`/api/admin/organizations?q=${CODE}`).expect(200)).body;
    expect(list[0]).toMatchObject({ id: org.id, trustScore: 87, trustTier: 'GOLD' });
    expect(list[0].lastRefreshAt).toBeTruthy();
  });

  it('shows the events list only to the roles the organization allows', async () => {
    const { agent: owner, user: ownerUser } = await persona(app, prisma, 'tr-evowner', { accountType: 'BUSINESS' });
    const { agent: general } = await persona(app, prisma, 'tr-evgeneral');
    const { agent: investor } = await persona(app, prisma, 'tr-evinvestor', { accountType: 'INVESTOR' });
    const org = (await owner.post('/api/organizations').send({ kind: 'BUSINESS', name: `Eventful ${RUN}` }).expect(201)).body;
    await owner.patch(`/api/organizations/${org.id}`).send({ eventsVisibleTo: ['INVESTOR'], marketResearch: 'Baltic retail', traction: '10 shops' }).expect(200);
    const ev = await prisma.event.create({ data: { title: `Founders night ${RUN}`, startsAt: new Date(Date.now() + 7 * 864e5), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED', publishedAt: new Date() } });
    await prisma.eventAttendance.create({ data: { eventId: ev.id, userId: ownerUser.id, status: 'GOING', source: 'SELF_DECLARED' } });

    const hidden = (await general.get(`/api/organizations/${org.slug}`).expect(200)).body;
    expect(hidden.events).toEqual({ visible: false, items: [] });
    expect(hidden.traction).toBe('10 shops');
    const shown = (await investor.get(`/api/organizations/${org.slug}`).expect(200)).body;
    expect(shown.events.visible).toBe(true);
    expect(shown.events.items).toEqual([expect.objectContaining({ id: ev.id, people: [expect.objectContaining({ id: ownerUser.id })] })]);
    expect((await owner.get(`/api/organizations/${org.slug}`)).body.events.items.length).toBe(1);
  });

  it('lets a startup hub confirm a startup, which verifies it and adds 10 points', async () => {
    const { agent: admin } = await persona(app, prisma, 'tr-hubadmin', { platformRole: 'ADMIN' });
    const { agent: founder } = await persona(app, prisma, 'tr-founder', { accountType: 'STARTUP' });
    const hub = (await admin.post('/api/organizations').send({ kind: 'STARTUP_HUB', name: `Hub Space ${RUN}` }).expect(201)).body;
    const startup = (await founder.post('/api/organizations').send({ kind: 'STARTUP', name: `Rocket ${RUN}` }).expect(201)).body;
    const before = (await founder.get(`/api/organizations/${startup.slug}/trust`)).body;
    await founder.post(`/api/organizations/${startup.id}/hubs`).send({ hubId: hub.id }).expect(201);
    expect((await founder.post(`/api/organizations/${hub.id}/hub-startups/${startup.id}/confirm`)).status).toBe(403);
    await admin.post(`/api/organizations/${hub.id}/hub-startups/${startup.id}/confirm`).expect(201);
    const after = (await founder.get(`/api/organizations/${startup.slug}/trust`)).body;
    expect(after.score - (before.score ?? 0)).toBe(10);
    expect(after.verifiedByHub).toBe(true);
    const view = (await founder.get(`/api/organizations/${startup.slug}`)).body;
    expect(view.verifiedAt).toBeTruthy();
    expect(view.hubs).toEqual([expect.objectContaining({ id: hub.id })]);
    // Leaving the hub removes the hub's verification.
    await founder.delete(`/api/organizations/${startup.id}/hubs/${hub.id}`).expect(200);
    expect((await founder.get(`/api/organizations/${startup.slug}`)).body.verifiedAt).toBeNull();
  });

  it('keeps private documents to members and gives two-minute links', async () => {
    const { agent: owner } = await persona(app, prisma, 'tr-docowner', { accountType: 'BUSINESS' });
    const { agent: other } = await persona(app, prisma, 'tr-docother', { accountType: 'INVESTOR' });
    const org = (await owner.post('/api/organizations').send({ kind: 'BUSINESS', name: `Papers ${RUN}` }).expect(201)).body;
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
    expect((await owner.post(`/api/organizations/${org.id}/documents`).field('title', 'Fake').attach('file', Buffer.from('MZ not a pdf'), 'x.pdf')).status).toBe(400);
    const priv = (await owner.post(`/api/organizations/${org.id}/documents`).field('title', 'Balance sheet').attach('file', pdf, 'balance.pdf').expect(201)).body;
    const pub = (await owner.post(`/api/organizations/${org.id}/documents`).field('title', 'Deck').field('isPublic', 'true').attach('file', pdf, 'deck.pdf').expect(201)).body;
    expect((await other.get(`/api/organizations/${org.slug}`)).body.documents.map((d: any) => d.id)).toEqual([pub.id]);
    expect((await other.get(`/api/organizations/${org.id}/documents/${priv.id}/download`)).status).toBe(403);
    expect((await other.get(`/api/organizations/${org.id}/documents/${pub.id}/download`).expect(200)).body.url).toContain('/api/files/');
    await owner.post(`/api/organizations/${org.id}/financials`).send({ year: 2025, revenueEur: 500000, profitEur: 1000, proofDocumentId: priv.id }).expect(201);
    expect((await owner.get(`/api/organizations/${org.slug}`)).body.financials[0]).toMatchObject({ source: 'ORG', proofDocumentId: priv.id });
  });

  it('lets only platform admins grant the verified-investor badge, which shows on the person', async () => {
    const { agent: admin } = await persona(app, prisma, 'tr-vi-admin', { platformRole: 'ADMIN' });
    const { agent: someone } = await persona(app, prisma, 'tr-vi-someone', { accountType: 'BUSINESS' });
    const { user: investor } = await persona(app, prisma, 'tr-vi-investor', { accountType: 'INVESTOR' });
    await prisma.profile.create({ data: { userId: investor.id, headline: 'Angel investor' } });
    expect((await someone.post(`/api/admin/users/${investor.id}/verified-investor`).send({ grant: true })).status).toBe(403);
    await admin.post('/api/admin/verified-investors').send({ email: investor.email, grant: true }).expect(201);
    expect((await admin.get(`/api/people/${investor.id}`).expect(200)).body.verifiedInvestor).toBe(true);
    expect((await admin.get('/api/admin/verified-investors')).body.map((u: any) => u.id)).toContain(investor.id);
    await admin.post(`/api/admin/users/${investor.id}/verified-investor`).send({ grant: false }).expect(201);
    expect((await admin.get(`/api/people/${investor.id}`)).body.verifiedInvestor).toBe(false);
  });
});
