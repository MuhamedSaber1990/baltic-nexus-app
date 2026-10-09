import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
const sent: { to: string; text: string; type: string }[] = [];
let ip = 10;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  const { MailService } = await import('../dist/mail/mail.service.js');
  const mail = app.get(MailService);
  const original = mail.send.bind(mail);
  vi.spyOn(mail, 'send').mockImplementation(async (m: any) => { sent.push({ to: m.to, text: m.text, type: m.type }); return original(m); });
});
afterAll(async () => { await app?.close(); });

/** A fresh client address per test, so per-IP limits from other tests don't interfere. */
const client = () => { const agent = request.agent(app.getHttpServer()); const addr = `198.51.100.${ip++}`; return { agent, addr }; };
const codeFor = (email: string) => sent.filter((m) => m.to === email && m.type === 'auth.code').at(-1)?.text.match(/\b(\d{6})\b/)?.[1];

async function signInWithCode(email: string) {
  const { agent, addr } = client();
  await agent.post('/api/auth/code/request').set('X-Forwarded-For', addr).send({ email }).expect(202);
  const code = codeFor(email.toLowerCase());
  const res = await agent.post('/api/auth/code/verify').set('X-Forwarded-For', addr).send({ email, code }).expect(201);
  return { agent, addr, res };
}

describe('Sign-in with an email code', () => {
  it('answers the same for known and unknown addresses and creates a General account on first use', async () => {
    const known = (await persona(app, prisma, 'known')).user.email;
    const unknown = `New.Person-${RUN}@Example.com`;
    const { agent, addr } = client();
    const a = await agent.post('/api/auth/code/request').set('X-Forwarded-For', addr).send({ email: known });
    const b = await agent.post('/api/auth/code/request').set('X-Forwarded-For', addr).send({ email: unknown });
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(a.body).toEqual(b.body);

    const code = codeFor(unknown.toLowerCase());
    expect(code).toMatch(/^\d{6}$/);
    const v = await agent.post('/api/auth/code/verify').set('X-Forwarded-For', addr).send({ email: unknown, code }).expect(201);
    expect(v.body).toEqual({ needsPassword: true, needsOnboarding: true });

    const me = (await agent.get('/api/auth/me')).body;
    expect(me.user.email).toBe(unknown.toLowerCase());
    expect(me.role).toBe('GENERAL');
    expect(me.capabilities).toContain('events.register');
    expect(me.capabilities).not.toContain('people.search');
    expect(me.canSetPasswordWithoutCurrent).toBe(true);

    // The code works once.
    await client().agent.post('/api/auth/code/verify').set('X-Forwarded-For', `198.51.100.${ip++}`).send({ email: unknown, code }).expect(400);
    // Its text is removed from the outbox once sent.
    const row = await prisma.emailNotification.findFirst({ where: { recipient: unknown.toLowerCase(), type: 'auth.code' }, orderBy: { createdAt: 'desc' } });
    expect(row.status).toBe('SENT');
    expect(row.bodyText).not.toContain(code);
  });

  it('kills a code after five wrong guesses', async () => {
    const email = `guesser-${RUN}@test.local`;
    const { agent, addr } = client();
    await agent.post('/api/auth/code/request').set('X-Forwarded-For', addr).send({ email }).expect(202);
    const code = codeFor(email)!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await agent.post('/api/auth/code/verify').set('X-Forwarded-For', addr).send({ email, code: wrong }).expect(400);
    await agent.post('/api/auth/code/verify').set('X-Forwarded-For', addr).send({ email, code }).expect(400);
  });

  it('sends at most one code per minute to the same address', async () => {
    const email = `burst-${RUN}@test.local`;
    const { agent, addr } = client();
    for (let i = 0; i < 3; i++) await agent.post('/api/auth/code/request').set('X-Forwarded-For', addr).send({ email }).expect(202);
    expect(sent.filter((m) => m.to === email).length).toBe(1);
  });

  it('makes ADMIN_EMAILS addresses admins only after a code proves the address', async () => {
    const { agent } = await signInWithCode(`Ops-${RUN}@Test.local`);
    const me = (await agent.get('/api/auth/me')).body;
    expect(me.role).toBe('ADMIN');
    expect(me.capabilities).toContain('admin');
  });
});

describe('Passwords', () => {
  it('sets a password right after a code, then signs in with it, and refuses a weak one', async () => {
    const email = `pw-${RUN}@test.local`;
    const { agent } = await signInWithCode(email);
    expect((await agent.post('/api/auth/password').send({ password: 'short' })).status).toBe(400);
    expect((await agent.post('/api/auth/password').send({ password: 'password1234' })).status).toBe(400);
    await agent.post('/api/auth/password').send({ password: 'amber-coast-41-harbour' }).expect(201);
    // The free change window ends once the password is set.
    expect((await agent.post('/api/auth/password').send({ password: 'another-long-pass-9' })).status).toBe(403);

    const { agent: other, addr } = client();
    expect((await other.post('/api/auth/login').set('X-Forwarded-For', addr).send({ email, password: 'wrong-password-123' })).status).toBe(401);
    const ok = await other.post('/api/auth/login').set('X-Forwarded-For', addr).send({ email: email.toUpperCase(), password: 'amber-coast-41-harbour' }).expect(201);
    expect(ok.body.needsOnboarding).toBe(true);
    expect((await other.get('/api/auth/me')).body.user.email).toBe(email);
  });

  it('changing the password needs the current one and signs out other devices', async () => {
    const email = `change-${RUN}@test.local`;
    const { agent: first } = await signInWithCode(email);
    await first.post('/api/auth/password').send({ password: 'first-long-password-1' }).expect(201);
    const { agent: second, addr } = client();
    await second.post('/api/auth/login').set('X-Forwarded-For', addr).send({ email, password: 'first-long-password-1' }).expect(201);

    expect((await second.post('/api/auth/password').send({ password: 'second-long-password-2', currentPassword: 'nope-nope-nope' })).status).toBe(403);
    await second.post('/api/auth/password').send({ password: 'second-long-password-2', currentPassword: 'first-long-password-1' }).expect(201);
    expect((await first.get('/api/auth/me')).body.user).toBeNull();
    expect((await second.get('/api/auth/me')).body.user.email).toBe(email);
  });

  it('locks the account for 15 minutes after ten wrong passwords', async () => {
    const email = `lock-${RUN}@test.local`;
    const { agent } = await signInWithCode(email);
    await agent.post('/api/auth/password').send({ password: 'correct-horse-77-battery' }).expect(201);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      const { agent: a, addr } = client();
      statuses.push((await a.post('/api/auth/login').set('X-Forwarded-For', addr).send({ email, password: `wrong-${i}-password` })).status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
    const { agent: a, addr } = client();
    expect((await a.post('/api/auth/login').set('X-Forwarded-For', addr).send({ email, password: 'correct-horse-77-battery' })).status).toBe(429);
  });
});

describe('Roles', () => {
  it('reports what each approved role may do', async () => {
    const roles: Record<string, string[]> = {};
    for (const t of ['GENERAL', 'STARTUP', 'INVESTOR'] as const) {
      const { agent } = await persona(app, prisma, `role-${t.toLowerCase()}`, { accountType: t });
      roles[t] = (await agent.get('/api/auth/me')).body.capabilities;
    }
    expect(roles.GENERAL).not.toContain('events.create');
    expect(roles.STARTUP).toContain('events.create');
    expect(roles.STARTUP).not.toContain('events.createDirect');
    expect(roles.STARTUP).not.toContain('people.search');
    expect(roles.INVESTOR).toEqual(expect.arrayContaining(['events.createDirect', 'people.search', 'ideas.requestContact', 'connect.anyone']));
    expect(roles.INVESTOR).not.toContain('admin');
  });
});

describe('Profile, onboarding and approval', () => {
  it('needs interests, goals and a password to finish onboarding', async () => {
    const email = `onboard-${RUN}@test.local`;
    const { agent } = await signInWithCode(email);
    expect((await agent.post('/api/me/onboarding/complete')).status).toBe(400);
    const tax = (await agent.get('/api/meta/taxonomy')).body;
    await agent.put('/api/me/profile').send({ displayName: 'Ona Onboarder', headline: 'Product lead', interests: [tax.interests[0]], goals: ['FIND_CUSTOMERS'],
      discoverable: true, listedInGuestLists: true }).expect(200);
    expect((await agent.put('/api/me/profile').send({ displayName: 'Ona', interests: ['Not a real interest'], goals: [], discoverable: true, listedInGuestLists: true })).status).toBe(400);
    const missingPassword = await agent.post('/api/me/onboarding/complete');
    expect(missingPassword.status).toBe(400);
    expect(missingPassword.body.message).toContain('password');
    await agent.post('/api/auth/password').send({ password: 'onboarding-pass-2026' }).expect(201);
    await agent.post('/api/me/onboarding/complete').expect(201);
    const me = (await agent.get('/api/auth/me')).body;
    expect(me.user.onboarded).toBe(true);
    expect(me.user.displayName).toBe('Ona Onboarder');
  });

  it('keeps an applicant General until an admin approves, and only one application waits at a time', async () => {
    const { agent, user } = await persona(app, prisma, 'applicant');
    const { agent: admin } = await persona(app, prisma, 'approver', { platformRole: 'ADMIN' });
    const { agent: other } = await persona(app, prisma, 'not-admin');

    expect((await agent.post('/api/me/application').send({ requestedType: 'INVESTOR' })).status).toBe(400); // needs an organization
    const a = await agent.post('/api/me/application').send({ requestedType: 'INVESTOR', organization: `Amber Capital ${RUN}`, website: 'https://amber.example' }).expect(201);
    expect((await agent.post('/api/me/application').send({ requestedType: 'BUSINESS', organization: 'Second' })).status).toBe(409);
    expect((await agent.get('/api/auth/me')).body.role).toBe('GENERAL');
    expect((await agent.get('/api/auth/me')).body.application.status).toBe('PENDING');

    expect((await other.get('/api/admin/applications')).status).toBe(403);
    const queue = (await admin.get('/api/admin/applications')).body;
    expect(queue.some((q: any) => q.id === a.body.id && q.user.email === user.email)).toBe(true);
    await admin.post(`/api/admin/applications/${a.body.id}/approve`).send({}).expect(201);
    expect((await admin.post(`/api/admin/applications/${a.body.id}/approve`).send({})).status).toBe(404);

    const me = (await agent.get('/api/auth/me')).body;
    expect(me.role).toBe('INVESTOR');
    expect(me.capabilities).toContain('people.search');
    const decision = sent.find((m) => m.to === user.email && m.type === 'account.application_decision');
    expect(decision?.text).toContain('approved as Investor');
  });

  it('leaves the account General when an application is rejected', async () => {
    const { agent } = await persona(app, prisma, 'rejected');
    const { agent: admin } = await persona(app, prisma, 'rejecter', { platformRole: 'ADMIN' });
    const a = await agent.post('/api/me/application').send({ requestedType: 'ENTREPRENEUR', note: 'Battery recycling concept' }).expect(201);
    await admin.post(`/api/admin/applications/${a.body.id}/reject`).send({ note: 'Please add a short description of the concept.' }).expect(201);
    const me = (await agent.get('/api/auth/me')).body;
    expect(me.role).toBe('GENERAL');
    expect(me.application).toMatchObject({ status: 'REJECTED', decisionNote: 'Please add a short description of the concept.' });
    // A new application is allowed after a decision.
    await agent.post('/api/me/application').send({ requestedType: 'ENTREPRENEUR', note: 'Battery recycling concept with a pilot plan' }).expect(201);
  });
});
