import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;

beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

const profile = (userId: string, over: Record<string, unknown> = {}) =>
  prisma.profile.create({ data: { userId, headline: 'Builds things', interests: ['Fintech'], goals: ['FIND_CUSTOMERS'], ...over } });

describe('Organizations', () => {
  it('lets approved roles create pages, and keeps General users out of page and people search', async () => {
    const { agent: general } = await persona(app, prisma, 'pg-general');
    const { agent: investor } = await persona(app, prisma, 'pg-investor', { accountType: 'INVESTOR' });
    const { agent: startup } = await persona(app, prisma, 'pg-startup', { accountType: 'STARTUP' });

    expect((await general.post('/api/organizations').send({ kind: 'BUSINESS', name: 'Nope' })).status).toBe(403);
    expect((await general.get('/api/organizations')).status).toBe(403);
    expect((await general.get('/api/people')).status).toBe(403);
    expect((await startup.get('/api/people')).status).toBe(403);
    expect((await startup.get('/api/organizations')).status).toBe(200);

    const name = `Amber Ventures ${RUN}`;
    const a = (await investor.post('/api/organizations').send({ kind: 'INVESTOR_FIRM', name, sizeBucket: '11-50' }).expect(201)).body;
    const b = (await investor.post('/api/organizations').send({ kind: 'INVESTOR_FIRM', name }).expect(201)).body;
    expect(b.slug).toBe(`${a.slug}-2`);
    const view = (await investor.get(`/api/organizations/${a.slug}`)).body;
    expect(view.canManage).toBe(true);
    expect(view.members).toEqual([expect.objectContaining({ role: 'ADMIN', status: 'ACTIVE' })]);
    expect((await startup.get(`/api/organizations?q=${encodeURIComponent(`amber ventures ${RUN}`)}`)).body.length).toBe(2);
  });

  it('links people to a page only when a page admin approves, and never leaves a page without an admin', async () => {
    const { agent: owner, user: ownerUser } = await persona(app, prisma, 'pg-owner', { accountType: 'BUSINESS' });
    const { agent: joiner, user: joinerUser } = await persona(app, prisma, 'pg-joiner');
    const { agent: outsider } = await persona(app, prisma, 'pg-outsider');
    const page = (await owner.post('/api/organizations').send({ kind: 'BUSINESS', name: `Linen Works ${RUN}` }).expect(201)).body;

    const req = (await joiner.post(`/api/organizations/${page.id}/join`).send({ title: 'Head of sales', message: 'I run sales here.' }).expect(201)).body;
    expect((await joiner.post(`/api/organizations/${page.id}/join`).send({})).status).toBe(409);
    expect((await outsider.post(`/api/organizations/${page.id}/members/${req.id}/approve`)).status).toBe(403);
    expect((await joiner.post(`/api/organizations/${page.id}/members/${req.id}/approve`)).status).toBe(403);

    // Members see only active members; admins also see requests.
    expect((await outsider.get(`/api/organizations/${page.slug}`)).body.members.length).toBe(1);
    expect((await owner.get(`/api/organizations/${page.slug}`)).body.members.length).toBe(2);

    await owner.post(`/api/organizations/${page.id}/members/${req.id}/approve`).expect(201);
    const seen = (await outsider.get(`/api/organizations/${page.slug}`)).body.members;
    expect(seen.map((m: any) => m.userId).sort()).toEqual([ownerUser.id, joinerUser.id].sort());
    expect((await joiner.get('/api/auth/me')).body.pages).toEqual([expect.objectContaining({ id: page.id, role: 'MEMBER' })]);

    const ownerMembership = (await owner.get(`/api/organizations/${page.slug}`)).body.members.find((m: any) => m.userId === ownerUser.id);
    expect((await owner.post(`/api/organizations/${page.id}/leave`)).status).toBe(400);
    expect((await owner.post(`/api/organizations/${page.id}/members/${ownerMembership.id}/make-member`)).status).toBe(400);
    await owner.post(`/api/organizations/${page.id}/members/${req.id}/make-admin`).expect(201);
    await owner.post(`/api/organizations/${page.id}/leave`).expect(201);
    expect((await joiner.get(`/api/organizations/${page.slug}`)).body.canManage).toBe(true);
  });
});

describe('Old Business Page routes', () => {
  it('still answer under /api/pages so older clients keep working', async () => {
    const { agent: investor } = await persona(app, prisma, 'pg-legacy', { accountType: 'INVESTOR' });
    const page = (await investor.post('/api/pages').send({ kind: 'BUSINESS', name: `Legacy Works ${RUN}` }).expect(201)).body;
    expect((await investor.get(`/api/pages/${page.slug}`).expect(200)).body.canManage).toBe(true);
    expect((await investor.get('/api/pages/mine').expect(200)).body.map((m: any) => m.page.id)).toContain(page.id);
    expect((await investor.get(`/api/pages?q=${encodeURIComponent(`legacy works ${RUN}`)}`).expect(200)).body.length).toBe(1);
    await investor.patch(`/api/pages/${page.id}`).send({ description: 'Still here' }).expect(200);
  });
});

describe('People search', () => {
  it('finds finished, discoverable profiles by interest and goal, and never returns email addresses', async () => {
    const { agent: investor } = await persona(app, prisma, 'ps-investor', { accountType: 'INVESTOR' });
    const { user: match } = await persona(app, prisma, 'ps-match', { accountType: 'STARTUP' });
    const { user: hidden } = await persona(app, prisma, 'ps-hidden');
    const { user: unfinished } = await persona(app, prisma, 'ps-unfinished', { onboardedAt: null });
    const tag = `Climate ${RUN}`;
    await profile(match.id, { headline: tag, interests: ['Climate, energy, and sustainability'], goals: ['RAISE_FUNDING'] });
    await profile(hidden.id, { headline: tag, discoverable: false });
    await profile(unfinished.id, { headline: tag });

    const found = (await investor.get(`/api/people?q=${encodeURIComponent(tag)}`).expect(200)).body;
    expect(found.map((p: any) => p.id)).toEqual([match.id]);
    expect(JSON.stringify(found)).not.toContain('@test.local');
    expect((await investor.get(`/api/people?q=${encodeURIComponent(tag)}&goal=RAISE_FUNDING&type=STARTUP`)).body.length).toBe(1);
    expect((await investor.get(`/api/people?q=${encodeURIComponent(tag)}&goal=INVEST`)).body.length).toBe(0);
    expect((await investor.get(`/api/people/${hidden.id}`)).status).toBe(404);
    expect((await investor.get(`/api/people/${match.id}`)).body.profile.headline).toBe(tag);
  });
});
