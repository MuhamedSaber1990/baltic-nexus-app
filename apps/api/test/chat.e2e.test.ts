import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
let llm: any;
let calls: any[] = [];
let replies: (() => Response)[] = [];
const realFetch = globalThis.fetch;
let ip = 0;
const nextIp = () => `198.51.100.${(ip++ % 250) + 1}`;

/** A streamed Groq answer: text in small pieces, or tool calls split across fragments. */
function stream(o: { text?: string; tools?: { name: string; args: unknown }[] }) {
  const lines: unknown[] = [];
  for (const piece of (o.text ?? '').match(/.{1,7}/gs) ?? []) lines.push({ choices: [{ delta: { content: piece } }] });
  (o.tools ?? []).forEach((t, i) => {
    const args = JSON.stringify(t.args);
    lines.push({ choices: [{ delta: { tool_calls: [{ index: i, id: `call_${i}`, function: { name: t.name, arguments: args.slice(0, 5) } }] } }] });
    lines.push({ choices: [{ delta: { tool_calls: [{ index: i, function: { arguments: args.slice(5) } }] } }] });
  });
  const body = lines.map((l) => `data: ${JSON.stringify(l)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

const events = (text: string) => text.trim().split('\n').map((l) => JSON.parse(l));
async function ask(agent: any, id: string, text: string) {
  const res = await agent.post(`/api/chat/conversations/${id}/messages`).set('X-Forwarded-For', nextIp()).send({ text }).expect(200);
  const ev = events(res.text);
  return { ev, answer: ev.filter((e: any) => e.type === 'token').map((e: any) => e.text).join(''), done: ev.find((e: any) => e.type === 'done') };
}
const start = async (agent: any, locale = 'en') => (await agent.post('/api/chat/conversations').set('X-Forwarded-For', nextIp()).send({ locale }).expect(201)).body.id as string;

beforeAll(async () => {
  Object.assign(process.env, { GROQ_API_KEY: 'test-key', GROQ_BASE_URL: 'http://groq.test/openai/v1', CHAT_EMBEDDINGS: 'off', CHAT_DAILY_BUDGET: '100000', CHAT_ENABLED: 'true' });
  ({ app, prisma } = await bootApp());
  const { ChatLlmService } = await import('../dist/chat/chat-llm.service.js');
  llm = app.get(ChatLlmService);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
    if (!String(url).startsWith('http://groq.test')) return realFetch(url, init);
    const body = JSON.parse(init.body);
    calls.push(body);
    const next = replies.shift();
    if (!next) throw new Error('unexpected model call');
    return next();
  });
  const { KnowledgeService } = await import('../dist/chat/knowledge.service.js');
  await app.get(KnowledgeService).reindex();
});
afterAll(async () => { await app?.close(); vi.restoreAllMocks(); });
beforeEach(() => { calls = []; replies = []; llm.pausedUntil = 0; });

describe('Assistant for visitors', () => {
  it('serves the help articles as a public page, in reading order and in both languages', async () => {
    const en = (await request(app.getHttpServer()).get('/api/help').expect(200)).body;
    expect(en).toHaveLength(9);
    expect(en[0]).toMatchObject({ slug: 'getting-started', url: '/login' });
    expect(en.every((a: any) => a.title && a.sections.length > 0 && a.sections.every((s: any) => s.heading && s.text))).toBe(true);
    const lt = (await request(app.getHttpServer()).get('/api/help?locale=lt').expect(200)).body;
    expect(lt.map((a: any) => a.slug)).toEqual(en.map((a: any) => a.slug));
    expect(lt[0].title).not.toBe(en[0].title);
    expect((await request(app.getHttpServer()).get('/api/help?locale=../../etc').expect(200)).body).toHaveLength(9);
  });

  it('answers from the help articles with citations, streamed, and offers visitors no account tools', async () => {
    const visitor = request.agent(app.getHttpServer());
    const id = await start(visitor);
    replies.push(() => stream({ text: 'Choose “Email me a code” on the sign-in page and sign in with the code [1].' }));
    const { ev, answer, done } = await ask(visitor, id, 'I forgot my password, how do I get in?');
    expect(ev[0]).toEqual({ type: 'meta', conversationId: id });
    expect(ev.filter((e: any) => e.type === 'token').length).toBeGreaterThan(3);
    expect(answer).toContain('Email me a code');
    expect(done.fallback).toBe(false);
    expect(done.citations[0]).toMatchObject({ n: 1, url: '/login' });

    const sent = calls[0];
    expect(sent.stream).toBe(true);
    expect(sent.messages[0].content).toContain('not signed in');
    expect(sent.messages[0].content).toMatch(/forgot the password/i);
    expect(sent.tools.map((t: any) => t.function.name).sort()).toEqual(['offer_human_support', 'search_events']);

    const history = (await visitor.get(`/api/chat/conversations/${id}`).expect(200)).body;
    expect(history.messages.map((m: any) => m.role)).toEqual(['USER', 'ASSISTANT']);
    await visitor.post(`/api/chat/messages/${done.messageId}/rating`).send({ rating: 1 }).expect(201);
    expect((await prisma.chatMessage.findUnique({ where: { id: done.messageId } })).rating).toBe(1);
  });

  it('refuses account tools to visitors even if the model asks for them', async () => {
    const visitor = request.agent(app.getHttpServer());
    const id = await start(visitor);
    replies.push(() => stream({ tools: [{ name: 'get_my_meetings', args: {} }] }), () => stream({ text: 'Please sign in to see your meetings.' }));
    await ask(visitor, id, 'what meetings do I have?');
    const toolMsg = calls[1].messages.find((m: any) => m.role === 'tool');
    expect(JSON.parse(toolMsg.content)).toMatchObject({ error: 'sign_in_required' });
  });

  it('quotes the articles when the model is rate limited, and offers a person when nothing matches', async () => {
    const visitor = request.agent(app.getHttpServer());
    const id = await start(visitor, 'lt');
    replies.push(() => new Response('slow down', { status: 429, headers: { 'retry-after': '1' } }));
    const r = await ask(visitor, id, 'Kaip ištrinti paskyrą?');
    expect(r.done.fallback).toBe(true);
    expect(r.answer).toContain('pagalbos straipsniai');
    expect(r.done.citations[0].url).toBe('/privacy');
    // Paused now: no model call at all.
    const r2 = await ask(visitor, id, 'qwxz zzkv plorb trimbo vexal quorn');
    expect(calls).toHaveLength(1);
    expect(r2.ev.some((e: any) => e.type === 'handoff')).toBe(true);
    expect(r2.done.citations).toEqual([]);
  });

  it('keeps people out of conversations that are not theirs', async () => {
    const a = await persona(app, prisma, 'chat-owner');
    const b = await persona(app, prisma, 'chat-other');
    const id = await start(a.agent);
    expect((await b.agent.get(`/api/chat/conversations/${id}`)).status).toBe(403);
    expect((await request(app.getHttpServer()).post(`/api/chat/conversations/${id}/messages`).send({ text: 'hi' })).status).toBe(403);
    expect((await b.agent.delete(`/api/chat/conversations/${id}`)).status).toBe(403);
  });
});

describe('Assistant for signed-in people', () => {
  it('looks up the person’s own events with a tool and answers from the result', async () => {
    const me = await persona(app, prisma, 'chat-me', { accountType: 'STARTUP' });
    const other = await persona(app, prisma, 'chat-someone');
    const mine = await prisma.event.create({ data: { title: `Pitch night ${RUN}`, startsAt: new Date(Date.now() + 2 * 86_400_000), city: 'Vilnius', country: 'LT', status: 'PUBLISHED' } });
    const theirs = await prisma.event.create({ data: { title: `Secret dinner ${RUN}`, startsAt: new Date(Date.now() + 2 * 86_400_000), city: 'Vilnius', country: 'LT', status: 'PUBLISHED' } });
    await prisma.eventAttendance.create({ data: { eventId: mine.id, userId: me.user.id, status: 'REGISTERED', source: 'REGISTRATION' } });
    await prisma.eventAttendance.create({ data: { eventId: theirs.id, userId: other.user.id, status: 'REGISTERED', source: 'REGISTRATION' } });

    const id = await start(me.agent);
    replies.push(() => stream({ tools: [{ name: 'get_my_upcoming_events', args: {} }] }), () => stream({ text: `You are registered for Pitch night ${RUN}.` }));
    const { ev, answer, done } = await ask(me.agent, id, 'Which events am I going to?');
    expect(ev.some((e: any) => e.type === 'tool' && e.name === 'get_my_upcoming_events')).toBe(true);
    expect(answer).toContain('Pitch night');
    expect(calls[0].tools.map((t: any) => t.function.name)).toContain('get_my_role_application');
    expect(calls[0].messages[0].content).toContain('role STARTUP');
    const result = calls[1].messages.find((m: any) => m.role === 'tool').content;
    expect(result).toContain(`Pitch night ${RUN}`);
    expect(result).not.toContain('Secret dinner');
    expect(result).toContain(`/events/${mine.id}`);
    expect((await prisma.chatMessage.findUnique({ where: { id: done.messageId } })).toolCalls).toEqual(['get_my_upcoming_events']);
  });

  it('respects role permissions inside tools and reports the role application', async () => {
    const me = await persona(app, prisma, 'chat-general');
    await prisma.roleApplication.create({ data: { userId: me.user.id, requestedType: 'INVESTOR', status: 'REJECTED', decisionNote: 'Please add a fund website.' } });
    const id = await start(me.agent);
    replies.push(() => stream({ tools: [{ name: 'search_organizations', args: { query: 'fintech' } }, { name: 'get_my_role_application', args: {} }] }),
      () => stream({ text: 'Your Investor application was rejected; add a fund website and apply again on /account.' }));
    await ask(me.agent, id, 'Find fintech companies, and why was my application rejected?');
    const results = calls[1].messages.filter((m: any) => m.role === 'tool').map((m: any) => JSON.parse(m.content));
    expect(results[0]).toMatchObject({ notAllowed: true });
    expect(results[1]).toMatchObject({ currentRole: 'GENERAL', latestApplication: { requestedRole: 'INVESTOR', status: 'REJECTED', adminNote: 'Please add a fund website.' } });
  });

  it('stops after three tool rounds and still answers', async () => {
    const me = await persona(app, prisma, 'chat-loop');
    const id = await start(me.agent);
    for (let i = 0; i < 3; i++) replies.push(() => stream({ tools: [{ name: 'get_my_notifications', args: {} }] }));
    replies.push(() => stream({ text: 'You have no unread notifications.' }));
    const { answer } = await ask(me.agent, id, 'any news?');
    expect(answer).toContain('no unread');
    expect(calls).toHaveLength(4);
    expect(calls[3].tools).toBeUndefined();
  });
});

describe('Support tickets', () => {
  it('hands a conversation to the team, emails admins and the person, and lets admins reply', async () => {
    const me = await persona(app, prisma, 'chat-ticket', { locale: 'lt' });
    const admin = await persona(app, prisma, 'chat-admin', { platformRole: 'ADMIN' });
    const id = await start(me.agent);
    replies.push(() => stream({ text: 'I can’t see that. ', tools: [{ name: 'offer_human_support', args: { subject: 'Check-in QR not working', summary: 'The QR code does not scan.' } }] }),
      () => stream({ text: 'I opened the support form for you.' }));
    const { ev } = await ask(me.agent, id, 'The QR code on my ticket does not scan at the door');
    expect(ev.find((e: any) => e.type === 'handoff')).toMatchObject({ subject: 'Check-in QR not working' });

    const visitor = request.agent(app.getHttpServer());
    expect((await visitor.post('/api/support/tickets').set('X-Forwarded-For', nextIp()).send({ subject: 'Help', body: 'Something broke' })).status).toBe(400);

    const t = (await me.agent.post('/api/support/tickets').set('X-Forwarded-For', nextIp()).send({ subject: 'Check-in QR not working', body: 'The QR code does not scan.', conversationId: id }).expect(201)).body;
    expect(t.reference).toHaveLength(8);
    expect((await prisma.chatConversation.findUnique({ where: { id } })).status).toBe('ESCALATED');
    const mails = await prisma.emailNotification.findMany({ where: { relatedId: t.id } });
    expect(mails.filter((m: any) => m.type === 'support.ticket').length).toBeGreaterThanOrEqual(1);
    expect(mails.find((m: any) => m.type === 'support.ticket').bodyText).toContain('does not scan at the door');
    expect(mails.find((m: any) => m.type === 'support.received')).toMatchObject({ recipient: me.user.email, subject: expect.stringContaining('Gavome') });

    expect((await me.agent.get('/api/admin/support/tickets')).status).toBe(403);
    const list = (await admin.agent.get('/api/admin/support/tickets?status=NEW').expect(200)).body;
    expect(list.some((x: any) => x.id === t.id)).toBe(true);
    const detail = (await admin.agent.get(`/api/admin/support/tickets/${t.id}`).expect(200)).body;
    expect(detail.conversation.messages.length).toBeGreaterThanOrEqual(2);
    const upd = (await admin.agent.patch(`/api/admin/support/tickets/${t.id}`).send({ reply: 'Fixed, please try again.' }).expect(200)).body;
    expect(upd.status).toBe('OPEN');
    expect(await prisma.emailNotification.count({ where: { relatedId: t.id, type: 'support.reply', recipient: me.user.email } })).toBe(1);
    expect((await admin.agent.patch(`/api/admin/support/tickets/${t.id}`).send({ status: 'RESOLVED' }).expect(200)).body.resolvedAt).toBeTruthy();

    const stats = (await admin.agent.get('/api/admin/chat/analytics?days=1').expect(200)).body;
    expect(stats.conversations).toBeGreaterThan(0);
    expect(stats.escalated).toBeGreaterThan(0);
    expect(stats.deflectionRate).toBeLessThan(1);
    expect(stats.tools.some((x: any) => x.name === 'offer_human_support')).toBe(true);
    expect(stats.knowledge.articles).toBeGreaterThanOrEqual(18);
  });
});

describe('Assistant data lifecycle', () => {
  it('is in the export, goes with the account and expires after 90 days', async () => {
    const me = await persona(app, prisma, 'chat-del');
    const id = await start(me.agent);
    replies.push(() => stream({ text: 'Hello [1].' }));
    await ask(me.agent, id, 'How do I change the language?');
    await me.agent.post('/api/support/tickets').set('X-Forwarded-For', nextIp()).send({ subject: 'Language', body: 'It does not change.' }).expect(201);
    const exported = JSON.parse((await me.agent.get('/api/me/export').expect(200)).text);
    expect(exported.user.chatConversations[0].messages[0].content).toBe('How do I change the language?');
    expect(exported.user.supportTickets[0].subject).toBe('Language');
    expect((await me.agent.get('/api/chat/conversations').expect(200)).body[0].id).toBe(id);

    const old = await prisma.chatConversation.create({ data: { lastMessageAt: new Date(Date.now() - 91 * 86_400_000) } });
    const { RetentionService } = await import('../dist/ops/retention.js');
    expect((await app.get(RetentionService).run()).chats).toBeGreaterThanOrEqual(1);
    expect(await prisma.chatConversation.findUnique({ where: { id: old.id } })).toBeNull();

    await me.agent.post('/api/me/delete').send({ confirm: 'DELETE' }).expect(201);
    expect(await prisma.chatConversation.count({ where: { userId: me.user.id } })).toBe(0);
    const ticket = await prisma.supportTicket.findFirst({ where: { userId: me.user.id } });
    expect(ticket.body).not.toContain('does not change');
    expect(ticket.email).toBe(`deleted-${me.user.id}@invalid`);
  });
});
