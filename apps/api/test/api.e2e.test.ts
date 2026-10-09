import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;

beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

async function startup(ownerId: string, base: string, over: Record<string, unknown> = {}) {
  const name = `${base} ${RUN}`;
  return prisma.startupProfile.create({ data: {
    ownerUserId: ownerId, companyName: name, shortSummary: 'Software that helps operators balance supply and demand in real time.', fullDescription: 'Full private description.',
    website: `https://${name.toLowerCase().replace(/\W/g, '')}.example`, companyContactEmail: `hello@${name.toLowerCase().replace(/\W/g, '')}.example`, contactPhone: '+370 600 11111',
    incorporationCountry: 'LT', headquartersCountry: 'LT', primarySector: 'CLIMATE_ENERGY', visibilityStatus: 'ACTIVE', optedInAt: new Date(),
    opportunities: { create: { stage: 'SEED', fundraisingStatus: 'CURRENTLY_FUNDRAISING', amountMode: 'EXACT', amountMinEur: 1_000_000, amountMaxEur: 1_000_000, plannedUseOfFunds: 'Growth' } }, ...over,
  } });
}

async function firm(adminId: string, name: string) {
  return prisma.investorFirm.create({ data: { name, investorType: 'Seed fund', memberships: { create: { userId: adminId, role: 'ADMIN', status: 'ACTIVE', joinedAt: new Date() } } } });
}

describe('Deal flow privacy and limits', () => {
  it('never exposes identifying fields in anonymous discovery', async () => {
    const { user } = await persona(app, prisma, 'owner-a');
    await startup(user.id, 'Secretco UAB');
    const res = await request(app.getHttpServer()).get('/api/discover').expect(200);
    const body = JSON.stringify(res.body);
    expect(res.body.length).toBeGreaterThan(0);
    for (const leak of ['Secretco', 'secretco.example', 'hello@', '+370', 'ownerUserId', 'linkedin']) expect(body).not.toContain(leak);
  });

  it('enforces one open request per firm and startup, and three new requests per firm per day', async () => {
    const owner = await persona(app, prisma, 'owner-b');
    const inv = await persona(app, prisma, 'investor-b');
    await firm(inv.user.id, 'Limit Fund');
    const s = await Promise.all([1, 2, 3, 4].map((i) => startup(owner.user.id, `Limitco ${i}`)));
    await inv.agent.post(`/api/discover/${s[0].id}/request`).send({}).expect(201);
    await inv.agent.post(`/api/discover/${s[0].id}/request`).send({}).expect(409);
    await inv.agent.post(`/api/discover/${s[1].id}/request`).send({}).expect(201);
    await inv.agent.post(`/api/discover/${s[2].id}/request`).send({}).expect(201);
    const fourth = await inv.agent.post(`/api/discover/${s[3].id}/request`).send({});
    expect(fourth.status).toBe(429);
  });

  it('scopes disclosure to the accepted firm, shows latest values, and blocks revoked deck access', async () => {
    const owner = await persona(app, prisma, 'owner-c');
    const invA = await persona(app, prisma, 'investor-c1');
    const invB = await persona(app, prisma, 'investor-c2');
    await firm(invA.user.id, 'Firm A'); await firm(invB.user.id, 'Firm B');
    const s = await startup(owner.user.id, 'Discloseco SIA');
    const reqA = (await invA.agent.post(`/api/discover/${s.id}/request`).send({ note: 'Hi' }).expect(201)).body;
    const reqB = (await invB.agent.post(`/api/discover/${s.id}/request`).send({}).expect(201)).body;

    // Inbox shows the investor's name and firm, never their contact details.
    const inbox = (await owner.agent.get('/api/inbox').expect(200)).body;
    expect(JSON.stringify(inbox)).not.toContain('investor-c1@test.local');

    await owner.agent.post(`/api/startups/${s.id}/deck`).attach('file', Buffer.from('%PDF-1.4\n%demo'), { filename: 'deck.pdf', contentType: 'application/pdf' }).expect(201);
    await owner.agent.post(`/api/inbox/${reqA.id}/accept`).send({ companyName: true, website: false, contactEmail: true, contactPhone: false, linkedinCompanyUrl: false, deck: true, preferredFollowUp: 'EMAIL' }).expect(201);
    await owner.agent.post(`/api/inbox/${reqB.id}/decline`).expect(201);

    const viewA = (await invA.agent.get(`/api/firm/requests/${reqA.id}`).expect(200)).body;
    expect(viewA.disclosed.companyName).toBe(`Discloseco SIA ${RUN}`);
    expect(viewA.disclosed.website).toBeUndefined();
    expect(viewA.disclosed.contactPhone).toBeUndefined();

    // Firm B cannot read firm A's introduction, and its declined request reveals nothing.
    await invB.agent.get(`/api/firm/requests/${reqA.id}`).expect(404);
    expect((await invB.agent.get(`/api/firm/requests/${reqB.id}`).expect(200)).body.disclosed).toBeNull();

    // Latest values while disclosed.
    await owner.agent.patch(`/api/startups/${s.id}`).send({ companyContactEmail: 'new@discloseco.example' }).expect(200);
    expect((await invA.agent.get(`/api/firm/requests/${reqA.id}`)).body.disclosed.contactEmail).toBe('new@discloseco.example');

    // Deck: download works, then revocation blocks it and cannot be undone.
    await invA.agent.get(`/api/firm/requests/${reqA.id}/deck`).expect(200);
    await owner.agent.patch(`/api/inbox/${reqA.id}/disclosure`).send({ companyName: true, website: false, contactEmail: true, contactPhone: false, linkedinCompanyUrl: false, deck: false, preferredFollowUp: 'EMAIL' }).expect(200);
    await invA.agent.get(`/api/firm/requests/${reqA.id}/deck`).expect(404);
    await owner.agent.patch(`/api/inbox/${reqA.id}/disclosure`).send({ companyName: true, website: false, contactEmail: true, contactPhone: false, linkedinCompanyUrl: false, deck: true, preferredFollowUp: 'EMAIL' }).expect(400);
  });

  it('blocks opt-in when the anonymous summary names the company', async () => {
    const owner = await persona(app, prisma, 'owner-d');
    const s = await startup(owner.user.id, 'Brightpay UAB', { visibilityStatus: 'DRAFT', optedInAt: null, shortSummary: 'Brightpay makes payments simple for small shops.' });
    const r = await owner.agent.post(`/api/startups/${s.id}/opt-in`).send({ confirmed: true });
    expect(r.status).toBe(400);
    expect(r.body.message).toContain('brightpay');
  });
});

describe('Events Hub ingestion', () => {
  it('skips sources that are not approved at run time, holds out-of-scope events, and merges duplicates', async () => {
    const { IngestionService } = await import('../dist/events/ingestion.service.js');
    const ing = app.get(IngestionService);
    const src = await prisma.eventSource.create({ data: { name: 'Test feed', type: 'RSS', adapter: 'test', url: 'https://feed.example', status: 'PAUSED' } });
    const when = new Date(Date.now() + (20 + (parseInt(RUN.slice(-3), 36) % 300)) * 86_400_000); when.setUTCHours(15, 0, 0, 0);
    // Titles, venues and organizers are unique per run so events from earlier runs on the same date never look like duplicates.
    const items = [
      { externalId: `a-${RUN}`, title: `Founders ${RUN}`, startsAt: when, city: 'Vilnius', venueName: `Venue ${RUN}`, organizerName: `Org ${RUN}`, isOnline: false, text: 'founders climate' },
      { externalId: `b-${RUN}`, title: `Kaunas Hack Day ${RUN}`, startsAt: when, city: 'Kaunas', isOnline: false, text: '' },
    ];
    const adapters = { test: async () => items };
    expect(await ing.fetchSource(src.id, adapters)).toEqual({ skipped: true });

    await prisma.eventSource.update({ where: { id: src.id }, data: { status: 'APPROVED' } });
    const first = await ing.fetchSource(src.id, adapters);
    expect(first.counts).toMatchObject({ published: 1, held: 1 });
    const held = await prisma.rawEventRecord.findFirst({ where: { externalId: `b-${RUN}` } });
    expect(held.holdReason).toBe('City outside hub (Kaunas)');

    // Same items again: nothing changes.
    expect((await ing.fetchSource(src.id, adapters)).counts).toMatchObject({ unchanged: 2 });

    // A near-identical listing from a second source merges automatically and keeps both links.
    const src2 = await prisma.eventSource.create({ data: { name: 'Second feed', type: 'RSS', adapter: 'test2', url: 'https://feed2.example', status: 'APPROVED' } });
    const dup = [{ externalId: `x-${RUN}`, title: `Founders ${RUN} 2026`, startsAt: new Date(when.getTime() + 15 * 60_000), city: 'Vilnius', venueName: `Venue ${RUN}`, organizerName: `Org ${RUN}`, isOnline: false, text: '', url: 'https://feed2.example/x' }];
    expect((await ing.fetchSource(src2.id, { test2: async () => dup })).counts).toMatchObject({ merged: 1 });
    const ev = await prisma.event.findFirst({ where: { title: `Founders ${RUN}` }, include: { links: true } });
    expect(ev.links).toHaveLength(2);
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
  it('exports the user’s own data and deletes the account by anonymizing it', async () => {
    const owner = await persona(app, prisma, 'gdpr-owner');
    const s = await startup(owner.user.id, 'Erasable UAB');
    const exp = await owner.agent.get('/api/me/export').expect(200);
    expect(exp.headers['content-disposition']).toContain('attachment');
    const data = JSON.parse(exp.text);
    expect(data.user.email).toBe(owner.user.email);
    expect(data.user.startupProfiles[0].companyName).toContain('Erasable UAB');

    // Refused while the user still owns a startup profile.
    await owner.agent.post('/api/me/delete').send({ confirm: 'DELETE' }).expect(409);
    await owner.agent.post(`/api/startups/${s.id}/remove`).expect(201);
    await owner.agent.post('/api/me/delete').send({ confirm: 'nope' }).expect(400);
    await owner.agent.post('/api/me/delete').send({ confirm: 'DELETE' }).expect(201);

    expect((await owner.agent.get('/api/auth/me').expect(200)).body.user).toBeNull();
    const after = await prisma.user.findUnique({ where: { id: owner.user.id } });
    expect(after.email).toBe(`deleted-${owner.user.id}@invalid`);
    expect(after.displayName).toBe('Deleted user');
    expect(await prisma.session.count({ where: { userId: owner.user.id } })).toBe(0);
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
