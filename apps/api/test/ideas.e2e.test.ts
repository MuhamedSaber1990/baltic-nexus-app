import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;

beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

const share = { title: true, fullDescription: false, companyName: true, website: true, contactEmail: true, contactPhone: false, linkedinUrl: false, patentNumber: false, authorProfile: false, document: false, preferredFollowUp: 'EMAIL' };

async function author(name: string, type = 'STARTUP') { return persona(app, prisma, name, { accountType: type }); }
async function draft(agent: any, over: Record<string, unknown> = {}) {
  const tag = RUN.slice(-5);
  return (await agent.post('/api/ideas').send({
    kind: 'PITCH', summary: 'Software that helps grid operators balance supply and demand in real time.', sector: 'CLIMATE_ENERGY', country: 'LT', stage: 'SEED', raising: true, amountMinEur: 500000, amountMaxEur: 900000,
    title: `Volta ${tag} seed`, fullDescription: 'Private description of the plan and the team.', companyName: `Voltaflex ${tag} UAB`, website: `https://voltaflex${tag}.example`,
    contactEmail: `hello@voltaflex${tag}.example`, contactPhone: '+370 600 12345', ...over }).expect(201)).body;
}
const publish = (agent: any, id: string, visibility = 'PUBLIC') => agent.post(`/api/ideas/${id}/publish`).send({ visibility, confirmed: true });

describe('Idea Panel privacy', () => {
  it('shows Investors and Businesses only the anonymous card, never identifying fields', async () => {
    const a = await author('idea-author');
    const inv = await persona(app, prisma, 'idea-investor', { accountType: 'INVESTOR' });
    const general = await persona(app, prisma, 'idea-general');
    const i = await draft(a.agent);
    await publish(a.agent, i.id).expect(201);
    expect((await general.agent.get('/api/ideas')).status).toBe(403);
    const list = (await inv.agent.get('/api/ideas').expect(200)).body;
    const json = JSON.stringify(list);
    for (const secret of ['Voltaflex', 'voltaflex', 'hello@', '+370', 'Private description', a.user.id, 'Volta']) expect(json).not.toContain(secret);
    expect(list.some((c: any) => c.id === i.id)).toBe(true);
    // Searching the public summary can't probe the company name.
    expect((await inv.agent.get(`/api/ideas?q=Voltaflex`)).body.some((c: any) => c.id === i.id)).toBe(false);
  });

  it('refuses to publish while the public text names the company or its website, also after later edits', async () => {
    const a = await author('idea-leaky');
    const tag = RUN.slice(-5);
    const i = await draft(a.agent, { summary: `Voltaflex ${tag} balances local grids for utilities in the Baltics.` });
    expect((await publish(a.agent, i.id)).status).toBe(400);
    expect((await a.agent.get(`/api/ideas/${i.id}/manage`)).body.identifyingWarnings.length).toBeGreaterThan(0);
    await a.agent.patch(`/api/ideas/${i.id}`).send({ summary: 'Balances local power grids for utilities in the Baltics, in real time.' }).expect(200);
    await publish(a.agent, i.id).expect(201);
    expect((await a.agent.patch(`/api/ideas/${i.id}`).send({ tractionSummary: `See voltaflex${tag}.example for results` })).status).toBe(400);
  });

  it('allows one open request per person and three new requests a day, and shares details only with the accepted requester', async () => {
    const a = await author('idea-limits');
    const inv = await persona(app, prisma, 'idea-limit-inv', { accountType: 'INVESTOR' });
    const biz = await persona(app, prisma, 'idea-limit-biz', { accountType: 'BUSINESS' });
    const ideas = [];
    for (let n = 0; n < 4; n++) { const i = await draft(a.agent, { summary: `Grid balancing software for utilities, variant number ${n}.` }); await publish(a.agent, i.id).expect(201); ideas.push(i); }
    const r1 = (await inv.agent.post(`/api/ideas/${ideas[0].id}/request`).send({ note: 'Interested' }).expect(201)).body;
    expect((await inv.agent.post(`/api/ideas/${ideas[0].id}/request`).send({})).status).toBe(409);
    await inv.agent.post(`/api/ideas/${ideas[1].id}/request`).send({}).expect(201);
    await inv.agent.post(`/api/ideas/${ideas[2].id}/request`).send({}).expect(201);
    expect((await inv.agent.post(`/api/ideas/${ideas[3].id}/request`).send({})).status).toBe(429);
    const r2 = (await biz.agent.post(`/api/ideas/${ideas[0].id}/request`).send({}).expect(201)).body;

    await a.agent.post(`/api/ideas/requests/${r1.id}/accept`).send(share).expect(201);
    await a.agent.post(`/api/ideas/requests/${r2.id}/decline`).expect(201);
    const seen = (await inv.agent.get(`/api/ideas/requests/${r1.id}`).expect(200)).body;
    expect(seen.disclosed.companyName).toContain('Voltaflex');
    expect(seen.disclosed.contactPhone).toBeUndefined();
    expect(seen.disclosed.fullDescription).toBeUndefined();
    expect((await biz.agent.get(`/api/ideas/requests/${r1.id}`)).status).toBe(404);
    expect((await biz.agent.get(`/api/ideas/requests/${r2.id}`)).body.disclosed).toBeNull();

    // Values are read live; turning a field off hides it again.
    await a.agent.patch(`/api/ideas/${ideas[0].id}`).send({ website: 'https://new-site.example' }).expect(200);
    expect((await inv.agent.get(`/api/ideas/requests/${r1.id}`)).body.disclosed.website).toBe('https://new-site.example');
    await a.agent.patch(`/api/ideas/requests/${r1.id}/disclosure`).send({ ...share, website: false }).expect(200);
    expect((await inv.agent.get(`/api/ideas/requests/${r1.id}`)).body.disclosed.website).toBeUndefined();
  });

  it('shares a document per requester, re-checks every download, and cannot restore revoked access', async () => {
    const a = await author('idea-doc');
    const inv = await persona(app, prisma, 'idea-doc-inv', { accountType: 'INVESTOR' });
    const i = await draft(a.agent);
    await a.agent.post(`/api/ideas/${i.id}/document`).attach('file', Buffer.from('%PDF-1.4 deck'), 'deck.pdf').expect(201);
    expect((await a.agent.post(`/api/ideas/${i.id}/document`).attach('file', Buffer.from('not a pdf'), 'deck.pdf')).status).toBe(400);
    await publish(a.agent, i.id).expect(201);
    const r = (await inv.agent.post(`/api/ideas/${i.id}/request`).send({}).expect(201)).body;
    await a.agent.post(`/api/ideas/requests/${r.id}/accept`).send({ ...share, document: true }).expect(201);
    expect((await inv.agent.get(`/api/ideas/requests/${r.id}/document`).expect(200)).body.url).toContain('/api/files/');
    await a.agent.patch(`/api/ideas/requests/${r.id}/disclosure`).send({ ...share, document: false }).expect(200);
    expect((await inv.agent.get(`/api/ideas/requests/${r.id}/document`)).status).toBe(404);
    expect((await a.agent.patch(`/api/ideas/requests/${r.id}/disclosure`).send({ ...share, document: true })).status).toBe(400);
  });
});

describe('Idea visibility', () => {
  it('shows private ideas only to invited Investors and Businesses, and unlisted ideas only with the link', async () => {
    const a = await author('vis-author', 'ENTREPRENEUR');
    const invited = await persona(app, prisma, 'vis-invited', { accountType: 'INVESTOR' });
    const other = await persona(app, prisma, 'vis-other', { accountType: 'BUSINESS' });
    const priv = await draft(a.agent, { kind: 'CONCEPT', summary: 'A private concept for invited investors only, about circular timber.' });
    await publish(a.agent, priv.id, 'PRIVATE').expect(201);
    expect((await a.agent.post(`/api/ideas/${priv.id}/invites`).send({ emails: [invited.user.email, 'nobody@example.com'] }).expect(201)).body).toEqual({ invited: 1, notFound: 1 });
    expect((await invited.agent.get(`/api/ideas/${priv.id}`)).status).toBe(200);
    expect((await other.agent.get(`/api/ideas/${priv.id}`)).status).toBe(404);
    expect((await other.agent.get('/api/ideas')).body.some((c: any) => c.id === priv.id)).toBe(false);

    const unl = await draft(a.agent, { summary: 'An unlisted pitch shared by link only, about cold-chain logistics.' });
    const { unlistedLink } = (await publish(a.agent, unl.id, 'UNLISTED').expect(201)).body;
    const token = unlistedLink.split('/ideas/u/')[1];
    expect((await other.agent.get(`/api/ideas/${unl.id}`)).status).toBe(404);
    expect((await other.agent.get('/api/ideas')).body.some((c: any) => c.id === unl.id)).toBe(false);
    expect((await other.agent.get(`/api/ideas/u/${token}`).expect(200)).body.id).toBe(unl.id);
    await other.agent.post(`/api/ideas/${unl.id}/request`).send({ token }).expect(201);
    expect((await invited.agent.post(`/api/ideas/${unl.id}/request`).send({})).status).toBe(404);
  });

  it('connects the two people when the author reveals their profile', async () => {
    const a = await author('reveal-author');
    const inv = await persona(app, prisma, 'reveal-inv', { accountType: 'INVESTOR' });
    const i = await draft(a.agent);
    await publish(a.agent, i.id).expect(201);
    const r = (await inv.agent.post(`/api/ideas/${i.id}/request`).send({}).expect(201)).body;
    await a.agent.post(`/api/ideas/requests/${r.id}/accept`).send({ ...share, authorProfile: true }).expect(201);
    expect((await inv.agent.get(`/api/ideas/requests/${r.id}`)).body.disclosed.author.id).toBe(a.user.id);
    expect((await inv.agent.get(`/api/connections/with/${a.user.id}`)).body).toMatchObject({ status: 'ACCEPTED' });
  });
});

describe('Idea sections and Request details', () => {
  const SECRET = `Locked financial projections ${RUN}`;
  async function withSections(name: string) {
    const a = await author(name);
    const i = await draft(a.agent, { summary: `Grid balancing software for utilities with sections, ${name}.` });
    await a.agent.put(`/api/ideas/${i.id}/sections/PROBLEM`).send({ body: 'Utilities waste energy at peak hours.', locked: false }).expect(200);
    await a.agent.put(`/api/ideas/${i.id}/sections/FINANCIALS`).send({ body: SECRET }).expect(200);
    await a.agent.put(`/api/ideas/${i.id}/sections/MONETIZATION`).send({ body: `Locked monetization ${RUN}`, locked: true }).expect(200);
    await a.agent.post(`/api/ideas/${i.id}/sections/FINANCIALS/document`).attach('file', Buffer.from('%PDF-1.4 numbers'), 'numbers.pdf').expect(201);
    return { a, i };
  }

  it('validates pitch video links and keeps unlocked sections anonymous', async () => {
    const { a, i } = await withSections('sec-validate');
    expect((await a.agent.put(`/api/ideas/${i.id}/sections/PITCH_VIDEO`).send({ url: 'https://evil.example/video' })).status).toBe(400);
    expect((await a.agent.put(`/api/ideas/${i.id}/sections/PITCH_VIDEO`).send({ url: 'http://youtube.com/watch?v=x' })).status).toBe(400);
    await a.agent.put(`/api/ideas/${i.id}/sections/PITCH_VIDEO`).send({ url: 'https://www.youtube.com/watch?v=abc', locked: false }).expect(200);
    await a.agent.put(`/api/ideas/${i.id}/sections/PITCH_VIDEO`).send({ url: 'https://www.loom.com/share/abc' }).expect(200);
    expect((await a.agent.put(`/api/ideas/${i.id}/sections/NOPE`).send({ body: 'x' })).status).toBe(400);
    const tag = RUN.slice(-5);
    expect((await a.agent.put(`/api/ideas/${i.id}/sections/SOLUTION`).send({ body: `Voltaflex ${tag} builds it`, locked: false })).status).toBe(400);
    const manage = (await a.agent.get(`/api/ideas/${i.id}/manage`).expect(200)).body;
    expect(manage.sections.find((s: any) => s.kind === 'FINANCIALS')).toMatchObject({ locked: true, body: SECRET, document: { name: 'numbers.pdf' } });
  });

  it('never shows locked bodies in browse, view or unlisted responses before they are unlocked', async () => {
    const { a, i } = await withSections('sec-hidden');
    const inv = await persona(app, prisma, 'sec-hidden-inv', { accountType: 'INVESTOR' });
    await publish(a.agent, i.id).expect(201);
    const browse = JSON.stringify((await inv.agent.get('/api/ideas').expect(200)).body);
    const view = (await inv.agent.get(`/api/ideas/${i.id}`).expect(200)).body;
    for (const json of [browse, JSON.stringify(view)]) { expect(json).not.toContain(SECRET); expect(json).not.toContain('Locked monetization'); expect(json).not.toContain('numbers.pdf'); }
    expect(view.sections.find((s: any) => s.kind === 'PROBLEM')).toMatchObject({ visible: true, body: 'Utilities waste energy at peak hours.' });
    expect(view.sections.find((s: any) => s.kind === 'FINANCIALS')).toEqual({ kind: 'FINANCIALS', locked: true, visible: false });
    expect((await inv.agent.get(`/api/ideas/${i.id}/sections/FINANCIALS/document`)).status).toBe(404);

    const { unlistedLink } = (await publish(a.agent, i.id, 'UNLISTED').expect(201)).body;
    const token = unlistedLink.split('/ideas/u/')[1];
    const other = await persona(app, prisma, 'sec-hidden-biz', { accountType: 'BUSINESS' });
    const unl = JSON.stringify((await other.agent.get(`/api/ideas/u/${token}`).expect(200)).body);
    expect(unl).not.toContain(SECRET);
    expect(unl).toContain('Utilities waste energy');
    const r = (await other.agent.post(`/api/ideas/${i.id}/request`).send({ token, withConnection: true }).expect(201)).body;
    expect(JSON.stringify((await other.agent.get(`/api/ideas/requests/${r.id}`).expect(200)).body)).not.toContain(SECRET);
  });

  it('Request details: accepting unlocks only the chosen sections for that requester and connects the two people; revoking hides them again', async () => {
    const { a, i } = await withSections('sec-unlock');
    const inv = await persona(app, prisma, 'sec-unlock-inv', { accountType: 'INVESTOR' });
    const biz = await persona(app, prisma, 'sec-unlock-biz', { accountType: 'BUSINESS' });
    await publish(a.agent, i.id).expect(201);
    const r = (await inv.agent.post(`/api/ideas/${i.id}/request`).send({ note: 'Keen', withConnection: true }).expect(201)).body;
    expect(r.withConnection).toBe(true);
    const r2 = (await biz.agent.post(`/api/ideas/${i.id}/request`).send({ withConnection: true }).expect(201)).body;
    const inbox = (await a.agent.get('/api/ideas/inbox').expect(200)).body.find((x: any) => x.id === r.id);
    expect(inbox).toMatchObject({ withConnection: true, requester: { id: inv.user.id } });
    expect(inbox.idea.lockedSections).toEqual(['MONETIZATION', 'FINANCIALS']);
    // Nothing is unlocked before the author answers.
    expect((await inv.agent.get(`/api/ideas/${i.id}/sections/FINANCIALS/document`)).status).toBe(404);

    await a.agent.post(`/api/ideas/requests/${r.id}/accept`).send({ ...share, sections: ['FINANCIALS'] }).expect(201);
    const seen = (await inv.agent.get(`/api/ideas/requests/${r.id}`).expect(200)).body;
    expect(seen.sections.find((s: any) => s.kind === 'FINANCIALS')).toMatchObject({ visible: true, body: SECRET });
    expect(seen.sections.find((s: any) => s.kind === 'MONETIZATION')).toEqual({ kind: 'MONETIZATION', locked: true, visible: false });
    expect(seen.disclosed.author.id).toBe(a.user.id);
    expect((await inv.agent.get(`/api/ideas/${i.id}`).expect(200)).body.sections.find((s: any) => s.kind === 'FINANCIALS').body).toBe(SECRET);
    expect((await inv.agent.get(`/api/connections/with/${a.user.id}`)).body).toMatchObject({ status: 'ACCEPTED' });
    expect((await inv.agent.get(`/api/ideas/${i.id}/sections/FINANCIALS/document`).expect(200)).body.url).toContain('/api/files/');
    // Other requesters still see nothing locked.
    expect(JSON.stringify((await biz.agent.get(`/api/ideas/${i.id}`)).body)).not.toContain(SECRET);
    expect(JSON.stringify((await biz.agent.get(`/api/ideas/requests/${r2.id}`)).body)).not.toContain(SECRET);
    expect((await biz.agent.get(`/api/ideas/${i.id}/sections/FINANCIALS/document`)).status).toBe(404);

    // Unlock later, then revoke.
    await a.agent.patch(`/api/ideas/requests/${r.id}/disclosure`).send({ ...share, sections: ['FINANCIALS', 'MONETIZATION'] }).expect(200);
    expect(JSON.stringify((await inv.agent.get(`/api/ideas/requests/${r.id}`)).body)).toContain('Locked monetization');
    await a.agent.patch(`/api/ideas/requests/${r.id}/disclosure`).send({ ...share, sections: [] }).expect(200);
    const after = JSON.stringify((await inv.agent.get(`/api/ideas/requests/${r.id}`)).body);
    expect(after).not.toContain(SECRET);
    expect(after).not.toContain('Locked monetization');
    expect((await inv.agent.get(`/api/ideas/${i.id}/sections/FINANCIALS/document`)).status).toBe(404);
    expect((await a.agent.get(`/api/ideas/${i.id}/sections/FINANCIALS/document`).expect(200)).body.url).toContain('/api/files/');
  });
});
