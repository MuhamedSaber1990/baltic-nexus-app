import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;

beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
let k = 0;
const email = (extra: Record<string, unknown>) => prisma.emailNotification.create({ data: { idempotencyKey: `ops-test:${RUN}:${k++}`, type: 'event.invite', recipient: `ops-test-${RUN}@test.local`, subject: 's', bodyText: 'text', ...extra } });

describe('Retention', () => {
  it('removes or blanks only what is past its period', async () => {
    const { RetentionService } = await import('../dist/ops/retention.js');
    const u = (await persona(app, prisma, 'ret-user')).user;
    const v = (await persona(app, prisma, 'ret-other')).user;
    const oldCode = await prisma.otpCode.create({ data: { email: `ret-${RUN}@test.local`, purpose: 'SIGN_IN', codeHash: 'x', expiresAt: ago(2), createdAt: ago(2) } });
    const freshCode = await prisma.otpCode.create({ data: { email: `ret-${RUN}@test.local`, purpose: 'SIGN_IN', codeHash: 'y', expiresAt: new Date(Date.now() + 600_000) } });
    const expired = await prisma.session.create({ data: { userId: u.id, tokenHash: `ret-exp-${RUN}`, expiresAt: ago(1) } });
    const live = await prisma.session.create({ data: { userId: u.id, tokenHash: `ret-live-${RUN}`, expiresAt: new Date(Date.now() + 86_400_000) } });
    const oldAi = await prisma.aiOpinion.create({ data: { kind: 'test', inputHash: `ret-old-${RUN}`, model: 'm', output: {}, latencyMs: 1, createdAt: ago(91) } });
    const newAi = await prisma.aiOpinion.create({ data: { kind: 'test', inputHash: `ret-new-${RUN}`, model: 'm', output: {}, latencyMs: 1 } });
    const monthOld = await email({ status: 'SENT', createdAt: ago(31), sentAt: ago(31) });
    const halfYearOld = await email({ status: 'SENT', createdAt: ago(181), sentAt: ago(181) });
    const recent = await email({ status: 'SENT', sentAt: new Date() });
    const event = await prisma.event.create({ data: { title: `Ret ${RUN}`, startsAt: ago(800), city: 'Vilnius', country: 'LT' } });
    const oldAnswer = await prisma.feedbackRequest.create({ data: { kind: 'EVENT', userId: u.id, eventId: event.id, tokenHash: `ret-fb1-${RUN}`, expiresAt: ago(770), respondedAt: ago(731), rating: 4, comment: 'old words' } });
    const meeting = await prisma.meeting.create({ data: { organizerId: u.id, inviteeId: v.id, startsAt: ago(40), endsAt: ago(39.9), status: 'ACCEPTED' } });
    const unanswered = await prisma.feedbackRequest.create({ data: { kind: 'MEETING', userId: u.id, meetingId: meeting.id, tokenHash: `ret-fb2-${RUN}`, expiresAt: ago(31) } });

    const counts = await app.get(RetentionService).run();
    expect(counts.codes).toBeGreaterThanOrEqual(1);
    expect(await prisma.otpCode.findUnique({ where: { id: oldCode.id } })).toBeNull();
    expect(await prisma.otpCode.findUnique({ where: { id: freshCode.id } })).not.toBeNull();
    expect(await prisma.session.findUnique({ where: { id: expired.id } })).toBeNull();
    expect(await prisma.session.findUnique({ where: { id: live.id } })).not.toBeNull();
    expect(await prisma.aiOpinion.findUnique({ where: { id: oldAi.id } })).toBeNull();
    expect(await prisma.aiOpinion.findUnique({ where: { id: newAi.id } })).not.toBeNull();
    expect((await prisma.emailNotification.findUnique({ where: { id: monthOld.id } })).bodyText).toBe('[removed after 30 days]');
    expect(await prisma.emailNotification.findUnique({ where: { id: halfYearOld.id } })).toBeNull();
    expect((await prisma.emailNotification.findUnique({ where: { id: recent.id } })).bodyText).toBe('text');
    expect(await prisma.feedbackRequest.findUnique({ where: { id: oldAnswer.id } })).toMatchObject({ comment: null, rating: 4 });
    expect(await prisma.feedbackRequest.findUnique({ where: { id: unanswered.id } })).toBeNull();
    // Running again finds nothing new to do for these rows.
    await app.get(RetentionService).run();
    expect(await prisma.session.findUnique({ where: { id: live.id } })).not.toBeNull();
  });
});

describe('Daily email budget', () => {
  it('keeps sign-in codes flowing, holds bulk mail first, drops stale bulk mail and alerts admins once', async () => {
    const { MailService } = await import('../dist/mail/mail.service.js');
    const { resetConfig } = await import('../dist/config.js');
    const mail = app.get(MailService);
    // Make sure enough mail counts as sent in the last 24 hours, then pick a budget where bulk mail (60%) is over
    // its share and everyday mail (90%) still has room for two more.
    for (let i = 0; i < 20; i++) await email({ status: 'SENT', sentAt: new Date() });
    const { sent24h } = await mail.usage();
    let budget = 10;
    while (!(Math.floor(budget * 0.6) <= sent24h && sent24h + 2 < Math.floor(budget * 0.9))) budget++;
    process.env.MAIL_DAILY_BUDGET = String(budget);
    resetConfig();
    try {
      const to = `budget-${RUN}@test.local`;
      const bulk = await mail.send({ key: `b1:${RUN}`, type: 'feedback.request', to, subject: 'bulk', text: 't' });
      const normal = await mail.send({ key: `b2:${RUN}`, type: 'event.invite', to, subject: 'normal', text: 't' });
      const code = await mail.send({ key: `b3:${RUN}`, type: 'auth.code', to, subject: 'code', text: 't' });
      const state = async (id: string) => prisma.emailNotification.findUnique({ where: { id } });
      expect(await state(bulk.id)).toMatchObject({ status: 'PENDING' });
      expect((await state(bulk.id)).notBefore.getTime()).toBeGreaterThan(Date.now());
      expect((await state(normal.id)).status).toBe('SENT');
      expect((await state(code.id)).status).toBe('SENT');

      const stale = await email({ type: 'events.digest', recipient: to, createdAt: ago(3) });
      await mail.deliver(stale.id);
      expect(await state(stale.id)).toMatchObject({ status: 'FAILED', lastError: expect.stringContaining('Dropped') });

      const day = new Date().toISOString().slice(0, 10);
      expect(await prisma.emailNotification.count({ where: { idempotencyKey: `ops:mail-budget:${day}:ops@test.local` } })).toBe(1);
      // The held bulk email is not re-queued before its time.
      await mail.deliver(bulk.id);
      expect((await state(bulk.id)).status).toBe('PENDING');
    } finally {
      process.env.MAIL_DAILY_BUDGET = '1000000';
      resetConfig();
    }
  });

  it('never sends to a sample account, and does not retry or alert', async () => {
    const { MailService } = await import('../dist/mail/mail.service.js');
    const mail = app.get(MailService);
    const before = await prisma.emailNotification.count({ where: { type: 'ops.alert' } });
    const row = await mail.send({ key: `sample-${Date.now()}`, type: 'connection.request', to: 'Aiste.Sample@sample.balticnexus.invalid', subject: 'Hello', text: 'Hi' });
    await mail.deliver(row.id);
    const after = await prisma.emailNotification.findUniqueOrThrow({ where: { id: row.id } });
    expect(after).toMatchObject({ status: 'FAILED', attempts: 5, sentAt: null });
    expect(after.lastError).toContain('sample account');
    expect(await prisma.emailNotification.count({ where: { type: 'ops.alert' } })).toBe(before);
  });

  it('shows admins the outbox with the budget, and nobody else', async () => {
    const admin = await persona(app, prisma, 'outbox-admin', { platformRole: 'ADMIN' });
    const user = await persona(app, prisma, 'outbox-user');
    expect((await user.agent.get('/api/admin/mail')).status).toBe(403);
    const body = (await admin.agent.get('/api/admin/mail').expect(200)).body;
    expect(body).toMatchObject({ budget: 1000000, sent24h: expect.any(Number), waiting: expect.any(Number) });
    expect(body.emails.length).toBeGreaterThan(0);
  });
});

describe('Account deletion coverage', () => {
  it('removes the calendar link, blocks, invites, counters and email text, and cancels future meetings', async () => {
    const me = await persona(app, prisma, 'del-me', { accountType: 'INVESTOR' });
    const other = await persona(app, prisma, 'del-other', { accountType: 'STARTUP' });
    const address = me.user.email;
    await me.agent.get('/api/calendar/feed-url').expect(200);
    expect(await prisma.calendarFeed.count({ where: { userId: me.user.id } })).toBe(1);
    await prisma.userBlock.create({ data: { blockerId: me.user.id, blockedId: other.user.id } });
    const idea = await prisma.idea.create({ data: { authorUserId: other.user.id, kind: 'PITCH', summary: 'A summary that is long enough here.', sector: 'FINTECH', country: 'LT', title: 't', fullDescription: 'd', contactEmail: 'x@y.example' } });
    await prisma.ideaInvite.create({ data: { ideaId: idea.id, userId: me.user.id } });
    const event = await prisma.event.create({ data: { title: `Del ${RUN}`, startsAt: new Date(Date.now() + 86_400_000), endsAt: new Date(Date.now() + 90_000_000), city: 'Vilnius', country: 'LT', origin: 'NATIVE', createdByUserId: other.user.id } });
    await prisma.eventInvite.create({ data: { eventId: event.id, email: address, tokenHash: `del-inv-${RUN}`, invitedById: other.user.id, expiresAt: new Date(Date.now() + 86_400_000) } });
    await prisma.contactRequestDay.create({ data: { userId: me.user.id, localDate: '2099-01-01', count: 1 } });
    const future = await prisma.meeting.create({ data: { organizerId: other.user.id, inviteeId: me.user.id, startsAt: new Date(Date.now() + 86_400_000), endsAt: new Date(Date.now() + 90_000_000), status: 'ACCEPTED' } });
    const sent = await email({ recipient: address, status: 'SENT', bodyText: 'Hello there' });
    const agency = await prisma.organization.create({ data: { slug: `del-agency-${RUN}`, kind: 'GOVERNMENT_AGENCY', name: `Agency ${RUN}`, createdById: other.user.id } });
    await prisma.govAccess.create({ data: { userId: me.user.id, level: 'PARTNER', orgId: agency.id, grantedBy: other.user.id } });
    const visit = await prisma.visit.create({ data: { refNo: `DEL-${RUN}`, company: 'Visiting Co', sector: 'FINTECH', startDate: new Date(), endDate: new Date(), createdById: other.user.id,
      delegates: { create: [{ name: 'Me', email: address, userId: me.user.id }] } } });

    const exported = JSON.parse((await me.agent.get('/api/me/export').expect(200)).text);
    expect(exported.blocks).toHaveLength(1);
    expect(exported.ideaInvites).toHaveLength(1);
    expect(exported.eventInvites).toHaveLength(1);
    expect(exported.user.calendarFeed).not.toBeNull();
    expect(exported.emails.some((e: any) => e.subject === 's')).toBe(true);
    expect(exported.visitsAsVisitor[0].visit.refNo).toBe(`DEL-${RUN}`);
    expect(exported.user.govAccess.level).toBe('PARTNER');

    await me.agent.post('/api/me/delete').send({ confirm: 'DELETE' }).expect(201);
    expect(await prisma.calendarFeed.count({ where: { userId: me.user.id } })).toBe(0);
    expect(await prisma.userBlock.count({ where: { OR: [{ blockerId: me.user.id }, { blockedId: me.user.id }] } })).toBe(0);
    expect(await prisma.ideaInvite.count({ where: { userId: me.user.id } })).toBe(0);
    expect(await prisma.eventInvite.count({ where: { email: address } })).toBe(0);
    expect(await prisma.contactRequestDay.count({ where: { userId: me.user.id } })).toBe(0);
    expect((await prisma.meeting.findUnique({ where: { id: future.id } })).status).toBe('CANCELLED');
    const log = await prisma.emailNotification.findUnique({ where: { id: sent.id } });
    expect(log.recipient).toBe(`deleted-${me.user.id}@invalid`);
    expect(log.bodyText).not.toContain('Hello');
    expect(await prisma.emailNotification.count({ where: { recipient: address } })).toBe(0);
    expect(await prisma.govAccess.count({ where: { userId: me.user.id } })).toBe(0);
    expect(await prisma.visitDelegate.count({ where: { visitId: visit.id, userId: me.user.id } })).toBe(0);
  });
});
