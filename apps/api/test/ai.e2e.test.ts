import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
let groq: any;
let calls: { body: any }[] = [];
let reply: (body: any) => Response | Promise<Response>;
const realFetch = globalThis.fetch;

const ok = (content: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });

beforeAll(async () => {
  process.env.GROQ_API_KEY = 'test-key';
  process.env.GROQ_BASE_URL = 'http://groq.test/openai/v1';
  process.env.GROQ_DAILY_BUDGET = '1000';
  ({ app, prisma } = await bootApp());
  const { GroqService } = await import('../dist/ai/groq.service.js');
  groq = app.get(GroqService);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
    if (!String(url).startsWith('http://groq.test')) return realFetch(url, init);
    const body = JSON.parse(init.body);
    calls.push({ body });
    return reply(body);
  });
});
afterAll(async () => { await app?.close(); vi.restoreAllMocks(); });
beforeEach(() => { calls = []; groq.pausedUntil = 0; reply = () => ok({ fit: 0.8, explanation: 'Worth meeting.', talking_points: [] }); });

const soon = (h: number) => new Date(Date.now() + h * 3600_000);

describe('Match explanations from the model', () => {
  it('sends only roles and keywords, ranks by the algorithm and shows the cached opinion', async () => {
    const tag = RUN.slice(-4);
    const me = await persona(app, prisma, 'ai-me', { accountType: 'STARTUP' });
    const inv = await persona(app, prisma, 'ai-inv', { accountType: 'INVESTOR', displayName: 'Secret Name' });
    await prisma.profile.create({ data: { userId: me.user.id, headline: 'Private headline', bio: 'Private bio', interests: ['Fintech'], goals: ['RAISE_FUNDING'], industry: `Payments ${tag}` } });
    await prisma.profile.create({ data: { userId: inv.user.id, headline: 'Investor headline', interests: ['Fintech'], goals: ['INVEST'], industry: `Fund ${tag}` } });
    const e = await prisma.event.create({ data: { title: `AI ${RUN}`, startsAt: soon(24), endsAt: soon(26), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED' } });
    for (const p of [me, inv]) await prisma.eventAttendance.create({ data: { eventId: e.id, userId: p.user.id, status: 'GOING', source: 'SELF_DECLARED' } });

    const first = (await me.agent.get(`/api/events/${e.id}/guests?list=matching`).expect(200)).body;
    expect(first.people.map((p: any) => p.id)).toEqual([inv.user.id]);
    expect(first.people[0].match.score).toBeGreaterThan(0.35);
    expect(calls).toHaveLength(1);
    const sentText = JSON.stringify(calls[0]!.body.messages);
    for (const secret of ['Secret Name', 'Private headline', 'Private bio', 'Investor headline', '@test.local', me.user.id, inv.user.id]) expect(sentText).not.toContain(secret);
    expect(sentText).toContain('RAISE_FUNDING');

    const second = (await me.agent.get(`/api/events/${e.id}/guests?list=matching`).expect(200)).body;
    expect(second.people[0].match.opinion).toMatchObject({ explanation: 'Worth meeting.' });
    expect(calls).toHaveLength(1); // served from the cache
  });

  it('ignores invalid answers, pauses after a rate limit, and falls back on timeouts', async () => {
    const input = (n: number) => ({ test: `${RUN}-${n}` });
    const schema = (await import('../dist/ai/ai.module.js')).matchOpinion;
    const prompt = { system: 's', user: 'u' };
    reply = () => ok({ nonsense: true });
    expect(await groq.ask('match', input(1), prompt, schema)).toBeNull();

    reply = () => new Response('slow down', { status: 429, headers: { 'retry-after': '1' } });
    expect(await groq.ask('match', input(2), prompt, schema)).toBeNull();
    const before = calls.length;
    reply = () => ok({ fit: 0.5, explanation: 'x', talking_points: [] });
    expect(await groq.ask('match', input(3), prompt, schema)).toBeNull(); // paused
    expect(calls.length).toBe(before);

    groq.pausedUntil = 0;
    reply = () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'));
    expect(await groq.ask('match', input(4), prompt, schema)).toBeNull();
  });

  it('stops calling once the daily budget is used', async () => {
    const prev = process.env.GROQ_DAILY_BUDGET;
    const { resetConfig } = await import('../dist/config.js');
    process.env.GROQ_DAILY_BUDGET = '0'; resetConfig();
    const schema = (await import('../dist/ai/ai.module.js')).matchOpinion;
    expect(await groq.ask('match', { budget: RUN }, { system: 's', user: 'u' }, schema)).toBeNull();
    expect(calls).toHaveLength(0);
    process.env.GROQ_DAILY_BUDGET = prev; resetConfig();
  });
});

describe('Duplicate second opinion', () => {
  async function pair(score: number, over: Record<string, unknown> = {}) {
    const base = { startsAt: soon(50), endsAt: soon(52), city: 'Vilnius', country: 'Lithuania', status: 'PUBLISHED', venueName: 'Tech Zity' };
    const a = await prisma.event.create({ data: { ...base, title: `Fintech night ${RUN} ${score}` } });
    const b = await prisma.event.create({ data: { ...base, title: `Fintech Night Vilnius ${RUN} ${score}`, status: 'PENDING_REVIEW', ...over } });
    const [x, y] = [a.id, b.id].sort();
    return prisma.duplicateCandidate.create({ data: { eventAId: x, eventBId: y, score, matchReasons: {} } });
  }
  const run = async (id: string) => { const { AiDedupJob } = await import('../dist/events/ai-dedup.js'); return app.get(AiDedupJob).run(id); };

  it('merges only when the algorithm and a confident model agree, and never merges a native event away', async () => {
    reply = () => ok({ same_event: true, confidence: 0.95, reason: 'Same title, time and venue' });
    const strong = await pair(0.84);
    expect(await run(strong.id)).toBe('merged');
    // Marked automatic, so the decisions CSV reports it as the second opinion's merge, not an admin's.
    expect(await prisma.duplicateCandidate.findUnique({ where: { id: strong.id } })).toMatchObject({ status: 'MERGED', automatic: true, reviewedByUserId: null });

    const weak = await pair(0.74);
    expect(await run(weak.id)).toBe('recorded');
    expect((await prisma.duplicateCandidate.findUnique({ where: { id: weak.id } })).aiVerdict).toBe('SAME');

    const native = await pair(0.86, { origin: 'NATIVE' });
    expect(await run(native.id)).toBe('recorded');

    reply = () => ok({ same_event: false, confidence: 0.9, reason: 'Different dates' });
    const different = await pair(0.88);
    expect(await run(different.id)).toBe('recorded');
    expect((await prisma.duplicateCandidate.findUnique({ where: { id: different.id } }))).toMatchObject({ status: 'PENDING', aiVerdict: 'DIFFERENT' });
  });
});
