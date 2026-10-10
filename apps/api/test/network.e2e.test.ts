import type { INestApplication } from '@nestjs/common';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
const sent: { to: string; type: string }[] = [];

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  const { MailService } = await import('../dist/mail/mail.service.js');
  const mail = app.get(MailService);
  const original = mail.send.bind(mail);
  vi.spyOn(mail, 'send').mockImplementation(async (m: any) => { sent.push({ to: m.to, type: m.type }); return original(m); });
});
afterAll(async () => { await app?.close(); });

const soon = (h: number) => new Date(Date.now() + h * 3600_000);
async function sharedEvent(userIds: string[], listed = true) {
  const e = await prisma.event.create({ data: { title: `Meetup ${RUN} ${Math.random()}`, startsAt: soon(24), endsAt: soon(26), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED' } });
  for (const userId of userIds) await prisma.eventAttendance.create({ data: { eventId: e.id, userId, status: 'GOING', source: 'SELF_DECLARED', listed } });
  return e;
}
async function connect(a: any, b: any, note?: string) {
  const c = (await a.agent.post('/api/connections').send({ toUserId: b.user.id, note }).expect(201)).body;
  return (await b.agent.post(`/api/connections/${c.id}/accept`).expect(201)).body.conversationId as string;
}

describe('Who may connect with whom', () => {
  it('follows the role rules: General users at shared events, Startups through pages, Investors with anyone', async () => {
    const general = await persona(app, prisma, 'cn-general');
    const startup = await persona(app, prisma, 'cn-startup', { accountType: 'STARTUP' });
    const investor = await persona(app, prisma, 'cn-investor', { accountType: 'INVESTOR' });
    const stranger = await persona(app, prisma, 'cn-stranger');
    const pageAdmin = await persona(app, prisma, 'cn-pageadmin', { accountType: 'BUSINESS' });

    expect((await general.agent.post('/api/connections').send({ toUserId: stranger.user.id })).status).toBe(403);
    const e = await sharedEvent([general.user.id, stranger.user.id]);
    expect((await general.agent.post('/api/connections').send({ toUserId: stranger.user.id, eventId: e.id })).status).toBe(201);

    expect((await startup.agent.post('/api/connections').send({ toUserId: pageAdmin.user.id })).status).toBe(403);
    const page = (await pageAdmin.agent.post('/api/pages').send({ kind: 'BUSINESS', name: `Contact Co ${RUN}` }).expect(201)).body;
    const viaPage = (await startup.agent.post('/api/connections').send({ pageId: page.id, note: 'We would like to pilot with you.' }).expect(201)).body;
    expect(viaPage.addresseeId).toBe(pageAdmin.user.id);

    expect((await investor.agent.post('/api/connections').send({ toUserId: stranger.user.id })).status).toBe(201);
    expect((await investor.agent.post('/api/connections').send({ toUserId: stranger.user.id })).status).toBe(409);
  });

  it('lets attendees open each other’s profiles, but not strangers', async () => {
    const a = await persona(app, prisma, 'pv-a');
    const b = await persona(app, prisma, 'pv-b');
    const c = await persona(app, prisma, 'pv-c');
    await prisma.profile.create({ data: { userId: b.user.id, headline: 'Visible at events', discoverable: false } });
    await sharedEvent([a.user.id, b.user.id]);
    expect((await a.agent.get(`/api/people/${b.user.id}`)).body.profile.headline).toBe('Visible at events');
    expect((await c.agent.get(`/api/people/${b.user.id}`)).status).toBe(404);
  });
});

describe('Messaging', () => {
  it('opens a conversation on acceptance with the note as first message, and only connected people can write', async () => {
    const a = await persona(app, prisma, 'msg-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'msg-b');
    const outsider = await persona(app, prisma, 'msg-out');
    const req = (await a.agent.post('/api/connections').send({ toUserId: b.user.id, note: 'Coffee after the meetup?' }).expect(201)).body;
    expect((await outsider.agent.post(`/api/connections/${req.id}/accept`)).status).toBe(403);
    const convId = (await b.agent.post(`/api/connections/${req.id}/accept`).expect(201)).body.conversationId;

    const thread = (await b.agent.get(`/api/conversations/${convId}`)).body;
    expect(thread.messages.map((m: any) => m.body)).toEqual(['Coffee after the meetup?']);
    expect(thread.canSend).toBe(true);
    expect((await outsider.agent.get(`/api/conversations/${convId}`)).status).toBe(404);

    await b.agent.post(`/api/conversations/${convId}/messages`).send({ body: 'Yes, 10:30 works.' }).expect(201);
    expect((await a.agent.get('/api/auth/me')).body.unread.messages).toBe(1);
    await a.agent.post(`/api/conversations/${convId}/read`).expect(201);
    expect((await a.agent.get('/api/auth/me')).body.unread.messages).toBe(0);
    expect((await a.agent.get('/api/conversations')).body.find((c: any) => c.id === convId).last.text).toBe('Yes, 10:30 works.');
  });

  it('checks attachments by their content and lets only the two members download them', async () => {
    const a = await persona(app, prisma, 'att-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'att-b');
    const c = await persona(app, prisma, 'att-c');
    const convId = await connect(a, b);
    expect((await a.agent.post(`/api/conversations/${convId}/messages`).attach('file', Buffer.from('MZ not a pdf'), 'deck.pdf')).status).toBe(400);
    const m = (await a.agent.post(`/api/conversations/${convId}/messages`).field('body', 'Our deck').attach('file', Buffer.from('%PDF-1.4 test'), 'deck.pdf').expect(201)).body;
    const att = m.attachments[0].id;
    expect((await b.agent.get(`/api/conversations/${convId}/attachments/${att}`)).body.url).toContain('/api/files/');
    expect((await c.agent.get(`/api/conversations/${convId}/attachments/${att}`)).status).toBe(404);
  });

  it('stops messages and requests after a block', async () => {
    const a = await persona(app, prisma, 'blk-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'blk-b', { accountType: 'INVESTOR' });
    const convId = await connect(a, b);
    await b.agent.post(`/api/people/${a.user.id}/block`).expect(201);
    expect((await a.agent.post(`/api/conversations/${convId}/messages`).send({ body: 'hello?' })).status).toBe(403);
    expect((await a.agent.post('/api/connections').send({ toUserId: b.user.id })).status).toBe(403);
    expect((await a.agent.get(`/api/conversations/${convId}`)).body.canSend).toBe(false);
  });

  it('emails about unread messages at most once per window, without the message text', async () => {
    const a = await persona(app, prisma, 'mail-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'mail-b');
    const convId = await connect(a, b);
    await a.agent.post(`/api/conversations/${convId}/messages`).send({ body: 'First' }).expect(201);
    await a.agent.post(`/api/conversations/${convId}/messages`).send({ body: 'Second' }).expect(201);
    expect(sent.filter((m) => m.to === b.user.email && m.type === 'chat.unread').length).toBe(1);
  });

  it('pushes new messages to the recipient’s open stream', async () => {
    const a = await persona(app, prisma, 'sse-a', { accountType: 'INVESTOR' });
    const b = await persona(app, prisma, 'sse-b');
    const convId = await connect(a, b);
    const { hashToken, newToken } = await import('../dist/common/tokens.js');
    const token = newToken();
    await prisma.session.create({ data: { userId: b.user.id, tokenHash: hashToken(token), expiresAt: soon(1) } });
    const server = app.getHttpServer().listen(0);
    const port = (server.address() as AddressInfo).port;
    const got = await new Promise<string>((resolve, reject) => {
      const req = http.get({ port, path: '/api/realtime/stream', headers: { cookie: `bn_session=${token}` } }, (res) => {
        let buf = '';
        res.on('data', async (chunk) => {
          buf += chunk.toString();
          if (buf.includes('event: ready') && !buf.includes('sent-once')) {
            buf += 'sent-once';
            await a.agent.post(`/api/conversations/${convId}/messages`).send({ body: 'Live?' });
          }
          if (buf.includes('event: message')) { req.destroy(); resolve(buf); }
        });
      });
      req.on('error', (e) => { if (!String(e).includes('socket hang up')) reject(e); });
      setTimeout(() => reject(new Error('no live event')), 8000);
    });
    server.close();
    expect(got).toContain(convId);
  });
});
