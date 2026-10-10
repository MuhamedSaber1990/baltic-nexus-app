import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bootApp, persona } from './helpers.js';
import { isBlockedAddress, parseEventPage } from '../dist/events/import-url.js';

const fixture = (name: string) => readFileSync(new URL(`./fixtures/import-url/${name}`, import.meta.url), 'utf8');

describe('Event import parsing', () => {
  it('reads a schema.org Event subtype inside @graph', () => {
    const e = parseEventPage(fixture('jsonld-graph.html'), 'https://events.example/e/breakfast?ref=x');
    expect(e).toMatchObject({
      source: 'jsonld', title: 'Vilnius Climate Founders Breakfast & Demo', summary: 'Morning meetup for climate founders and investors.',
      startsAt: '2027-03-04T07:00:00.000Z', endsAt: '2027-03-04T09:30:00.000Z', venueName: 'Tech Zity', city: 'Vilnius',
      address: 'Konstitucijos pr. 20A, 09321, Vilnius, LT', organizerName: 'Climate Founders LT', priceType: 'FREE', format: 'IN_PERSON',
      imageUrl: 'https://events.example/img/breakfast.jpg', canonicalUrl: 'https://events.example/e/breakfast',
    });
    expect(e.topicTags).toContain('Climate, energy, and sustainability');
  });

  it('reads an Event from a top-level array with mixed attendance, several locations and offers', () => {
    const e = parseEventPage(fixture('jsonld-array.html'), 'https://summit.example/2027');
    expect(e).toMatchObject({
      source: 'jsonld', title: 'Baltic Fintech Summit 2027', format: 'HYBRID', venueName: 'Radisson Blu Hotel Lietuva', address: 'Konstitucijos pr. 20, Vilnius',
      organizerName: 'Fintech Baltics', priceType: 'PAID', imageUrl: 'https://summit.example/summit.png', startsAt: '2027-05-20T08:00:00.000Z', canonicalUrl: 'https://summit.example/2027',
    });
  });

  it('falls back to Open Graph and meta tags', () => {
    const e = parseEventPage(fixture('meta-only.html'), 'https://meetups.example/startup-night?utm=1');
    expect(e).toMatchObject({
      source: 'meta', title: 'Startup Night: pitches & drinks', summary: 'Ten startups pitch to investors, then drinks.', imageUrl: 'https://cdn.example/startup-night.jpg',
      startsAt: '2027-02-11T16:30:00.000Z', endsAt: '2027-02-11T19:00:00.000Z', venueName: 'Workland Vilnius', organizerName: 'Meetups Example', priceType: 'FREE',
      canonicalUrl: 'https://meetups.example/startup-night',
    });
  });

  it('blocks private, loopback, link-local and mapped addresses', () => {
    for (const a of ['127.0.0.1', '10.0.0.1', '172.16.5.4', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00:ec2::254', '::ffff:127.0.0.1', 'not-an-ip']) expect(isBlockedAddress(a), a).toBe(true);
    for (const a of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111']) expect(isBlockedAddress(a), a).toBe(false);
  });
});

describe('POST /api/events/import-url', () => {
  let app: INestApplication;
  let prisma: any;
  beforeAll(async () => { ({ app, prisma } = await bootApp()); });
  afterAll(async () => { await app?.close(); });

  it('is for signed-in people only', async () => {
    expect((await request(app.getHttpServer()).post('/api/events/import-url').send({ url: 'https://example.com' })).status).toBe(401);
  });

  it('refuses local, private, metadata and non-http addresses', async () => {
    const { agent } = await persona(app, prisma, 'import-guard');
    for (const url of ['http://127.0.0.1', 'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1', 'file:///etc/passwd', 'http://localhost:4000/api/health', 'http://[::1]/', 'ftp://example.com/x']) {
      const r = await agent.post('/api/events/import-url').send({ url });
      expect(r.status, url).toBe(400);
    }
  });
});
