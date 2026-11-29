import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;

beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

describe('Events Hub ingestion', () => {
  it('skips sources that are not approved at run time, holds out-of-scope events, and merges duplicates', async () => {
    const { IngestionService } = await import('../dist/events/ingestion.service.js');
    const ing = app.get(IngestionService);
    const src = await prisma.eventSource.create({ data: { name: 'Test feed', type: 'RSS', adapter: 'test', url: 'https://feed.example', status: 'PAUSED' } });
    const when = new Date(Date.now() + (20 + (parseInt(RUN.slice(-3), 36) % 300)) * 86_400_000); when.setUTCHours(15, 0, 0, 0);
    // Titles, venues and organizers are unique per run so events from earlier runs on the same date never look like duplicates.
    const items = [
      { externalId: `a-${RUN}`, title: `Founders ${RUN}`, startsAt: when, city: 'Vilnius', venueName: `Venue ${RUN}`, organizerName: `Org ${RUN}`, isOnline: false, text: 'founders climate' },
      { externalId: `b-${RUN}`, title: `Riga Hack Day ${RUN}`, startsAt: when, city: 'Riga', isOnline: false, text: '' },
    ];
    const adapters = { test: async () => items };
    expect(await ing.fetchSource(src.id, adapters)).toEqual({ skipped: true });

    await prisma.eventSource.update({ where: { id: src.id }, data: { status: 'APPROVED' } });
    const first = await ing.fetchSource(src.id, adapters);
    expect(first.counts).toMatchObject({ published: 1, held: 1 });
    const held = await prisma.rawEventRecord.findFirst({ where: { externalId: `b-${RUN}` } });
    expect(held.holdReason).toBe('Outside Lithuania (Riga)');

    // Same items again: nothing changes.
    expect((await ing.fetchSource(src.id, adapters)).counts).toMatchObject({ unchanged: 2 });

    // A near-identical listing from a second source merges automatically and keeps both links.
    const src2 = await prisma.eventSource.create({ data: { name: 'Second feed', type: 'RSS', adapter: 'test2', url: 'https://feed2.example', status: 'APPROVED' } });
    const dup = [{ externalId: `x-${RUN}`, title: `Founders ${RUN} 2026`, startsAt: new Date(when.getTime() + 15 * 60_000), city: 'Vilnius', venueName: `Venue ${RUN}`, organizerName: `Org ${RUN}`, isOnline: false, text: '', url: 'https://feed2.example/x' }];
    expect((await ing.fetchSource(src2.id, { test2: async () => dup })).counts).toMatchObject({ merged: 1 });
    const ev = await prisma.event.findFirst({ where: { title: `Founders ${RUN}` }, include: { links: true } });
    expect(ev.links).toHaveLength(2);

    // The same title at the same time in another city is a different event.
    const kaunas = [{ ...dup[0]!, externalId: `k-${RUN}`, city: 'Kaunas', url: 'https://feed2.example/k' }];
    expect((await ing.fetchSource(src2.id, { test2: async () => kaunas })).counts).toMatchObject({ published: 1 });
    expect(await prisma.event.count({ where: { title: { startsWith: `Founders ${RUN}` }, mergedIntoId: null } })).toBe(2);
  });
});

describe('Spam trap', () => {
  it('answers a bot that fills the hidden field normally but stores nothing', async () => {
    const before = await prisma.event.count();
    const r = await request(app.getHttpServer()).post('/api/events/submissions').set('X-Forwarded-For', '203.0.113.9')
      .send({ title: `Bot ${RUN}`, organizerName: 'Bot', city: 'Vilnius', startsAt: new Date(Date.now() + 86_400_000).toISOString(), canonicalUrl: 'https://example.com/b',
        format: 'IN_PERSON', priceType: 'FREE', submitterEmail: 'bot@example.com', permissionConfirmed: true, website: 'http://spam.example' });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('PENDING_REVIEW');
    expect(await prisma.event.count()).toBe(before);
  });
});

describe('Rate limits', () => {
  it('rejects the sixth event submission from one address within an hour', async () => {
    const http = request(app.getHttpServer());
    const body = (n: number) => ({ title: `Limit test ${RUN} ${n}`, organizerName: 'Org', city: 'Vilnius', startsAt: new Date(Date.now() + 9 * 86_400_000).toISOString(),
      canonicalUrl: 'https://example.com/e', format: 'IN_PERSON', priceType: 'FREE', submitterEmail: 'org@example.com', permissionConfirmed: true });
    const codes: number[] = [];
    for (let n = 1; n <= 6; n++) codes.push((await http.post('/api/events/submissions').set('X-Forwarded-For', '198.51.100.7').send(body(n))).status);
    expect(codes.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(codes[5]).toBe(429);
  });
});

describe('Account data rights', () => {
  it('exports the user’s own data and deletes the account by anonymizing it, removing their ideas', async () => {
    const owner = await persona(app, prisma, 'gdpr-owner', { accountType: 'STARTUP' });
    const idea = await prisma.idea.create({ data: { authorUserId: owner.user.id, kind: 'PITCH', summary: 'A private summary for export testing purposes.', sector: 'FINTECH', country: 'LT',
      title: 'Erasable idea', fullDescription: 'Secret plan', companyName: 'Erasable UAB', contactEmail: 'x@erasable.example', status: 'ACTIVE' } });
    const exp = await owner.agent.get('/api/me/export').expect(200);
    expect(exp.headers['content-disposition']).toContain('attachment');
    const data = JSON.parse(exp.text);
    expect(data.user.email).toBe(owner.user.email);
    expect(data.user.ideas[0].companyName).toBe('Erasable UAB');

    await owner.agent.post('/api/me/delete').send({ confirm: 'nope' }).expect(400);
    await owner.agent.post('/api/me/delete').send({ confirm: 'DELETE' }).expect(201);

    expect((await owner.agent.get('/api/auth/me').expect(200)).body.user).toBeNull();
    const after = await prisma.user.findUnique({ where: { id: owner.user.id } });
    expect(after.email).toBe(`deleted-${owner.user.id}@invalid`);
    expect(after.displayName).toBe('Deleted user');
    expect(await prisma.session.count({ where: { userId: owner.user.id } })).toBe(0);
    const gone = await prisma.idea.findUnique({ where: { id: idea.id } });
    expect(gone).toMatchObject({ status: 'REMOVED', companyName: null, fullDescription: 'Removed' });
  });
});

describe('Source operations', () => {
  it('alerts admins when a source fails, and withdraws a source cleanly', async () => {
    const { IngestionService } = await import('../dist/events/ingestion.service.js');
    const ing = app.get(IngestionService);
    const broken = await prisma.eventSource.create({ data: { name: `Broken ${RUN}`, type: 'RSS', adapter: 'broken', url: 'https://broken.example', status: 'APPROVED' } });
    await expect(ing.fetchSource(broken.id, { broken: async () => { throw new Error('feed returned 500'); } })).rejects.toThrow('feed returned 500');
    const alert = await prisma.emailNotification.findFirst({ where: { type: 'ops.alert', recipient: 'ops@test.local', subject: { contains: `Broken ${RUN}` } } });
    expect(alert?.bodyText).toContain('feed returned 500');

    const a = await prisma.eventSource.create({ data: { name: `Withdrawn ${RUN}`, type: 'RSS', status: 'APPROVED' } });
    const b = await prisma.eventSource.create({ data: { name: `Kept ${RUN}`, type: 'RSS', status: 'APPROVED' } });
    const ev = (title: string) => prisma.event.create({ data: { title, startsAt: new Date(Date.now() + 86_400_000), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED' } });
    const onlyA = await ev(`Only A ${RUN}`); const both = await ev(`Both ${RUN}`);
    await prisma.eventSourceLink.createMany({ data: [{ eventId: onlyA.id, sourceId: a.id, sourceUrl: 'https://a/1' }, { eventId: both.id, sourceId: a.id, sourceUrl: 'https://a/2' }, { eventId: both.id, sourceId: b.id, sourceUrl: 'https://b/2' }] });

    const admin = await persona(app, prisma, 'source-admin', { platformRole: 'ADMIN' });
    expect((await admin.agent.post(`/api/admin/events/sources/${a.id}/withdraw`).expect(201)).body).toEqual({ unpublished: 1, unlinked: 1 });
    expect((await prisma.event.findUnique({ where: { id: onlyA.id } })).status).toBe('UNPUBLISHED');
    const kept = await prisma.event.findUnique({ where: { id: both.id }, include: { links: true } });
    expect(kept.status).toBe('PUBLISHED');
    expect(kept.links.map((l: any) => l.sourceId)).toEqual([b.id]);
    expect((await prisma.eventSource.findUnique({ where: { id: a.id } })).status).toBe('REJECTED');
  });
});

describe('Event list paging', () => {
  it('pages with limit and offset, reports the total, and refuses invalid values', async () => {
    const day = new Date(Date.now() + 40 * 86_400_000);
    const tag = `Paging ${RUN}`;
    for (const n of [1, 2, 3]) await prisma.event.create({ data: { title: `${tag} ${n}`, startsAt: new Date(day.getTime() + n * 3_600_000), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED' } });
    const all = await request(app.getHttpServer()).get('/api/events').query({ q: tag }).expect(200);
    expect(all.body.map((e: any) => e.title)).toEqual([`${tag} 1`, `${tag} 2`, `${tag} 3`]);
    expect(all.headers['x-total-count']).toBe('3');
    const page = await request(app.getHttpServer()).get('/api/events').query({ q: tag, limit: 2, offset: 1 }).expect(200);
    expect(page.body.map((e: any) => e.title)).toEqual([`${tag} 2`, `${tag} 3`]);
    expect(page.headers['x-total-count']).toBe('3');
    for (const bad of [{ limit: 0 }, { limit: 'abc' }, { limit: 500 }, { offset: -1 }]) await request(app.getHttpServer()).get('/api/events').query(bad).expect(400);
  });
});
