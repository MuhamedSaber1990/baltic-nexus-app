import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;

beforeAll(async () => { ({ app, prisma } = await bootApp()); });
afterAll(async () => { await app?.close(); });

const inDays = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();
const event = (over: Record<string, unknown> = {}) => ({
  title: `Founders Breakfast ${RUN}`, startsAt: inDays(20), endsAt: new Date(Date.now() + 20 * 86_400_000 + 7_200_000).toISOString(),
  venueName: 'Old Town Hub', canonicalUrl: `https://www.eventbrite.com/e/founders-breakfast-${RUN}`, format: 'IN_PERSON', priceType: 'FREE', ...over,
});

describe('Organizer from an imported page', () => {
  it('reads the organizer name and website from JSON-LD, and ignores event-platform hosts', async () => {
    const { parseEventPage } = await import('../dist/events/import-url.js');
    const page = (organizer: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'Event', name: 'Demo night', startDate: '2026-11-03T18:00:00+02:00', organizer })}</script></head></html>`;
    expect(parseEventPage(page({ '@type': 'Organization', name: 'Vilnius Founders', url: 'https://vilniusfounders.lt' }), 'https://lu.ma/x')).toMatchObject({ organizerName: 'Vilnius Founders', organizerUrl: 'https://vilniusfounders.lt/' });
    expect(parseEventPage(page([{ name: 'Tech Park', url: '/about' }]), 'https://techpark.example/events/1')).toMatchObject({ organizerName: 'Tech Park', organizerUrl: 'https://techpark.example/about' });
    expect(parseEventPage(page('Just A Name'), 'https://x.example')).toMatchObject({ organizerName: 'Just A Name', organizerUrl: null });
    const meta = '<html><head><meta property="og:title" content="Marketing Oscar - Startup Lithuania"><meta property="og:site_name" content="Startup Lithuania"></head></html>';
    expect(parseEventPage(meta, 'https://startuplithuania.example/e')).toMatchObject({ title: 'Marketing Oscar', organizerName: 'Startup Lithuania' });
    const { organizerHost, normalizeOrgName } = await import('../dist/directory/organizer-match.js');
    expect(organizerHost('https://www.eventbrite.com/o/123')).toBeNull();
    expect(organizerHost('https://www.vilniusfounders.lt/team')).toBe('vilniusfounders.lt');
    expect(normalizeOrgName('UAB „Vilniaus Startuoliai“')).toBe(normalizeOrgName('Vilniaus startuoliai, UAB'));
  });

  it('credits the event to a new unclaimed organization once, then reuses it, and keeps it a listing the importer cannot manage', async () => {
    const importer = await persona(app, prisma, 'imp-business', { accountType: 'BUSINESS' });
    const name = `Founders Club ${RUN}`;
    const first = (await importer.agent.post('/api/events/import').send(event({ organizer: { name, url: `https://founders-${RUN}.example/` } })).expect(201)).body;
    expect(first).toMatchObject({ status: 'PUBLISHED', organizer: { name, created: true } });
    const org = await prisma.organization.findUnique({ where: { id: first.organizer.id }, include: { members: true } });
    expect(org).toMatchObject({ createdById: 'system:import', kind: 'BUSINESS', website: `https://founders-${RUN}.example/` });
    expect(org.members).toHaveLength(0);
    const ev = await prisma.event.findUnique({ where: { id: first.id } });
    expect(ev).toMatchObject({ origin: 'EXTERNAL', organizerPageId: org.id, organizerName: name, createdByUserId: importer.user.id });

    // Same organizer by name (different spelling of the legal form), and by website: no second page.
    const again = (await importer.agent.post('/api/events/import').send(event({ title: `Second meetup ${RUN}`, startsAt: inDays(30), endsAt: undefined, canonicalUrl: `https://founders-${RUN}.example/2`, organizer: { name: `UAB ${name}` } })).expect(201)).body;
    expect(again.organizer).toMatchObject({ id: org.id, created: false });
    const preview = { organizerName: 'Someone else', organizerUrl: `https://founders-${RUN}.example/about` };
    const { findOrganizer } = await import('../dist/directory/organizer-match.js');
    const { PrismaService } = await import('../dist/prisma.service.js');
    expect((await findOrganizer(app.get(PrismaService), preview.organizerName, preview.organizerUrl))?.id).toBe(org.id);

    // The importer is not the organizer of a listing.
    expect((await importer.agent.patch(`/api/events/${first.id}/manage`).send({ title: 'Mine now' })).status).toBe(403);
  });

  it('sends imports from people without direct publishing to review, and lets them pick an existing organization', async () => {
    const general = await persona(app, prisma, 'imp-general');
    const existing = await prisma.organization.create({ data: { slug: `existing-${RUN}`, kind: 'STARTUP', name: `Existing Startup ${RUN}`, createdById: general.user.id } });
    const r = (await general.agent.post('/api/events/import').send(event({ title: `Pitch night ${RUN}`, canonicalUrl: `https://pitch-${RUN}.example/`, organizerOrgId: existing.id })).expect(201)).body;
    expect(r).toMatchObject({ status: 'PENDING_REVIEW', organizer: { id: existing.id, created: false } });
    expect((await general.agent.post('/api/events/import').send(event({ canonicalUrl: `https://x-${RUN}.example/` }))).status).toBe(400);
  });

  it('lets admins correct an imported event, including its organizer', async () => {
    const admin = await persona(app, prisma, 'imp-admin', { platformRole: 'ADMIN' });
    const importer = await persona(app, prisma, 'imp-business2', { accountType: 'BUSINESS' });
    const r = (await importer.agent.post('/api/events/import').send(event({ title: `Wrong title ${RUN}`, startsAt: inDays(40), endsAt: undefined, canonicalUrl: `https://wrong-${RUN}.example/`, organizer: { name: `Wrong Org ${RUN}` } })).expect(201)).body;
    const right = await prisma.organization.create({ data: { slug: `right-${RUN}`, kind: 'BUSINESS', name: `Right Org ${RUN}`, createdById: admin.user.id } });
    await admin.agent.patch(`/api/admin/events/${r.id}`).send({ title: `Right title ${RUN}`, address: 'Gedimino pr. 1', organizerPageId: right.id }).expect(200);
    expect(await prisma.event.findUnique({ where: { id: r.id } })).toMatchObject({ title: `Right title ${RUN}`, address: 'Gedimino pr. 1', organizerPageId: right.id, organizerName: right.name });
    expect((await importer.agent.patch(`/api/admin/events/${r.id}`).send({ title: 'x' })).status).toBe(403);
  });
});

describe('Claiming an unclaimed organization page', () => {
  it('sends the claim to platform admins, who can make the person its first admin', async () => {
    const admin = await persona(app, prisma, 'claim-admin', { platformRole: 'ADMIN' });
    const claimer = await persona(app, prisma, 'claimer');
    const other = await persona(app, prisma, 'claimer2');
    const org = await prisma.organization.create({ data: { slug: `unclaimed-${RUN}`, kind: 'BUSINESS', name: `Unclaimed ${RUN}`, createdById: 'system:import' } });
    expect((await claimer.agent.get(`/api/organizations/${org.slug}`).expect(200)).body.unclaimed).toBe(true);
    const c = (await claimer.agent.post(`/api/organizations/${org.id}/claim`).send({ title: 'Founder', message: 'I run it' }).expect(201)).body;
    expect((await claimer.agent.post(`/api/organizations/${org.id}/claim`).send({})).status).toBe(409);
    expect((await claimer.agent.get('/api/admin/organizations/claims')).status).toBe(403);
    const list = (await admin.agent.get('/api/admin/organizations/claims').expect(200)).body;
    expect(list.some((x: any) => x.id === c.id && x.organization.id === org.id)).toBe(true);
    await admin.agent.post(`/api/admin/organizations/claims/${c.id}/approve`).expect(201);
    expect(await prisma.organizationMember.findUnique({ where: { id: c.id } })).toMatchObject({ status: 'ACTIVE', role: 'ADMIN' });
    expect((await other.agent.get(`/api/organizations/${org.slug}`).expect(200)).body.unclaimed).toBe(false);
    expect((await other.agent.post(`/api/organizations/${org.id}/claim`).send({})).status).toBe(409);
  });
});
