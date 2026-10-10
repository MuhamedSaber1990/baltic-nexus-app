import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
type P = Awaited<ReturnType<typeof persona>>;
let gvOrg: any, ilOrg: any, kaunasOrg: any;
let lead: P, member: P, partner: P, regional: P, itAdmin: P, platformAdmin: P, outsider: P;

let n = 0;
async function govOrg(name: string) {
  return prisma.organization.create({ data: { slug: `govdata-${RUN}-${n++}`, name: `${name} ${RUN}`, kind: 'GOVERNMENT_AGENCY', createdById: 'test' } });
}
async function staff(name: string, level: string, orgId: string, extra: Record<string, unknown> = {}) {
  const p = await persona(app, prisma, name, extra);
  await prisma.govAccess.create({ data: { userId: p.user.id, level, orgId, grantedBy: 'test' } });
  return p;
}
const day = (n: number) => new Date(Date.UTC(2030, 0, 1 + n));
async function visit(orgIds: string[], extra: Record<string, unknown> = {}) {
  return prisma.visit.create({ data: { refNo: `T-${RUN}-${n++}`, company: `Govdata Co ${RUN} ${n}`, sector: 'FINTECH', startDate: day(0), endDate: day(1), createdById: 'test',
    institutions: { create: orgIds.map((orgId) => ({ orgId })) }, ...extra } });
}

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  gvOrg = await govOrg('Go Vilnius test');
  ilOrg = await govOrg('Partner agency test');
  kaunasOrg = await govOrg('Regional agency test');
  lead = await staff('gd-lead', 'LEAD', gvOrg.id);
  member = await staff('gd-member', 'MEMBER', gvOrg.id);
  partner = await staff('gd-partner', 'PARTNER', ilOrg.id);
  regional = await staff('gd-regional', 'REGIONAL', kaunasOrg.id);
  itAdmin = await staff('gd-it', 'IT_ADMIN', gvOrg.id);
  platformAdmin = await persona(app, prisma, 'gd-platform', { platformRole: 'ADMIN' });
  outsider = await persona(app, prisma, 'gd-outsider');
});
afterAll(async () => { await app?.close(); });

const tpl = (over: Record<string, unknown> = {}) => ({ name: `Template ${RUN}`, sector: 'VC',
  days: [{ day: 2, items: [{ startTime: '14:00', title: 'Pitch session', kind: 'MEETING' }] }, { day: 1, items: [{ startTime: '11:00', title: 'Tech park', kind: 'ACTIVITY', owner: 'Go Vilnius' }, { startTime: '09:00', title: 'Welcome', kind: 'MEETING' }] }],
  ...over });

describe('Permissions', () => {
  it('keeps people without a level out, and partners and regional agencies to their part', async () => {
    expect((await outsider.agent.get('/api/govilnius/templates')).status).toBe(403);
    await partner.agent.get('/api/govilnius/templates').expect(200);
    expect((await partner.agent.post('/api/govilnius/templates').send(tpl())).status).toBe(403);
    expect((await partner.agent.get('/api/govilnius/users')).status).toBe(403);
    expect((await partner.agent.post('/api/govilnius/users').send({ email: outsider.user.email, level: 'MEMBER', orgId: ilOrg.id })).status).toBe(403);
    expect((await member.agent.get('/api/govilnius/users')).status).toBe(403);
    expect((await partner.agent.post('/api/govilnius/rfis').send({ company: 'X', sector: 'VC' })).status).toBe(403);

    const issue = (await regional.agent.post('/api/govilnius/issues').send({ title: `Stale salary data ${RUN}`, area: 'Talent' }).expect(201)).body;
    expect(issue).toMatchObject({ status: 'NEW', reportedById: regional.user.id });
    expect((await regional.agent.patch(`/api/govilnius/issues/${issue.id}`).send({ status: 'RESOLVED' })).status).toBe(403);
    expect((await regional.agent.get('/api/govilnius/feedback')).status).toBe(403);
    await member.agent.patch(`/api/govilnius/issues/${issue.id}`).send({ status: 'IN_PROGRESS' }).expect(200);
    expect((await member.agent.patch(`/api/govilnius/issues/${issue.id}`).send({ status: 'DONE' })).status).toBe(400);
  });

  it('builds the role matrix from the permission table', async () => {
    const { levels } = (await regional.agent.get('/api/govilnius/roles').expect(200)).body;
    const by = Object.fromEntries(levels.map((l: any) => [l.level, l]));
    expect(by.LEAD).toMatchObject({ view: 'yes', edit: 'yes', approve: 'yes', admin: 'yes' });
    expect(by.PARTNER).toMatchObject({ view: 'partial', edit: 'partial', approve: 'no', admin: 'no' });
    expect(by.REGIONAL).toMatchObject({ view: 'partial', edit: 'no', approve: 'no', admin: 'no' });
    expect(by.IT_ADMIN).toMatchObject({ approve: 'no', admin: 'yes' });
  });
});

describe('Agenda templates', () => {
  it('validates days strictly and keeps days and items in order', async () => {
    const bad = [
      tpl({ days: [] }),
      tpl({ days: [{ day: 1, items: [{ startTime: '9:00', title: 'Welcome', kind: 'MEETING' }] }] }),
      tpl({ days: [{ day: 1, items: [{ startTime: '09:00', title: 'Welcome', kind: 'PARTY' }] }] }),
      tpl({ days: [{ day: 1, items: [{ startTime: '09:00', title: 'Welcome', kind: 'MEETING', extra: 1 }] }] }),
      tpl({ days: [{ day: 1, items: [] }] }),
      tpl({ days: [{ day: 1, items: [{ startTime: '09:00', title: 'A', kind: 'MEETING' }] }, { day: 1, items: [{ startTime: '10:00', title: 'B', kind: 'MEETING' }] }] }),
      tpl({ sector: 'SPACE' }),
    ];
    for (const body of bad) expect((await member.agent.post('/api/govilnius/templates').send(body)).status).toBe(400);

    const t = (await member.agent.post('/api/govilnius/templates').send(tpl()).expect(201)).body;
    expect(t.days.map((d: any) => d.day)).toEqual([1, 2]);
    expect(t.days[0].items.map((i: any) => i.startTime)).toEqual(['09:00', '11:00']);
    expect((await partner.agent.get('/api/govilnius/templates?sector=VC').expect(200)).body.some((x: any) => x.id === t.id)).toBe(true);
    expect((await partner.agent.delete(`/api/govilnius/templates/${t.id}`)).status).toBe(403);
    await member.agent.patch(`/api/govilnius/templates/${t.id}`).send({ name: `Renamed ${RUN}` }).expect(200);
    expect((await member.agent.patch(`/api/govilnius/templates/${t.id}`).send({ days: [{ day: 1, items: [{ startTime: '25:00', title: 'X', kind: 'MEETING' }] }] })).status).toBe(400);
    await member.agent.delete(`/api/govilnius/templates/${t.id}`).expect(200);
    expect((await member.agent.get(`/api/govilnius/templates/${t.id}`)).status).toBe(404);
  });
});

describe('RFI archive', () => {
  it('numbers RFIs per year, searches them and shows linked visits within the viewer\'s scope', async () => {
    const a = (await member.agent.post('/api/govilnius/rfis').send({ company: `Numbering Co ${RUN}`, contact: 'J. Doe', sector: 'GBS', receivedAt: '2091-03-01' }).expect(201)).body;
    const b = (await member.agent.post('/api/govilnius/rfis').send({ company: `Second Co ${RUN}`, sector: 'GBS', receivedAt: '2091-05-01' }).expect(201)).body;
    expect(a.refNo).toMatch(/^RFI-2091-\d{3}$/);
    expect(Number(b.refNo.slice(9))).toBe(Number(a.refNo.slice(9)) + 1);
    const manual = `RFI-MANUAL-${RUN.toUpperCase()}`;
    await member.agent.post('/api/govilnius/rfis').send({ refNo: manual, company: `Manual ${RUN}`, sector: 'VC' }).expect(201);
    expect((await member.agent.post('/api/govilnius/rfis').send({ refNo: manual, company: 'Again', sector: 'VC' })).status).toBe(409);

    const mine = await visit([gvOrg.id], { rfiId: a.id });
    const shared = await visit([gvOrg.id, ilOrg.id], { rfiId: a.id });
    const seen = (await member.agent.get(`/api/govilnius/rfis/${a.id}`).expect(200)).body;
    expect(seen.visits.map((v: any) => v.id).sort()).toEqual([mine.id, shared.id].sort());
    const partnerView = (await partner.agent.get(`/api/govilnius/rfis/${a.id}`).expect(200)).body;
    expect(partnerView.visits.map((v: any) => v.id)).toEqual([shared.id]);

    const found = (await partner.agent.get(`/api/govilnius/rfis?q=numbering co ${RUN}`).expect(200)).body;
    expect(found.map((r: any) => r.id)).toEqual([a.id]);
    expect(found[0]._count.visits).toBe(2);
    expect((await partner.agent.get(`/api/govilnius/rfis?q=${RUN}&status=ANSWERED`).expect(200)).body).toEqual([]);

    await member.agent.post(`/api/govilnius/rfis/${a.id}/answer`).send({ answer: 'Salary ranges attached' }).expect(201);
    expect((await partner.agent.get(`/api/govilnius/rfis?q=${RUN}&status=ANSWERED&sector=GBS`).expect(200)).body.map((r: any) => r.id)).toEqual([a.id]);
    await member.agent.post(`/api/govilnius/rfis/${a.id}/close`).expect(201);
    expect((await member.agent.post(`/api/govilnius/rfis/${a.id}/answer`).send({ answer: 'More' })).status).toBe(400);
  });
});

describe('Data Hub', () => {
  it('keeps completeness between 0 and 100 and manages gaps', async () => {
    expect((await member.agent.post('/api/govilnius/datahub/sections').send({ title: 'Talent', completeness: 101 })).status).toBe(400);
    const s = (await member.agent.post('/api/govilnius/datahub/sections').send({ title: `Talent ${RUN}`, scope: 'Public', completeness: 40 }).expect(201)).body;
    await member.agent.patch(`/api/govilnius/datahub/sections/${s.id}`).send({ completeness: 65 }).expect(200);
    const g = (await member.agent.post('/api/govilnius/datahub/gaps').send({ need: `Salary ranges ${RUN}`, coverage: 'PARTIAL', priority: 'High' }).expect(201)).body;
    expect((await partner.agent.patch(`/api/govilnius/datahub/gaps/${g.id}`).send({ coverage: 'YES' })).status).toBe(403);
    const hub = (await partner.agent.get('/api/govilnius/datahub').expect(200)).body;
    expect(hub.sections.find((x: any) => x.id === s.id).completeness).toBe(65);
    expect(hub.gaps.find((x: any) => x.id === g.id).coverage).toBe('PARTIAL');
    await member.agent.delete(`/api/govilnius/datahub/gaps/${g.id}`).expect(200);
    await member.agent.delete(`/api/govilnius/datahub/sections/${s.id}`).expect(200);
    expect((await member.agent.delete(`/api/govilnius/datahub/sections/${s.id}`)).status).toBe(404);
  });
});

describe('Feedback', () => {
  it('computes NPS and the response rate from survey answers', async () => {
    const { npsOf } = await import('../dist/govilnius/data.controller.js');
    expect(npsOf([])).toBeNull();
    expect(npsOf([10, 9, 8, 7])).toBe(50);
    expect(npsOf([10, 9, 7, 3])).toBe(25);
    expect(npsOf([0, 6])).toBe(-100);

    const v = await visit([gvOrg.id, ilOrg.id], { status: 'COMPLETED' });
    const scores = [10, 9, 7, 3, null];
    for (const [i, nps] of scores.entries()) {
      const d = await prisma.visitDelegate.create({ data: { visitId: v.id, name: `Delegate ${i}`, organization: 'Delegation' } });
      await prisma.visitSurvey.create({ data: { visitId: v.id, delegateId: d.id, tokenHash: `govdata-${RUN}-${i}`, expiresAt: day(40), nps,
        comment: i === 0 ? `Great visit ${RUN}` : null, respondedAt: nps == null ? null : new Date() } });
    }
    const f = (await lead.agent.get('/api/govilnius/feedback').expect(200)).body;
    expect(f.visits.find((x: any) => x.id === v.id)).toMatchObject({ sent: 5, answered: 4, nps: 25, company: v.company });
    expect(f.comments.find((c: any) => c.comment === `Great visit ${RUN}`)).toMatchObject({ company: v.company, nps: 10, author: 'Delegate 0 · Delegation' });
    expect(f.answered).toBeLessThanOrEqual(f.sent);
    expect(typeof f.nps).toBe('number');

    // A partner sees only visits of their own institution.
    const other = await visit([gvOrg.id], { status: 'COMPLETED' });
    await prisma.visitSurvey.create({ data: { visitId: other.id, tokenHash: `govdata-${RUN}-other`, expiresAt: day(40), nps: 0, respondedAt: new Date() } });
    const pf = (await partner.agent.get('/api/govilnius/feedback').expect(200)).body;
    expect(pf.visits.some((x: any) => x.id === v.id)).toBe(true);
    expect(pf.visits.some((x: any) => x.id === other.id)).toBe(false);
  });

  it('records institution feedback for the author\'s own institution', async () => {
    const v = await visit([gvOrg.id, ilOrg.id]);
    const f = (await partner.agent.post('/api/govilnius/feedback/institution').send({ note: `Shared agenda saves time ${RUN}`, visitId: v.id }).expect(201)).body;
    expect(f.orgId).toBe(ilOrg.id);
    const hidden = await visit([gvOrg.id]);
    expect((await partner.agent.post('/api/govilnius/feedback/institution').send({ note: 'Not my visit', visitId: hidden.id })).status).toBe(404);
    expect((await platformAdmin.agent.post('/api/govilnius/feedback/institution').send({ note: 'No institution given' })).status).toBe(400);
    const list = (await lead.agent.get('/api/govilnius/feedback').expect(200)).body.institutions;
    expect(list.find((x: any) => x.id === f.id)).toMatchObject({ org: { id: ilOrg.id }, author: partner.user.displayName, visit: { id: v.id } });
  });
});

describe('Staff levels', () => {
  it('grants, changes and removes levels within the rules', async () => {
    const a = await persona(app, prisma, 'gd-new-a');
    const b = await persona(app, prisma, 'gd-new-b');
    const c = await persona(app, prisma, 'gd-new-c');
    expect((await itAdmin.agent.post('/api/govilnius/users').send({ email: a.user.email, level: 'LEAD', orgId: gvOrg.id })).status).toBe(403);
    expect((await itAdmin.agent.post('/api/govilnius/users').send({ email: `nobody-${RUN}@test.local`, level: 'MEMBER', orgId: gvOrg.id })).status).toBe(404);
    const business = await prisma.organization.create({ data: { slug: `govdata-biz-${RUN}`, name: 'A business', kind: 'BUSINESS', createdById: 'test' } });
    expect((await itAdmin.agent.post('/api/govilnius/users').send({ email: a.user.email, level: 'MEMBER', orgId: business.id })).status).toBe(400);
    await itAdmin.agent.post('/api/govilnius/users').send({ email: a.user.email, level: 'MEMBER', orgId: gvOrg.id }).expect(201);
    expect((await itAdmin.agent.post('/api/govilnius/users').send({ email: a.user.email, level: 'PARTNER', orgId: ilOrg.id })).status).toBe(409);
    expect((await itAdmin.agent.patch(`/api/govilnius/users/${a.user.id}`).send({ level: 'LEAD' })).status).toBe(403);
    await itAdmin.agent.patch(`/api/govilnius/users/${a.user.id}`).send({ level: 'PARTNER', orgId: ilOrg.id }).expect(200);

    await lead.agent.post('/api/govilnius/users').send({ email: b.user.email, level: 'LEAD', orgId: gvOrg.id }).expect(201);
    await platformAdmin.agent.post('/api/govilnius/users').send({ email: c.user.email, level: 'LEAD', orgId: gvOrg.id }).expect(201);
    expect((await itAdmin.agent.delete(`/api/govilnius/users/${b.user.id}`)).status).toBe(403);

    for (const p of [lead, itAdmin]) expect((await p.agent.delete(`/api/govilnius/users/${p.user.id}`)).status).toBe(403);
    expect((await itAdmin.agent.patch(`/api/govilnius/users/${itAdmin.user.id}`).send({ level: 'MEMBER' })).status).toBe(403);
    expect((await platformAdmin.agent.delete(`/api/govilnius/users/${platformAdmin.user.id}`)).status).toBe(403);

    const list = (await lead.agent.get('/api/govilnius/users').expect(200)).body;
    expect(list.find((x: any) => x.userId === a.user.id)).toMatchObject({ level: 'PARTNER', institution: { id: ilOrg.id }, email: a.user.email });
    await lead.agent.delete(`/api/govilnius/users/${b.user.id}`).expect(200);
    expect(await prisma.govAccess.findUnique({ where: { userId: b.user.id } })).toBeNull();
    // The new level applies on the next request.
    expect((await a.agent.get('/api/govilnius/templates')).status).toBe(200);
    expect((await a.agent.get('/api/govilnius/users')).status).toBe(403);
  });

  it('adds institutions with a generated address and lists them', async () => {
    const name = `Šiaulių agentūra ${RUN}`;
    expect((await member.agent.post('/api/govilnius/institutions').send({ name })).status).toBe(403);
    const o = (await itAdmin.agent.post('/api/govilnius/institutions').send({ name }).expect(201)).body;
    expect(o.slug).toBe(`siauliu-agentura-${RUN}`);
    const again = (await itAdmin.agent.post('/api/govilnius/institutions').send({ name }).expect(201)).body;
    expect(again.slug).toBe(`siauliu-agentura-${RUN}-2`);
    const list = (await regional.agent.get('/api/govilnius/institutions').expect(200)).body;
    expect(list.some((x: any) => x.id === o.id)).toBe(true);
    expect(list.every((x: any) => x.id !== undefined)).toBe(true);
  });

  it('shows only visit manager actions in the audit log, with names', async () => {
    await prisma.auditEvent.create({ data: { actor: `user:${lead.user.id}`, action: 'idea.create', recordType: 'Idea', recordId: `x-${RUN}` } });
    await lead.agent.post('/api/govilnius/issues').send({ title: `Audit check ${RUN}`, area: 'Test' }).expect(201);
    expect((await partner.agent.get('/api/govilnius/audit')).status).toBe(403);
    const log = (await lead.agent.get('/api/govilnius/audit').expect(200)).body;
    expect(log.length).toBeLessThanOrEqual(200);
    expect(log.every((r: any) => r.action.startsWith('gov.'))).toBe(true);
    expect(log.find((r: any) => r.action === 'gov.issue.create' && r.context?.title === `Audit check ${RUN}`)).toMatchObject({ actor: lead.user.displayName });
  });
});

describe('Sample data', () => {
  class Rollback extends Error {}

  it('creates the sample data and removes only sample rows', async () => {
    const { seedGovilnius, removeGovilniusSample, SAMPLE_INSTITUTIONS } = await import('../dist/seed/seed-govilnius.js');
    // Everything runs in a transaction that is rolled back, so other tests never see the sample rows.
    await expect(prisma.$transaction(async (tx: any) => {
      const made = await seedGovilnius(tx);
      expect(made.visits).toBe(9);
      const visits = await tx.visit.findMany({ where: { isSample: true }, include: { _count: { select: { items: true, delegates: true, statusEvents: true } } } });
      expect(visits).toHaveLength(9);
      expect(new Set(visits.map((v: any) => v.status))).toEqual(new Set(['IN_PROGRESS', 'PLANNED', 'AWAITING_FEEDBACK', 'COMPLETED']));
      expect(visits.every((v: any) => v._count.items >= 8 && v._count.delegates >= 1 && v._count.statusEvents >= 2)).toBe(true);
      expect(await tx.visitSurvey.count({ where: { visit: { isSample: true }, respondedAt: { not: null } } })).toBeGreaterThan(0);
      expect(await tx.agendaTemplate.count({ where: { isSample: true } })).toBe(4);
      // Running again replaces instead of duplicating.
      await seedGovilnius(tx);
      expect(await tx.visit.count({ where: { isSample: true } })).toBe(9);
      expect(await tx.organization.count({ where: { slug: { in: SAMPLE_INSTITUTIONS.map((i: any) => i.slug) } } })).toBe(5);

      const realVisit = await tx.visit.create({ data: { refNo: `REAL-${RUN}`, company: 'Real Co', sector: 'GBS', startDate: day(0), endDate: day(1), createdById: 'test' } });
      const realGap = await tx.dataGap.create({ data: { need: 'Real need', coverage: 'NO', priority: 'High' } });
      const realIssue = await tx.dataIssue.create({ data: { title: 'Real issue', area: 'X' } });
      const realTemplate = await tx.agendaTemplate.create({ data: { name: 'Real template', sector: 'VC', days: [] } });
      const otherSampleOrg = await tx.organization.create({ data: { slug: `other-sample-${RUN}`, name: 'Other sample', kind: 'GOVERNMENT_AGENCY', createdById: 'test', isSample: true } });

      const removed = await removeGovilniusSample(tx, { institutions: true });
      expect(removed).toMatchObject({ visits: 9, templates: 4 });
      for (const m of ['visit', 'rfi', 'agendaTemplate', 'dataHubSection', 'dataGap', 'dataIssue', 'institutionFeedback']) {
        expect(await tx[m].count({ where: { isSample: true } })).toBe(0);
      }
      expect(await tx.organization.count({ where: { slug: { in: SAMPLE_INSTITUTIONS.map((i: any) => i.slug) }, isSample: true } })).toBe(0);
      expect(await tx.visit.findUnique({ where: { id: realVisit.id } })).not.toBeNull();
      expect(await tx.dataGap.findUnique({ where: { id: realGap.id } })).not.toBeNull();
      expect(await tx.dataIssue.findUnique({ where: { id: realIssue.id } })).not.toBeNull();
      expect(await tx.agendaTemplate.findUnique({ where: { id: realTemplate.id } })).not.toBeNull();
      expect(await tx.organization.findUnique({ where: { id: otherSampleOrg.id } })).not.toBeNull();
      throw new Rollback();
    }, { timeout: 60_000, maxWait: 10_000 })).rejects.toBeInstanceOf(Rollback);
    expect(await prisma.visit.count({ where: { refNo: `REAL-${RUN}` } })).toBe(0);
  });
});
