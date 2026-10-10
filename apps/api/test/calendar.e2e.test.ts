import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';
import { buildCalendar, fold } from '../src/calendar/ics.js';

let app: INestApplication;
let prisma: any;

beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

const at = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
async function connected(a: any, b: any) {
  const c = (await a.agent.post('/api/connections').send({ toUserId: b.user.id }).expect(201)).body;
  await b.agent.post(`/api/connections/${c.id}/accept`).expect(201);
}

describe('iCalendar output', () => {
  it('folds long lines at 75 octets without splitting characters, and escapes text', () => {
    const line = `SUMMARY:${'Ąžuolas '.repeat(20)}`;
    const folded = fold(line);
    for (const part of folded.split('\r\n')) expect(Buffer.byteLength(part)).toBeLessThanOrEqual(75);
    expect(folded.split('\r\n ').join('')).toBe(line);
    const ics = buildCalendar('Test', [{ uid: 'x@y', start: new Date('2026-11-01T10:00:00Z'), end: new Date('2026-11-01T11:00:00Z'), title: 'Coffee, then lunch; maybe', status: 'TENTATIVE', sequence: 2 }]);
    expect(ics).toContain('SUMMARY:Coffee\\, then lunch\\; maybe');
    expect(ics).toContain('STATUS:TENTATIVE');
    expect(ics).toContain('SEQUENCE:2');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
});

describe('Meetings', () => {
  it('works only between connected people, and only the invitee answers', async () => {
    const a = await persona(app, prisma, 'mt-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'mt-b');
    const stranger = await persona(app, prisma, 'mt-stranger');
    const slot = { startsAt: at(48), endsAt: at(49), location: 'Tech Zity café' };
    expect((await a.agent.post('/api/meetings').send({ inviteeId: stranger.user.id, ...slot })).status).toBe(403);
    await connected(a, b);
    const m = (await a.agent.post('/api/meetings').send({ inviteeId: b.user.id, ...slot, note: 'Intro chat' }).expect(201)).body;
    expect(m.status).toBe('PROPOSED');
    expect((await a.agent.post(`/api/meetings/${m.id}/accept`)).status).toBe(403);
    expect((await stranger.agent.post(`/api/meetings/${m.id}/accept`)).status).toBe(404);
    await b.agent.post(`/api/meetings/${m.id}/accept`).expect(201);

    // Moving it asks again and bumps the calendar version.
    const moved = (await a.agent.patch(`/api/meetings/${m.id}`).send({ startsAt: at(50), endsAt: at(51), location: 'Tech Zity café' }).expect(200)).body;
    expect(moved.status).toBe('PROPOSED');
    expect(moved.sequence).toBeGreaterThan(m.sequence);
    expect((await b.agent.get('/api/dashboard')).body.pendingMeetingProposals).toBe(1);
    await b.agent.post(`/api/meetings/${m.id}/cancel`).expect(201);
    expect((await a.agent.get('/api/meetings')).body.find((x: any) => x.id === m.id).status).toBe('CANCELLED');
    expect((await a.agent.post('/api/meetings').send({ inviteeId: b.user.id, startsAt: at(5), endsAt: at(4) })).status).toBe(400);
  });

  it('warns when the time overlaps an event the invitee is registered for', async () => {
    const a = await persona(app, prisma, 'busy-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'busy-b');
    await connected(a, b);
    const e = await prisma.event.create({ data: { title: `Busy ${RUN}`, startsAt: at(72), endsAt: at(74), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED' } });
    await prisma.eventAttendance.create({ data: { eventId: e.id, userId: b.user.id, status: 'GOING', source: 'SELF_DECLARED' } });
    const m = (await a.agent.post('/api/meetings').send({ inviteeId: b.user.id, startsAt: at(73), endsAt: at(73.5) }).expect(201)).body;
    expect(m.warnings).toEqual({ youAreBusy: false, theyAreBusy: true });
  });
});

describe('Meeting calendar files and chat timeline', () => {
  it('serves a meeting .ics only to its two people, and lists meetings inside their conversation', async () => {
    const a = await persona(app, prisma, 'mics-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'mics-b');
    const c = await persona(app, prisma, 'mics-c', { accountType: 'INVESTOR' });
    const conn = (await a.agent.post('/api/connections').send({ toUserId: b.user.id }).expect(201)).body;
    const { conversationId } = (await b.agent.post(`/api/connections/${conn.id}/accept`).expect(201)).body;
    const m = (await a.agent.post('/api/meetings').send({ inviteeId: b.user.id, startsAt: at(30), endsAt: at(31), location: 'Workland', note: 'Coffee' }).expect(201)).body;
    const ics = await b.agent.get(`/api/meetings/${m.id}/ics`).expect(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.text).toContain(`UID:meeting-${m.id}@baltic-nexus`);
    expect(ics.text).toContain(`SUMMARY:Meeting with ${a.user.displayName}`);
    expect(ics.text).toContain('STATUS:TENTATIVE');
    expect((await c.agent.get(`/api/meetings/${m.id}/ics`)).status).toBe(404);
    expect((await request(app.getHttpServer()).get(`/api/meetings/${m.id}/ics`)).status).toBe(401);

    await b.agent.post(`/api/meetings/${m.id}/decline`).expect(201);
    const m2 = (await b.agent.post('/api/meetings').send({ inviteeId: a.user.id, startsAt: at(32), endsAt: at(33), location: 'Tech Zity' }).expect(201)).body;
    const list = (await a.agent.get(`/api/conversations/${conversationId}/meetings`).expect(200)).body;
    expect(list.map((x: any) => [x.id, x.status, x.mine])).toEqual([[m.id, 'DECLINED', true], [m2.id, 'PROPOSED', false]]);
    expect((await c.agent.get(`/api/conversations/${conversationId}/meetings`)).status).toBe(404);
  });
});

describe('Calendar feed', () => {
  it('lists attended events and meetings, and stops working after the link is replaced', async () => {
    const a = await persona(app, prisma, 'feed-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'feed-b');
    await connected(a, b);
    const e = await prisma.event.create({ data: { title: `Feed event ${RUN}`, startsAt: at(30), endsAt: at(32), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED' } });
    await a.agent.post(`/api/events/${e.id}/attending`).send({}).expect(201);
    const m = (await a.agent.post('/api/meetings').send({ inviteeId: b.user.id, startsAt: at(40), endsAt: at(41) }).expect(201)).body;
    await a.agent.post(`/api/meetings/${m.id}/cancel`).expect(201);

    const { url } = (await a.agent.get('/api/calendar/feed-url').expect(200)).body;
    const path = new URL(url).pathname;
    const res = await request(app.getHttpServer()).get(path).expect(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.text).toContain(`SUMMARY:Feed event ${RUN}`);
    expect(res.text).toContain(`UID:meeting-${m.id}@baltic-nexus`);
    expect(res.text).toMatch(new RegExp(`UID:meeting-${m.id}@baltic-nexus[\\s\\S]*?STATUS:CANCELLED`));

    const agenda = (await a.agent.get('/api/calendar/agenda').expect(200)).body;
    expect(agenda.map((i: any) => i.kind).sort()).toEqual(['event', 'meeting']);

    await a.agent.post('/api/calendar/feed-url/rotate').expect(201);
    expect((await request(app.getHttpServer()).get(path)).status).toBe(404);
    expect((await request(app.getHttpServer()).get(path.replace(/\.[^.]+\.ics$/, '.forged.ics'))).status).toBe(404);
  });
});

describe('Dashboard checklist', () => {
  it('ticks the getting started steps from real data', async () => {
    const s = await persona(app, prisma, 'dash-startup', { accountType: 'STARTUP' });
    const g = await persona(app, prisma, 'dash-general');
    const before = (await s.agent.get('/api/dashboard').expect(200)).body.checklist;
    expect(before).toEqual({ profile: false, interestsAndGoals: false, role: true, organization: false, eventRegistered: false, connected: false, ideaPosted: false });
    expect((await g.agent.get('/api/dashboard').expect(200)).body.checklist).toMatchObject({ role: false, ideaPosted: null });
    await prisma.profile.upsert({ where: { userId: s.user.id }, update: {}, create: { userId: s.user.id, headline: 'Founder', city: 'Vilnius', interests: ['AI_DATA'], goals: ['FUNDRAISING'] } });
    const e = await prisma.event.create({ data: { title: `Dash ${RUN}`, startsAt: at(24), endsAt: at(26), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED' } });
    await prisma.eventAttendance.create({ data: { eventId: e.id, userId: s.user.id, status: 'GOING', source: 'SELF_DECLARED' } });
    const c = (await g.agent.post('/api/connections').send({ toUserId: s.user.id, eventId: e.id })).body;
    if (c.id) await s.agent.post(`/api/connections/${c.id}/accept`).expect(201);
    else await prisma.connection.create({ data: { requesterId: g.user.id, addresseeId: s.user.id, userLowId: [g.user.id, s.user.id].sort()[0], userHighId: [g.user.id, s.user.id].sort()[1], status: 'ACCEPTED', origin: 'SEARCH' } });
    const after = (await s.agent.get('/api/dashboard').expect(200)).body;
    expect(after.checklist).toMatchObject({ profile: true, interestsAndGoals: true, eventRegistered: true, connected: true, ideaPosted: false });
    expect(after.pendingIdeaRequests).toBe(0);
  });
});
