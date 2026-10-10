import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
const sent: { to: string; text: string; type: string }[] = [];

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  const { MailService } = await import('../dist/mail/mail.service.js');
  const mail = app.get(MailService);
  const original = mail.send.bind(mail);
  vi.spyOn(mail, 'send').mockImplementation(async (m: any) => { sent.push({ to: m.to, text: m.text, type: m.type }); return original(m); });
});
afterAll(async () => { await app?.close(); });

const soon = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const native = (over: Record<string, unknown> = {}) => ({ title: `Founders breakfast ${RUN}`, startsAt: soon(48), endsAt: soon(50), venueName: 'Tech Zity', ...over });
const lastLink = (to: string) => sent.filter((m) => m.to === to).at(-1)?.text.match(/https?:\/\/\S+/)?.[0];

describe('Native events', () => {
  it('lets approved roles create events: Investors publish, Startups wait for review, General users cannot', async () => {
    const { agent: general } = await persona(app, prisma, 'ev-general');
    const { agent: startup } = await persona(app, prisma, 'ev-startup', { accountType: 'STARTUP' });
    const { agent: investor } = await persona(app, prisma, 'ev-investor', { accountType: 'INVESTOR' });
    expect((await general.post('/api/events/native').send(native())).status).toBe(403);
    expect((await investor.post('/api/events/native').send(native({ endsAt: soon(47) }))).status).toBe(400);
    const pending = (await startup.post('/api/events/native').send(native()).expect(201)).body;
    const live = (await investor.post('/api/events/native').send(native()).expect(201)).body;
    expect([pending.status, live.status]).toEqual(['PENDING_REVIEW', 'PUBLISHED']);
    expect(live).toMatchObject({ origin: 'NATIVE', city: 'Vilnius', priceType: 'FREE' });
    // The organizer can open the pending event; others cannot.
    expect((await startup.get(`/api/events/${pending.id}`)).body.isOrganizer).toBe(true);
    expect((await general.get(`/api/events/${pending.id}`)).status).toBe(404);
  });

  it('never registers more people than the capacity, even all at once, and promotes the waitlist in order', async () => {
    const { agent: org } = await persona(app, prisma, 'cap-org', { accountType: 'BUSINESS' });
    const e = (await org.post('/api/events/native').send(native({ capacity: 3 })).expect(201)).body;
    const people = await Promise.all(Array.from({ length: 8 }, (_, i) => persona(app, prisma, `cap-${i}`)));
    const results = await Promise.all(people.map((p) => p.agent.post(`/api/events/${e.id}/register`).send({})));
    expect(results.every((r) => r.status === 201)).toBe(true);
    const statuses = results.map((r) => r.body.status);
    expect(statuses.filter((s) => s === 'REGISTERED').length).toBe(3);
    expect(statuses.filter((s) => s === 'WAITLISTED').length).toBe(5);

    const waitlisted = await prisma.eventAttendance.findMany({ where: { eventId: e.id, status: 'WAITLISTED' }, orderBy: { createdAt: 'asc' } });
    const leaver = people[statuses.indexOf('REGISTERED')]!;
    const r = await leaver.agent.delete(`/api/events/${e.id}/register`).expect(200);
    expect(r.body.promoted).toBe(true);
    const first = await prisma.eventAttendance.findUnique({ where: { eventId_userId: { eventId: e.id, userId: waitlisted[0].userId } } });
    expect(first.status).toBe('REGISTERED');
    expect(await prisma.eventAttendance.count({ where: { eventId: e.id, status: 'REGISTERED' } })).toBe(3);
  });

  it('refuses registration when full and the waitlist is off', async () => {
    const { agent: org } = await persona(app, prisma, 'full-org', { accountType: 'INVESTOR' });
    const e = (await org.post('/api/events/native').send(native({ capacity: 1, waitlistEnabled: false })).expect(201)).body;
    const [a, b] = await Promise.all([persona(app, prisma, 'full-a'), persona(app, prisma, 'full-b')]);
    await a.agent.post(`/api/events/${e.id}/register`).send({}).expect(201);
    expect((await b.agent.post(`/api/events/${e.id}/register`).send({})).status).toBe(409);
  });
});

describe('Private events', () => {
  it('hides details from strangers and admits people with a single-use code', async () => {
    const { agent: org } = await persona(app, prisma, 'priv-org', { accountType: 'BUSINESS' });
    const { agent: stranger } = await persona(app, prisma, 'priv-stranger');
    const { agent: guest } = await persona(app, prisma, 'priv-guest');
    const e = (await org.post('/api/events/native').send(native({ title: `Closed dinner ${RUN}`, visibility: 'PRIVATE', venueName: 'Secret Garden 7' })).expect(201)).body;

    expect((await stranger.get(`/api/events?q=${encodeURIComponent(`Closed dinner ${RUN}`)}`)).body).toEqual([]);
    const teaser = (await stranger.get(`/api/events/${e.id}`)).body;
    expect(teaser.restricted).toBe(true);
    expect(JSON.stringify(teaser)).not.toContain('Secret Garden');
    expect((await stranger.post(`/api/events/${e.id}/register`).send({})).status).toBe(403);
    expect((await stranger.post(`/api/events/${e.id}/codes`).send({ count: 1 })).status).toBe(403);

    const { codes } = (await org.post(`/api/events/${e.id}/codes`).send({ count: 2, label: 'Partners' }).expect(201)).body;
    expect(codes).toHaveLength(2);
    expect((await guest.post(`/api/events/${e.id}/redeem`).send({ code: codes[0].toLowerCase() }).expect(201)).body.status).toBe('REGISTERED');
    expect((await stranger.post(`/api/events/${e.id}/redeem`).send({ code: codes[0] })).status).toBe(400);
    expect((await guest.get(`/api/events/${e.id}`)).body.venueName).toBe('Secret Garden 7');
    const list = (await org.get(`/api/events/${e.id}/codes`)).body;
    expect(list).toMatchObject({ total: 2, used: 1 });
  });

  it('invites a new address through sign-up first, and an existing account only after it signs in', async () => {
    const { agent: org } = await persona(app, prisma, 'inv-org', { accountType: 'INVESTOR' });
    const { agent: member, user: memberUser } = await persona(app, prisma, 'inv-member');
    const e = (await org.post('/api/events/native').send(native({ title: `Invite only ${RUN}`, visibility: 'PRIVATE' })).expect(201)).body;
    const newcomer = `newcomer-${RUN}@example.com`;
    expect((await org.post(`/api/events/${e.id}/invites`).send({ emails: [newcomer, memberUser.email, newcomer] }).expect(201)).body).toEqual({ sent: 2, skipped: 0 });

    // The existing member is not signed in by the link; they accept from the event page.
    expect(lastLink(memberUser.email)).toContain(`/events/${e.id}`);
    expect((await member.get(`/api/events/${e.id}`)).body.invited).toBe(true);
    await member.post(`/api/events/${e.id}/invitation/accept`).expect(201);

    const token = lastLink(newcomer)!.split('/invite/event/')[1]!;
    const anon = request.agent(app.getHttpServer());
    expect((await anon.get(`/api/invites/event/${token}`)).body).toMatchObject({ email: newcomer, hasAccount: false, status: 'PENDING' });
    expect((await anon.post(`/api/invites/event/${token}/start`).expect(201)).body.needsOnboarding).toBe(true);
    expect((await anon.post(`/api/events/${e.id}/invitation/accept`)).status).toBe(403); // onboarding first
    await prisma.user.update({ where: { email: newcomer }, data: { onboardedAt: new Date() } });
    expect((await anon.post(`/api/events/${e.id}/invitation/accept`).expect(201)).body.status).toBe('REGISTERED');
    // The link cannot sign anyone in again now that the address has an account.
    expect((await request(app.getHttpServer()).post(`/api/invites/event/${token}/start`)).status).toBe(404);
  });
});

describe('Invitation clean-up', () => {
  it('deletes invitations to addresses that never signed up, 30 days after they expired', async () => {
    const { user: org } = await persona(app, prisma, 'cl-org', { accountType: 'INVESTOR' });
    const ev = await prisma.event.create({ data: { title: `Old ${RUN}`, startsAt: soon(1), endsAt: soon(2), city: 'Vilnius', country: 'Lithuania', origin: 'NATIVE', status: 'PUBLISHED', createdByUserId: org.id } });
    const old = new Date(Date.now() - 31 * 86_400_000);
    const stale = await prisma.eventInvite.create({ data: { eventId: ev.id, email: `stale-${RUN}@example.com`, tokenHash: `stale-${RUN}`, invitedById: org.id, expiresAt: old } });
    const kept = await prisma.eventInvite.create({ data: { eventId: ev.id, email: org.email, userId: org.id, tokenHash: `kept-${RUN}`, invitedById: org.id, expiresAt: old } });
    const { EventPlatformService } = await import('../dist/events/platform.service.js');
    await app.get(EventPlatformService).cleanupInvites();
    expect(await prisma.eventInvite.findUnique({ where: { id: stale.id } })).toBeNull();
    expect(await prisma.eventInvite.findUnique({ where: { id: kept.id } })).not.toBeNull();
  });
});

describe('Guest lists, bookmarks and check-in', () => {
  it('shows listed attendees to attendees only, and lets organizers check people in with the ticket code', async () => {
    const { agent: org } = await persona(app, prisma, 'gl-org', { accountType: 'BUSINESS' });
    const a = await persona(app, prisma, 'gl-a');
    const b = await persona(app, prisma, 'gl-b');
    const hidden = await persona(app, prisma, 'gl-hidden');
    const outsider = await persona(app, prisma, 'gl-out');
    const e = (await org.post('/api/events/native').send(native()).expect(201)).body;
    await a.agent.post(`/api/events/${e.id}/register`).send({}).expect(201);
    await b.agent.post(`/api/events/${e.id}/register`).send({}).expect(201);
    await hidden.agent.post(`/api/events/${e.id}/register`).send({ listed: false }).expect(201);

    const out = (await outsider.agent.get(`/api/events/${e.id}/guests`)).body;
    expect(out).toMatchObject({ visible: false, count: 3, people: [] });
    const seen = (await a.agent.get(`/api/events/${e.id}/guests`)).body;
    expect(seen.people.map((p: any) => p.id)).toEqual([b.user.id]);
    expect(JSON.stringify(seen)).not.toContain('@test.local');
    expect((await org.get(`/api/events/${e.id}/guests`)).body.people.map((p: any) => p.id).sort()).toEqual([a.user.id, b.user.id, hidden.user.id].sort());

    expect((await a.agent.post(`/api/events/${e.id}/bookmarks/${hidden.user.id}`)).status).toBe(404);
    await a.agent.post(`/api/events/${e.id}/bookmarks/${b.user.id}`).expect(201);
    expect((await a.agent.get(`/api/events/${e.id}/guests?list=bookmarks`)).body.people.map((p: any) => p.id)).toEqual([b.user.id]);

    const { code } = (await a.agent.get(`/api/events/${e.id}/ticket`).expect(200)).body;
    expect((await b.agent.post(`/api/events/${e.id}/checkin`).send({ code })).status).toBe(403);
    expect((await org.post(`/api/events/${e.id}/checkin`).send({ code: `${a.user.id}.forgedforgedforg` })).status).toBe(400);
    expect((await org.post(`/api/events/${e.id}/checkin`).send({ code }).expect(201)).body).toMatchObject({ alreadyCheckedIn: false });
    expect((await org.post(`/api/events/${e.id}/checkin`).send({ code }).expect(201)).body).toMatchObject({ alreadyCheckedIn: true });
  });

  it('puts people on an imported event’s guest list when they say they attend', async () => {
    const ev = await prisma.event.create({ data: { title: `Imported meetup ${RUN}`, startsAt: soon(30), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED', canonicalUrl: 'https://example.com/m' } });
    const p = await persona(app, prisma, 'ext-p');
    expect((await p.agent.post(`/api/events/${ev.id}/register`).send({})).status).toBe(400);
    expect((await p.agent.post(`/api/events/${ev.id}/attending`).send({}).expect(201)).body.status).toBe('GOING');
    expect((await p.agent.get(`/api/events/${ev.id}`)).body.mine).toMatchObject({ status: 'GOING', listed: true });
    expect((await p.agent.get('/api/me/attending')).body.some((r: any) => r.event.id === ev.id)).toBe(true);
  });
});

describe('Event list filters', () => {
  it('accepts several values per filter and a date range, and keeps single values working', async () => {
    const tag = `Filter ${RUN}`;
    const day = (n: number) => new Date(Date.now() + n * 86_400_000);
    const ymd = (d: Date) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vilnius' }).format(d);
    const base = { city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED', visibility: 'PUBLIC' };
    const [a, b, c] = await Promise.all([
      prisma.event.create({ data: { ...base, title: `${tag} A`, startsAt: day(3), topicTags: ['Fintech'], audienceTags: ['Investors'], format: 'IN_PERSON', priceType: 'FREE' } }),
      prisma.event.create({ data: { ...base, title: `${tag} B`, startsAt: day(10), topicTags: ['AI and data'], audienceTags: ['Students'], format: 'ONLINE', priceType: 'PAID' } }),
      prisma.event.create({ data: { ...base, title: `${tag} C`, startsAt: day(40), topicTags: ['Cybersecurity'], audienceTags: ['Startups'], format: 'HYBRID', priceType: 'FREE' } }),
    ]);
    const ids = async (qs: string) => ((await request(app.getHttpServer()).get(`/api/events?q=${encodeURIComponent(tag)}&${qs}`).expect(200)).body as any[]).map((e) => e.id).sort();
    expect(await ids('topic=Fintech&topic=AI%20and%20data')).toEqual([a.id, b.id].sort());
    expect(await ids('topic=Fintech')).toEqual([a.id]);
    expect(await ids('format=ONLINE&format=HYBRID')).toEqual([b.id, c.id].sort());
    expect(await ids('price=FREE&audience=Startups&audience=Investors')).toEqual([a.id, c.id].sort());
    expect(await ids(`from=${ymd(day(5))}&to=${ymd(day(20))}`)).toEqual([b.id]);
    expect(await ids(`from=${ymd(day(5))}`)).toEqual([b.id, c.id].sort());
    expect(await ids('days=30')).toEqual([a.id, b.id].sort());
    expect((await request(app.getHttpServer()).get('/api/events?from=tomorrow')).status).toBe(400);
  });
});
