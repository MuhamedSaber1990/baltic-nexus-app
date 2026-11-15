import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bootApp, persona, RUN } from './helpers.js';
import { crawlSite, type CrawlDeps } from '../dist/events/adapters/crawl.js';

let app: INestApplication;
let prisma: any;
beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

const dir = new URL('./fixtures/crawl/', import.meta.url);
const pages = JSON.parse(readFileSync(new URL('pages.json', dir), 'utf8')) as Record<string, string>;
const LT_MONTHS = ['sausio', 'vasario', 'kovo', 'balandžio', 'gegužės', 'birželio', 'liepos', 'rugpjūčio', 'rugsėjo', 'spalio', 'lapkričio', 'gruodžio'];
/** Fixture pages with dates 40 days ahead, so the crawl is "upcoming" whenever the test runs. */
function fixtures() {
  // A different day per run (one of 300), so titles from earlier runs rarely fall on the same date.
  const d1 = new Date(); d1.setUTCDate(d1.getUTCDate() + 40 + (parseInt(RUN.slice(-3), 36) % 300)); d1.setUTCHours(16, 0, 0, 0);
  const d1e = new Date(d1.getTime() + 2 * 3600_000);
  const past = new Date(Date.now() - 10 * 86_400_000);
  const lt = `${d1.getUTCFullYear()} m. ${LT_MONTHS[d1.getUTCMonth()]} ${d1.getUTCDate()} d.`;
  const fill = (s: string) => s.replace(/{{RUN}}/g, RUN).replace(/{{D1}}/g, d1.toISOString()).replace(/{{D1E}}/g, d1e.toISOString()).replace(/{{PAST}}/g, past.toISOString()).replace(/{{LT}}/g, lt);
  return { d1, get: (url: string) => { const f = pages[url]; if (!f) throw new Error(`No fixture for ${url}`); return fill(readFileSync(new URL(f, dir), 'utf8')); } };
}

/** A fake web: records every request and every pause, and runs on its own clock. */
function fakeWeb() {
  const fx = fixtures();
  const requested: string[] = [];
  const waits: number[] = [];
  let clock = Date.now();
  const deps: CrawlDeps = {
    now: () => clock,
    sleep: async (ms) => { waits.push(ms); clock += ms; },
    fetch: async (url) => {
      requested.push(url);
      clock += 100;
      // www. and the real site are the same place; robots on the second site does not exist.
      const key = url.replace('https://www.', 'https://');
      if (!pages[key]) throw new Error(`404 ${url}`);
      return { url: key, html: fx.get(key) };
    },
  };
  return { deps, requested, waits, d1: fx.d1 };
}

describe('Crawl adapter', () => {
  it('reads a listing, follows event links, honours robots.txt and reports what it did', async () => {
    const web = fakeWeb();
    const src = { id: 's', adapter: 'crawl', url: 'https://example-events.lt/events/', crawlConfig: { delayMs: 500 } };
    const { items, stats } = await crawlSite(src, web.deps);

    const byTitle = (part: string) => items.find((i) => i.title.includes(part))!;
    expect(items.map((i) => i.title.split(' ')[0]).sort()).toEqual(['JSON-LD', 'Meta', 'Prose']);
    expect(byTitle('JSON-LD')).toMatchObject({ city: 'Kaunas', venueName: 'Kaunas Science Park', organizerName: 'Kaunas Hub', isOnline: false,
      externalId: 'https://example-events.lt/events/jsonld-night/' });
    expect(byTitle('JSON-LD').startsAt!.toISOString()).toBe(web.d1.toISOString());
    expect(byTitle('Meta')).toMatchObject({ title: `Meta breakfast ${RUN}`, city: 'Vilnius', venueName: 'Tech Zity, Vilnius', url: 'https://example-events.lt/events/meta-breakfast/' });
    expect(byTitle('Prose')).toMatchObject({ city: 'Klaipėda', organizerName: 'Klaipėda ID' });
    // The prose date says 10:00 local time on the same day, whatever the season's offset.
    const local = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius', dateStyle: 'short', timeStyle: 'short' });
    expect(local.format(byTitle('Prose').startsAt!)).toBe(`${local.format(web.d1).slice(0, 10)} 10:00`);

    // The second listing page was followed; the private page was never requested; tracking parameters were dropped.
    expect(web.requested).toContain('https://example-events.lt/events/page/2/');
    expect(web.requested.some((u) => u.includes('private'))).toBe(false);
    expect(web.requested.some((u) => u.includes('utm_'))).toBe(false);
    expect(web.requested.filter((u) => u.endsWith('prose-hackathon/'))).toHaveLength(1);
    // The old page names "gegužės 9 d." without a year; published in 2025, that is May 2025, so it is past.
    expect(stats).toMatchObject({ listings: 2, skippedRobots: 1, past: 2, noDate: 1, parseFailures: 0, fetchErrors: 0, excluded: 0, budgetHit: false });
    expect(stats.pagesFetched).toBe(web.requested.length - 1); // robots.txt is not a page
    // robots.txt asks for 2 s between requests, which beats the source's 500 ms.
    expect(web.waits.length).toBeGreaterThan(3);
    for (const w of web.waits) expect(w).toBeGreaterThanOrEqual(1900);
  });

  it('takes events embedded in the listing without following links, and caps pages and time', async () => {
    const web = fakeWeb();
    const embedded = await crawlSite({ id: 's', adapter: 'crawl', url: 'https://calendar.example.lt/renginiai/', crawlConfig: {} }, web.deps);
    expect(embedded.items.map((i) => i.title.split(' ')[0]).sort()).toEqual(['Dirbtuvės', 'Forumas', 'Seminaras']);
    // The listing gave no place for the workshop, so its page was read: the venue block, not the sidebar.
    expect(embedded.items.find((i) => i.title.startsWith('Dirbtuvės'))).toMatchObject({ city: 'Šiauliai', venueName: 'Šiaulių valstybinė kolegija', isOnline: false });
    expect(embedded.items.find((i) => i.title.startsWith('Seminaras'))).toMatchObject({ isOnline: true, city: 'Online' });
    expect(embedded.items.find((i) => i.title.startsWith('Forumas'))).toMatchObject({ city: 'Vilnius', venueName: 'Litexpo', organizerName: 'Calendar LT' });
    expect(web.requested.filter((u) => !u.endsWith('robots.txt'))).toEqual(['https://calendar.example.lt/renginiai/', 'https://calendar.example.lt/renginys/be-vietos/']);

    const skip = fakeWeb();
    const ex = await crawlSite({ id: 's', adapter: 'crawl', url: 'https://example-events.lt/events/', crawlConfig: { excludePattern: 'breakfast|hackathon' } }, skip.deps);
    expect(ex.items.map((i) => i.title.split(' ')[0])).toEqual(['JSON-LD']);
    expect(skip.requested.some((u) => /breakfast|hackathon/.test(u))).toBe(false);

    const capped = fakeWeb();
    const r = await crawlSite({ id: 's', adapter: 'crawl', url: 'https://example-events.lt/events/', crawlConfig: { maxPages: 2, respectRobots: false } }, capped.deps);
    expect(capped.requested.some((u) => u.endsWith('robots.txt'))).toBe(false);
    expect(r.stats.pagesFetched).toBe(2 + 2); // two listing pages, then two event pages
    expect(r.items).toHaveLength(2);

    const slow = fakeWeb();
    const b = await crawlSite({ id: 's', adapter: 'crawl', url: 'https://example-events.lt/events/', crawlConfig: {} }, { ...slow.deps, budgetMs: 2500 });
    expect(b.stats.budgetHit).toBe(true);
    expect(b.stats.pagesFetched).toBeLessThan(4);
  });

  it('runs through the ingestion pipeline and the admin endpoints', async () => {
    const { IngestionService } = await import('../dist/events/ingestion.service.js');
    const ing = app.get(IngestionService);
    const admin = await persona(app, prisma, 'crawl-admin', { platformRole: 'ADMIN' });
    const url = `https://example-events.lt/events/`;
    const created = await admin.agent.post('/api/admin/events/sources').send({ name: `Crawl ${RUN}`, type: 'CRAWL', adapter: 'crawl', url, crawlConfig: { linkPattern: 'events/' } }).expect(201);
    const id = created.body.id as string;
    await admin.agent.post('/api/admin/events/sources').send({ name: `Bad ${RUN}`, type: 'CRAWL', adapter: 'crawl', url, crawlConfig: { linkPattern: '(' } }).expect(400);
    await admin.agent.post('/api/admin/events/sources').send({ name: `No url ${RUN}`, type: 'CRAWL', adapter: 'crawl' }).expect(400);

    const patched = await admin.agent.patch(`/api/admin/events/sources/${id}/crawl`).send({ maxPages: 5 }).expect(200);
    expect(patched.body.crawlConfig).toMatchObject({ linkPattern: 'events/', maxPages: 5, respectRobots: true });

    await admin.agent.post(`/api/admin/events/sources/${id}/fetch`).expect(400); // not approved yet
    await admin.agent.post(`/api/admin/events/sources/${id}/status`).send({ status: 'APPROVED', termsChecked: true }).expect(201);

    // The test database keeps the events of earlier runs. One of them can fall on this run's date, and the same titles
    // on the same day are duplicates to the platform, so earlier runs' copies are taken out of the comparison first.
    await prisma.event.updateMany({ where: { canonicalUrl: { startsWith: 'https://example-events.lt/' }, NOT: { title: { endsWith: RUN } } }, data: { status: 'UNPUBLISHED' } });
    const web = fakeWeb();
    const r = await ing.fetchSource(id, { crawl: (s: any) => crawlSite(s, web.deps) });
    expect(r.skipped).toBe(false);
    expect(r.counts).toMatchObject({ published: 3, held: 0 });
    const s = await prisma.eventSource.findUnique({ where: { id } });
    expect(s.lastFetchStatus).toMatch(/OK 3 items: 3 published.*crawl: 2 listings, 6 pages, 1 skipped by robots/);
    const run = await prisma.auditEvent.findFirst({ where: { action: 'source.fetch', recordId: id }, orderBy: { createdAt: 'desc' } });
    expect(run.context).toMatchObject({ items: 3, crawl: { skippedRobots: 1 } });
    expect(await prisma.event.count({ where: { title: { endsWith: RUN }, city: { in: ['Kaunas', 'Vilnius', 'Klaipėda'] }, status: 'PUBLISHED' } })).toBe(3);

    // The run is readable per source and exportable for all sources; so are the duplicate decisions.
    const runs = await admin.agent.get(`/api/admin/events/sources/${id}/runs`).expect(200);
    expect(runs.body[0]).toMatchObject({ items: 3, counts: { published: 3 }, crawl: { listings: 2, skippedRobots: 1 } });
    const csv = await admin.agent.get('/api/admin/events/sources/runs.csv').expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text.split('\r\n')[0]).toContain('Run (Vilnius time),Source,Type,Reader,Items,Published');
    // Columns: items, the six outcomes, listings, pages, robots, parse, fetch, past, without date, excluded, budget. maxPages 5 stops before the dateless page.
    expect(csv.text).toContain(`Crawl ${RUN},CRAWL,crawl,3,3,0,0,0,0,0,2,6,1,0,0,1,0,0,no`);
    const dups = await admin.agent.get('/api/admin/events/duplicates/export.csv').expect(200);
    expect(dups.text.split('\r\n')[0]).toContain('Created (Vilnius time),Decision,Decided by');

    // Fetch now on a crawl source is queued (inline in tests), not awaited.
    expect((await admin.agent.post(`/api/admin/events/sources/${id}/fetch`).expect(201)).body).toEqual({ queued: true });
  });
});

describe('a date a reader could not make sense of', () => {
  it('holds that item and still finishes the run', async () => {
    const { IngestionService } = await import('../dist/events/ingestion.service.js');
    const ing = app.get(IngestionService);
    const src = await prisma.eventSource.create({ data: { name: `Bad date ${RUN}`, type: 'CRAWL', adapter: 'crawl', url: 'https://example-events.lt/bad/', status: 'APPROVED' } });
    const soon = new Date(Date.now() + 10 * 86_400_000);
    const items = [
      { externalId: `https://example-events.lt/bad/1-${RUN}`, title: `Founders breakfast ${RUN}`, url: `https://example-events.lt/bad/1-${RUN}`, startsAt: soon, city: 'Vilnius', isOnline: false, text: '' },
      { externalId: `https://example-events.lt/bad/2-${RUN}`, title: `Discussion ${RUN}`, url: `https://example-events.lt/bad/2-${RUN}`, startsAt: new Date('Invalid Date'), city: 'Vilnius', isOnline: false, text: '' },
    ];
    const r = await ing.fetchSource(src.id, { crawl: async () => items });
    expect(r.counts).toMatchObject({ published: 1, held: 1 });
    const held = await prisma.rawEventRecord.findFirst({ where: { sourceId: src.id, status: 'HELD' } });
    expect(held).toMatchObject({ startsAt: null, holdReason: 'No event date found' });
  });
});
