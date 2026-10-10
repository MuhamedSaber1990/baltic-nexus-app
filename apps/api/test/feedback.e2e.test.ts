import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
let feedback: { requestDue: (now?: Date) => Promise<number> };

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  const { FeedbackService } = await import('../dist/feedback/feedback.module.js');
  feedback = app.get(FeedbackService);
});
afterAll(async () => { await app?.close(); });

const hours = (h: number) => new Date(Date.now() + h * 3600_000);
let n = 0;
async function nativeEvent(organizerId: string, startH: number, endH: number) {
  return prisma.event.create({ data: { title: `Feedback test ${RUN} ${n++}`, startsAt: hours(startH), endsAt: hours(endH), city: 'Vilnius', country: 'LT', origin: 'NATIVE',
    status: 'PUBLISHED', publishedAt: new Date(), createdByUserId: organizerId, venueName: 'Test Hall' } });
}
const attend = (eventId: string, userId: string, status: string) => prisma.eventAttendance.create({ data: { eventId, userId, status, source: 'REGISTRATION' } });
/** The link is only in the email, as in production. */
async function tokenFor(requestId: string) {
  const mail = await prisma.emailNotification.findUniqueOrThrow({ where: { idempotencyKey: `feedback:${requestId}` } });
  return /\/feedback\/t\/([\w-]+)/.exec(mail.bodyText)![1]!;
}
const anon = () => request(app.getHttpServer());

describe('Feedback after events', () => {
  it('asks only people who checked in, once, an hour after the end, and takes answers from the emailed link', async () => {
    const org = await persona(app, prisma, 'fb-org', { accountType: 'BUSINESS' });
    const came = await persona(app, prisma, 'fb-came');
    const noshow = await persona(app, prisma, 'fb-noshow');
    const ended = await nativeEvent(org.user.id, -3, -2);
    const justEnded = await nativeEvent(org.user.id, -1, -0.5);
    await attend(ended.id, came.user.id, 'CHECKED_IN');
    await attend(ended.id, noshow.user.id, 'REGISTERED');
    await attend(justEnded.id, came.user.id, 'CHECKED_IN');

    await feedback.requestDue();
    const asked = await prisma.feedbackRequest.findMany({ where: { eventId: { in: [ended.id, justEnded.id] } } });
    expect(asked.map((r: any) => [r.eventId, r.userId])).toEqual([[ended.id, came.user.id]]);
    await feedback.requestDue();
    expect(await prisma.feedbackRequest.count({ where: { eventId: ended.id } })).toBe(1);

    const token = await tokenFor(asked[0].id);
    const view = (await anon().get(`/api/feedback/t/${token}`).expect(200)).body;
    expect(view).toMatchObject({ kind: 'EVENT', subject: { title: ended.title }, answer: null });
    expect((await anon().post(`/api/feedback/t/${token}`).send({ rating: 9 })).status).toBe(400);
    await anon().post(`/api/feedback/t/${token}`).send({ rating: 4, comment: 'Great talks', usefulContacts: 3 }).expect(201);
    expect((await came.agent.get('/api/me/feedback').expect(200)).body.find((r: any) => r.id === asked[0].id).answer).toMatchObject({ rating: 4, usefulContacts: 3 });
    expect((await anon().get('/api/feedback/t/not-a-token')).status).toBe(404);
  });

  it('asks registered and going attendees when nobody checked in', async () => {
    const org = await persona(app, prisma, 'fb-org2', { accountType: 'BUSINESS' });
    const a = await persona(app, prisma, 'fb-reg');
    const b = await persona(app, prisma, 'fb-going');
    const c = await persona(app, prisma, 'fb-wait');
    const e = await nativeEvent(org.user.id, -5, -4);
    await attend(e.id, a.user.id, 'REGISTERED');
    await attend(e.id, b.user.id, 'GOING');
    await attend(e.id, c.user.id, 'WAITLISTED');
    await feedback.requestDue();
    const who = (await prisma.feedbackRequest.findMany({ where: { eventId: e.id } })).map((r: any) => r.userId).sort();
    expect(who).toEqual([a.user.id, b.user.id].sort());
  });

  it('shows organizers totals and unsigned comments only after three answers, and nothing to others', async () => {
    const org = await persona(app, prisma, 'fb-org3', { accountType: 'BUSINESS' });
    const outsider = await persona(app, prisma, 'fb-outsider', { accountType: 'BUSINESS' });
    const e = await nativeEvent(org.user.id, -6, -5);
    const people = await Promise.all([1, 2, 3].map((i) => persona(app, prisma, `fb-guest${i}`)));
    for (const p of people) await attend(e.id, p.user.id, 'CHECKED_IN');
    await feedback.requestDue();
    const reqs = await prisma.feedbackRequest.findMany({ where: { eventId: e.id } });
    expect(reqs).toHaveLength(3);

    await people[0]!.agent.post(`/api/me/feedback/${reqs.find((r: any) => r.userId === people[0]!.user.id).id}`).send({ rating: 5, comment: 'Loved it' }).expect(201);
    await people[1]!.agent.post(`/api/me/feedback/${reqs.find((r: any) => r.userId === people[1]!.user.id).id}`).send({ rating: 3, comment: 'Private note', shareWithOrganizer: false }).expect(201);
    // Someone else's request can't be answered.
    expect((await people[0]!.agent.post(`/api/me/feedback/${reqs.find((r: any) => r.userId === people[2]!.user.id).id}`).send({ rating: 1 })).status).toBe(404);
    const early = (await org.agent.get(`/api/events/${e.id}/feedback`).expect(200)).body;
    expect(early).toMatchObject({ requested: 3, answered: 2, enough: false, averageRating: null, comments: [] });

    await people[2]!.agent.post(`/api/me/feedback/${reqs.find((r: any) => r.userId === people[2]!.user.id).id}`).send({ rating: 4 }).expect(201);
    const full = (await org.agent.get(`/api/events/${e.id}/feedback`).expect(200)).body;
    expect(full).toMatchObject({ answered: 3, enough: true, averageRating: 4, ratings: [0, 0, 1, 1, 1], comments: ['Loved it'] });
    expect(JSON.stringify(full)).not.toContain(people[0]!.user.id);
    expect((await outsider.agent.get(`/api/events/${e.id}/feedback`)).status).toBe(403);
  });

  it('refuses answers after the link expires', async () => {
    const p = await persona(app, prisma, 'fb-late');
    const org = await persona(app, prisma, 'fb-org4', { accountType: 'BUSINESS' });
    const e = await nativeEvent(org.user.id, -8, -7);
    await attend(e.id, p.user.id, 'CHECKED_IN');
    await feedback.requestDue();
    const r = await prisma.feedbackRequest.findFirstOrThrow({ where: { eventId: e.id } });
    await prisma.feedbackRequest.update({ where: { id: r.id }, data: { expiresAt: hours(-1) } });
    expect((await anon().post(`/api/feedback/t/${await tokenFor(r.id)}`).send({ rating: 5 })).status).toBe(400);
  });
});

describe('Feedback after meetings', () => {
  it('asks both people 30 minutes after an accepted meeting, never for proposed ones', async () => {
    const a = await persona(app, prisma, 'fbm-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'fbm-b', { accountType: 'STARTUP' });
    const held = await prisma.meeting.create({ data: { organizerId: a.user.id, inviteeId: b.user.id, startsAt: hours(-2), endsAt: hours(-1), status: 'ACCEPTED' } });
    const proposed = await prisma.meeting.create({ data: { organizerId: a.user.id, inviteeId: b.user.id, startsAt: hours(-2), endsAt: hours(-1), status: 'PROPOSED' } });
    await feedback.requestDue();
    const reqs = await prisma.feedbackRequest.findMany({ where: { meetingId: { in: [held.id, proposed.id] } } });
    expect(reqs.map((r: any) => r.userId).sort()).toEqual([a.user.id, b.user.id].sort());
    const mine = reqs.find((r: any) => r.userId === a.user.id);
    const view = (await anon().get(`/api/feedback/t/${await tokenFor(mine.id)}`).expect(200)).body;
    expect(view.subject.title).toBe(`Meeting with ${b.user.displayName}`);
    await anon().post(`/api/feedback/t/${await tokenFor(mine.id)}`).send({ rating: 5, outcome: 'INVESTMENT_TALKS' }).expect(201);
    expect((await prisma.feedbackRequest.findUnique({ where: { id: mine.id } })).outcome).toBe('INVESTMENT_TALKS');
  });
});

describe('Investor Visit Report', () => {
  it('lists where and when each investor goes, for admins only, records every view, and exports a safe CSV', async () => {
    const admin = await persona(app, prisma, 'ivr-admin', { platformRole: 'ADMIN' });
    const notAdmin = await persona(app, prisma, 'ivr-user', { accountType: 'BUSINESS' });
    const inv = await persona(app, prisma, 'ivr-investor', { accountType: 'INVESTOR', displayName: `=HYPERLINK("x") ${RUN}` });
    const founder = await persona(app, prisma, 'ivr-founder', { accountType: 'STARTUP' });
    const e = await nativeEvent(founder.user.id, 24, 26);
    await attend(e.id, inv.user.id, 'REGISTERED');
    await prisma.meeting.create({ data: { organizerId: inv.user.id, inviteeId: founder.user.id, startsAt: hours(25), endsAt: hours(25.5), status: 'ACCEPTED', location: 'Café', eventId: e.id } });

    expect((await notAdmin.agent.get('/api/admin/reports/investors')).status).toBe(403);
    const list = (await admin.agent.get('/api/admin/reports/investors').expect(200)).body;
    const row = list.investors.find((i: any) => i.id === inv.user.id);
    expect(row).toMatchObject({ events: 1, meetings: 1, next: { type: 'EVENT', title: e.title } });
    expect(list.investors.some((i: any) => i.id === founder.user.id)).toBe(false);

    const detail = (await admin.agent.get(`/api/admin/reports/investors/${inv.user.id}`).expect(200)).body;
    expect(detail.items.map((i: any) => i.type)).toEqual(['EVENT', 'MEETING']);
    expect(detail.items[1]).toMatchObject({ with: `${founder.user.displayName} (startup)`, atEvent: e.title, where: 'Café', status: 'PLANNED' });

    const csv = await admin.agent.get('/api/admin/reports/investors/export.csv').expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    const line = csv.text.split('\r\n').find((l: string) => l.includes(e.title))!;
    expect(line.startsWith(`"'=HYPERLINK(""x"") ${RUN}"`)).toBe(true);

    const actions = (await prisma.auditEvent.findMany({ where: { actor: `user:${admin.user.id}` } })).map((a: any) => a.action).sort();
    expect(actions).toEqual(['report.investors.detail', 'report.investors.export', 'report.investors.view']);
  });
});
