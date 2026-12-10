import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
const anon = () => request(app.getHttpServer());
type Agent = Awaited<ReturnType<typeof persona>>['agent'];

let gv: { id: string };
let orgA: { id: string }; let orgB: { id: string }; let orgR: { id: string };
let lead: Agent; let member: Agent; let partner: Agent; let regional: Agent;
let partnerId: string;

async function agency(slug: string, name: string, createdById: string) {
  return prisma.organization.upsert({ where: { slug }, update: {}, create: { slug, name, kind: 'GOVERNMENT_AGENCY', createdById } });
}
async function staff(name: string, level: string, orgId: string) {
  const p = await persona(app, prisma, name);
  await prisma.govAccess.upsert({ where: { userId: p.user.id }, update: { level, orgId }, create: { userId: p.user.id, level, orgId, grantedBy: 'test' } });
  return p;
}
async function newVisit(institutionIds: string[], extra: Record<string, unknown> = {}) {
  const res = await lead.post('/api/govilnius/visits').send({ company: `Visitor ${RUN} ${Math.random().toString(36).slice(2, 7)}`, sector: 'FINTECH', startDate: '2026-11-02', endDate: '2026-11-04',
    location: 'Vilnius City Hall', institutionIds, ...extra });
  expect(res.status).toBe(201);
  return res.body;
}
const binary = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
});
afterAll(async () => { await app?.close(); });

describe('Go Vilnius visits', () => {
  it('sets up institutions and staff', async () => {
    const owner = await persona(app, prisma, 'gv-owner');
    gv = await agency('visit-host', 'Visit host (test)', owner.user.id);
    await prisma.organization.update({ where: { id: gv.id }, data: { city: 'Vilnius' } }); // the host's city goes into the visitor emails
    orgA = await agency(`partner-a-${RUN}`, `Partner A ${RUN}`, owner.user.id);
    orgB = await agency(`partner-b-${RUN}`, `Partner B ${RUN}`, owner.user.id);
    orgR = await agency(`regional-${RUN}`, `Regional ${RUN}`, owner.user.id);
    lead = (await staff('gv-lead', 'LEAD', gv.id)).agent;
    member = (await staff('gv-member', 'MEMBER', gv.id)).agent;
    const p = await staff('gv-partner', 'PARTNER', orgA.id);
    partner = p.agent; partnerId = p.user.id;
    regional = (await staff('gv-regional', 'REGIONAL', orgR.id)).agent;
  });

  it('shows partners only the visits of their institution', async () => {
    const mine = await newVisit([orgA.id, orgR.id]);
    const other = await newVisit([orgB.id]);
    expect(mine.refNo).toMatch(/^GV-2026-\d{3,}$/);
    expect(mine.institutions.map((i: any) => i.orgId)).toContain(gv.id);
    await lead.post(`/api/govilnius/visits/${mine.id}/items`).send({ date: '2026-11-02', title: 'Briefing', internalNote: 'Budget is tight' }).expect(201);
    await lead.post(`/api/govilnius/visits/${mine.id}/costs`).send({ category: 'MEALS', description: 'Dinner', amountEur: 300 }).expect(201);

    const list = (await partner.get('/api/govilnius/visits').expect(200)).body.map((v: any) => v.id);
    expect(list).toContain(mine.id);
    expect(list).not.toContain(other.id);
    expect((await partner.get(`/api/govilnius/visits/${other.id}`)).status).toBe(404);
    const seen = (await partner.get(`/api/govilnius/visits/${mine.id}`).expect(200)).body;
    expect(seen.internal).toBeNull();
    expect(seen.items[0].internalNote).toBeNull();
    expect(JSON.stringify(seen)).not.toContain('Budget is tight');
    const staffView = (await member.get(`/api/govilnius/visits/${mine.id}`).expect(200)).body;
    expect(staffView.internal.costTotals).toMatchObject({ total: 300, byCategory: { MEALS: 300 } });
    expect((await partner.post(`/api/govilnius/visits/${mine.id}/costs`).send({ category: 'MEALS', description: 'x', amountEur: 1 })).status).toBe(403);
  });

  it('lets regional agencies confirm only their own institution', async () => {
    const v = await newVisit([orgA.id, orgR.id]);
    await regional.post(`/api/govilnius/visits/${v.id}/institutions/${orgR.id}/confirm`).expect(201);
    expect((await regional.post(`/api/govilnius/visits/${v.id}/institutions/${orgA.id}/confirm`)).status).toBe(403);
    expect((await regional.post(`/api/govilnius/visits/${v.id}/items`).send({ date: '2026-11-02', title: 'x' })).status).toBe(403);
    expect((await regional.patch(`/api/govilnius/visits/${v.id}`).send({ location: 'Elsewhere' })).status).toBe(403);
    const seen = (await regional.get(`/api/govilnius/visits/${v.id}`).expect(200)).body;
    expect(seen.documents).toBeNull();
    expect(seen.institutions.find((i: any) => i.orgId === orgR.id).confirmedAt).toBeTruthy();
  });

  it('lets only the Lead approve proposals, and approving adds the item', async () => {
    const v = await newVisit([orgA.id]);
    const p = (await partner.post(`/api/govilnius/visits/${v.id}/proposals`).send({ date: '2026-11-03', startTime: '10:00', title: 'Partner tour' }).expect(201)).body;
    expect((await member.post(`/api/govilnius/visits/${v.id}/proposals/${p.id}/approve`)).status).toBe(403);
    expect((await partner.post(`/api/govilnius/visits/${v.id}/proposals/${p.id}/approve`)).status).toBe(403);
    const r = (await lead.post(`/api/govilnius/visits/${v.id}/proposals/${p.id}/approve`).expect(201)).body;
    const item = await prisma.agendaItem.findUniqueOrThrow({ where: { id: r.itemId } });
    expect(item).toMatchObject({ visitId: v.id, title: 'Partner tour', startTime: '10:00', ownerOrgId: orgA.id });
    expect(item.date.toISOString().slice(0, 10)).toBe('2026-11-03');
    expect((await lead.post(`/api/govilnius/visits/${v.id}/proposals/${p.id}/reject`)).status).toBe(400);
  });

  it('clears the other institutions\' confirmations when the dates change', async () => {
    const v = await newVisit([orgA.id, orgR.id]);
    for (const o of [gv.id, orgA.id, orgR.id]) await lead.post(`/api/govilnius/visits/${v.id}/institutions/${o}/confirm`).expect(201);
    const after = (await partner.patch(`/api/govilnius/visits/${v.id}`).send({ startDate: '2026-11-03', endDate: '2026-11-05' }).expect(200)).body;
    const confirmed = Object.fromEntries(after.institutions.map((i: any) => [i.orgId, !!i.confirmedAt]));
    expect(confirmed).toEqual({ [gv.id]: false, [orgA.id]: true, [orgR.id]: false });
    expect((await partner.patch(`/api/govilnius/visits/${v.id}`).send({ company: 'Renamed' })).status).toBe(403);
    expect((await lead.delete(`/api/govilnius/visits/${v.id}/institutions/${gv.id}`)).status).toBe(400);
  });

  it('creates agenda items from a template on consecutive dates', async () => {
    const t = await prisma.agendaTemplate.create({ data: { name: `Template ${RUN}`, sector: 'FINTECH', days: [
      { day: 1, items: [{ startTime: '09:00', title: 'Welcome breakfast', kind: 'MEAL' }] },
      { day: 2, items: [{ startTime: '14:00', title: 'Site tour', kind: 'ACTIVITY' }, { title: 'Dinner', kind: 'MEAL' }] },
    ] } });
    const v = await newVisit([], { templateId: t.id, startDate: '2026-12-30', endDate: '2027-01-01' });
    expect(v.refNo).toMatch(/^GV-2026-/);
    const dates = v.items.map((i: any) => [i.title, i.date]);
    expect(dates).toEqual(expect.arrayContaining([['Welcome breakfast', '2026-12-30'], ['Site tour', '2026-12-31'], ['Dinner', '2026-12-31']]));
    const dinner = v.items.find((i: any) => i.title === 'Dinner');
    expect((await lead.post(`/api/govilnius/visits/${v.id}/items/${dinner.id}/booking`).send({ status: 'CONFIRMED' })).status).toBe(400);
    await lead.post(`/api/govilnius/visits/${v.id}/items/${dinner.id}/booking`).send({ status: 'REQUESTED' }).expect(201);
    await lead.post(`/api/govilnius/visits/${v.id}/items/${dinner.id}/booking`).send({ status: 'CONFIRMED' }).expect(201);
  });

  it('shares the agenda by link with visible items only, rotates the link and makes a PDF', async () => {
    // Dates near today: the personal calendar feed only covers the last 30 days and the next year.
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
    const [d1, d2, d3] = [day(7), day(8), day(9)];
    const delegate = await persona(app, prisma, 'gv-delegate', { locale: 'lt' });
    const v = await newVisit([orgA.id], { delegates: [{ name: 'Ona Delegatė', email: delegate.user.email, title: 'CEO' }, { name: 'Guest Visitor', email: `guest-${RUN}@test.local` }], startDate: d1, endDate: d3 });
    expect(v.delegates.find((d: any) => d.name === 'Ona Delegatė').registered).toBe(true);
    await lead.post(`/api/govilnius/visits/${v.id}/items`).send({ date: d1, startTime: '10:00', title: 'Meeting at Šiaulių bankas', internalNote: 'SECRET-NOTE', linkedOrgId: orgA.id }).expect(201);
    await lead.post(`/api/govilnius/visits/${v.id}/items`).send({ date: d1, startTime: '12:00', title: 'Hidden prep', vipVisible: false }).expect(201);
    await lead.post(`/api/govilnius/visits/${v.id}/items`).send({ date: d2, kind: 'FLIGHT', title: 'Flight home', details: { airline: 'airBaltic', flightNo: 'BT 342', secret: 'x' } }).expect(201);
    await lead.post(`/api/govilnius/visits/${v.id}/costs`).send({ category: 'HOTEL', description: 'SECRET-COST', amountEur: 900 }).expect(201);
    await lead.post(`/api/govilnius/visits/${v.id}/tasks`).send({ title: 'SECRET-TASK' }).expect(201);
    await partner.post(`/api/govilnius/visits/${v.id}/proposals`).send({ date: d2, title: 'SECRET-PROPOSAL' }).expect(201);

    expect((await anon().get('/api/vip/not-a-real-token')).status).toBe(404);
    expect((await delegate.agent.get('/api/me/visits').expect(200)).body.map((x: any) => x.id)).not.toContain(v.id);
    expect((await member.post(`/api/govilnius/visits/${v.id}/share`)).status).toBe(403);
    const first = (await lead.post(`/api/govilnius/visits/${v.id}/share`).expect(201)).body;
    expect(first.sentTo).toBe(2);
    const token1 = first.link.split('/v/')[1];
    const shareMail = await prisma.emailNotification.findFirstOrThrow({ where: { recipient: delegate.user.email, type: 'gov.visit.share' }, orderBy: { createdAt: 'desc' } });
    expect(shareMail.bodyText).toContain(first.link);
    expect(shareMail.subject).toBe('Jūsų vizito į Vilnių darbotvarkė');

    const view = (await anon().get(`/api/vip/${token1}`).expect(200)).body;
    const json = JSON.stringify(view);
    for (const secret of ['SECRET-NOTE', 'SECRET-COST', 'SECRET-TASK', 'SECRET-PROPOSAL', 'Hidden prep', 'internalNote']) expect(json).not.toContain(secret);
    expect(view.days.map((d: any) => d.date)).toEqual([d1, d2]);
    expect(view.days[0].items[0]).toMatchObject({ title: 'Meeting at Šiaulių bankas', org: { id: orgA.id, category: 'GOVERNMENT_AGENCY', trustTier: 'UNRATED' } });
    expect(view.days[1].items[0].details).toEqual({ airline: 'airBaltic', flightNo: 'BT 342' });
    expect(view.delegates.map((d: any) => d.name)).toEqual(['Ona Delegatė', 'Guest Visitor']);
    expect(json).not.toContain('@test.local');

    const pdf = await anon().get(`/api/vip/${token1}/pdf?lang=lt`).buffer(true).parse(binary).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect((pdf.body as Buffer).length).toBeGreaterThan(5000);

    // The same link gives a calendar: timed visible items only, in Vilnius time.
    const cal = await anon().get(`/api/vip/${token1}/agenda.ics`).expect(200);
    expect(cal.headers['content-type']).toContain('text/calendar');
    expect(cal.text).toContain('SUMMARY:Meeting at Šiaulių bankas');
    // 10:00 in Vilnius is 08:00 UTC in winter and 07:00 UTC in summer.
    expect(cal.text).toMatch(new RegExp(`DTSTART:${d1.replaceAll('-', '')}T0[78]0000Z`));
    expect(cal.text).toMatch(new RegExp(`DTEND:${d1.replaceAll('-', '')}T0[89]0000Z`));
    expect(cal.text.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    for (const secret of ['SECRET', 'Hidden prep', 'Flight home', '@test.local']) expect(cal.text).not.toContain(secret);

    const second = (await lead.post(`/api/govilnius/visits/${v.id}/share`).expect(201)).body;
    expect(second.link).not.toBe(first.link);
    expect((await anon().get(`/api/vip/${token1}`)).status).toBe(404);
    expect((await anon().get(`/api/vip/${token1}/agenda.ics`)).status).toBe(404);
    await anon().get(`/api/vip/${second.link.split('/v/')[1]}`).expect(200);

    // The signed-in delegate sees the visit, and its timed items appear in their calendar feed.
    expect((await delegate.agent.get('/api/me/visits').expect(200)).body.map((x: any) => x.id)).toContain(v.id);
    expect((await delegate.agent.get(`/api/me/visits/${v.id}`).expect(200)).body.days[0].items[0].title).toBe('Meeting at Šiaulių bankas');
    expect((await partner.get(`/api/me/visits/${v.id}`)).status).toBe(404);
    const feed = (await delegate.agent.get('/api/calendar/feed-url').expect(200)).body.url as string;
    const ics = (await anon().get(new URL(feed).pathname).expect(200)).text;
    expect(ics).toContain('Meeting at Šiaulių bankas');
    expect(ics).not.toContain('Hidden prep');
  });

  it('sends visit emails, logs them and asks for feedback when the visit is completed', async () => {
    const v = await newVisit([orgA.id], { delegates: [{ name: 'Survey Person', email: `survey-${RUN}@test.local` }] });
    await lead.post(`/api/govilnius/visits/${v.id}/share`).expect(201);
    const d = v.delegates[0];
    expect((await partner.post(`/api/govilnius/visits/${v.id}/emails`).send({ template: 'reminder', recipients: [`d:${d.id}`] })).status).toBe(403);
    const sent = (await member.post(`/api/govilnius/visits/${v.id}/emails`).send({ template: 'agenda_update', recipients: [`d:${d.id}`, `u:${partnerId}`] }).expect(201)).body;
    expect(sent.sent).toBe(2);
    const log = await prisma.visitEmail.findUniqueOrThrow({ where: { id: sent.id } });
    expect(log.recipients).toHaveLength(2);
    const mails = await prisma.emailNotification.findMany({ where: { idempotencyKey: { startsWith: `visit-email:${sent.id}:` } } });
    expect(mails).toHaveLength(2);
    expect(mails.find((m: any) => m.recipient === `survey-${RUN}@test.local`).bodyText).toMatch(/\/v\/[\w-]{20,}/);
    expect((await member.post(`/api/govilnius/visits/${v.id}/emails`).send({ template: 'custom', recipients: [`d:${d.id}`] })).status).toBe(400);
    expect((await member.get(`/api/govilnius/visits/${v.id}`).expect(200)).body.internal.emails.length).toBeGreaterThanOrEqual(2);

    await member.post(`/api/govilnius/visits/${v.id}/status`).send({ status: 'COMPLETED' }).expect(201);
    // A completed visit is final: it cannot go back or be cancelled.
    expect((await member.post(`/api/govilnius/visits/${v.id}/status`).send({ status: 'PLANNED' })).status).toBe(400);
    expect((await member.post(`/api/govilnius/visits/${v.id}/status`).send({ status: 'CANCELLED' })).status).toBe(400);
    const survey = await prisma.visitSurvey.findFirstOrThrow({ where: { visitId: v.id } });
    const mail = await prisma.emailNotification.findUniqueOrThrow({ where: { idempotencyKey: `visit-survey:${survey.id}` } });
    const token = /\/v\/survey\/([\w-]+)/.exec(mail.bodyText)![1]!;
    expect((await anon().get(`/api/vip/survey/${token}`).expect(200)).body).toMatchObject({ company: v.company, answered: false });
    expect((await anon().post(`/api/vip/survey/${token}`).send({ nps: 11 })).status).toBe(400);
    await anon().post(`/api/vip/survey/${token}`).send({ nps: 10, comment: 'Great' }).expect(201);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: v.id } })).npsScore).toBe(100);
    await anon().post(`/api/vip/survey/${token}`).send({ nps: 5 }).expect(201);
    expect((await prisma.visit.findUniqueOrThrow({ where: { id: v.id } })).npsScore).toBe(-100);
    const events = (await lead.get(`/api/govilnius/visits/${v.id}`).expect(200)).body.statusEvents.map((s: any) => s.status);
    expect(events).toEqual(['PLANNED', 'COMPLETED']);
  });

  it('gives overview counts and refuses people without a level', async () => {
    const o = (await lead.get('/api/govilnius/overview').expect(200)).body;
    expect(o.counts.upcoming).toBeGreaterThan(0);
    const nobody = await persona(app, prisma, 'gv-nobody');
    expect((await nobody.agent.get('/api/govilnius/visits')).status).toBe(403);
    expect((await anon().get('/api/govilnius/visits')).status).toBe(401);
  });
});
