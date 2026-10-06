import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { startupLithuania } from '../src/events/adapters/index.js';
import { parseHeaderDate, parseProseDate, plainLetters } from '../src/events/adapters/text.js';
import { evaluate } from '../src/events/rules.js';
import { decide, normalizeTitle, score, timeProximity } from '../src/events/dedup.js';

const dir = new URL('./fixtures/startup-lithuania/', import.meta.url);
const pages = JSON.parse(readFileSync(new URL('pages.json', dir), 'utf8')) as Record<string, string>;
const fixtureGet = async (u: string) => readFileSync(new URL(u.endsWith('/feed/') ? 'feed.xml' : pages[u]!, dir), 'utf8');
const NOW = new Date('2026-10-06T12:00:00Z');

describe('Startup Lithuania import (real feed snapshot, 6 Oct 2026)', () => {
  it('publishes exactly the two in-scope Vilnius events and holds the rest with reasons', async () => {
    const evs = await startupLithuania({ id: 's', adapter: 'startup-lithuania', url: 'https://www.startuplithuania.com/events/feed/' }, fixtureGet, 0);
    expect(evs).toHaveLength(10);
    const verdict = (part: string) => evaluate(evs.find((e) => e.title.includes(part))!, NOW);
    const ok = evs.filter((e) => evaluate(e, NOW).ok).map((e) => e.title);
    expect(ok).toEqual(['Marketing Oscar – from Las Vegas back to Vilnius', '🚀 Vilnius Founders: Building Global Brands with Orbio Co-Founder Marius Buzaitis']);
    expect(verdict('Solita')).toEqual({ ok: false, reason: 'Online only, no city' });
    expect(verdict('Flaming Shield')).toEqual({ ok: false, reason: 'City outside hub (Kaunas)' });
    expect(verdict('MKGA')).toEqual({ ok: false, reason: 'No location found' });
    expect(verdict('Founders in London')).toEqual({ ok: false, reason: 'Outside the Baltics (London)' });
  });

  it('reads Vilnius local times correctly', async () => {
    const evs = await startupLithuania({ id: 's', adapter: 'startup-lithuania', url: 'https://www.startuplithuania.com/events/feed/' }, fixtureGet, 0);
    const oscar = evs.find((e) => e.title.startsWith('Marketing Oscar'))!;
    expect(oscar.startsAt?.toISOString()).toBe('2026-10-13T12:00:00.000Z'); // 15:00 EEST
    expect(oscar.endsAt?.toISOString()).toBe('2026-10-13T15:30:00.000Z');   // 18:30 EEST
    expect(oscar.city).toBe('Vilnius');
    const orbio = evs.find((e) => e.title.includes('Orbio'))!;
    expect(orbio.startsAt?.toISOString()).toBe('2026-10-15T15:00:00.000Z'); // 18:00 EEST
  });
});

describe('date parsing', () => {
  it('parses page headers, including multi-day ranges and year rollover', () => {
    const ref = new Date('2026-10-01T00:00:00Z');
    expect(parseHeaderDate('Oct 24, 10:00, 22:00', ref)!.endsAt!.toISOString()).toBe('2026-10-24T19:00:00.000Z');
    expect(parseHeaderDate('Nov 09, 09:00 - Nov 12, 20:00', ref)!.endsAt!.toISOString()).toBe('2026-11-12T18:00:00.000Z');
    expect(parseHeaderDate('Jan 15, 10:00', new Date('2026-12-01T00:00:00Z'))!.startsAt.getUTCFullYear()).toBe(2027);
  });
  it('parses prose dates with AM/PM ranges', () => {
    const p = parseProseDate('When? October 13th, 2026, from 3:00 PM to 6:30 PM Where?')!;
    expect(p.startsAt.toISOString()).toBe('2026-10-13T12:00:00.000Z');
    expect(p.endsAt!.toISOString()).toBe('2026-10-13T15:30:00.000Z');
  });
  it('turns decorative bold letters into plain text', () => {
    expect(plainLetters('𝗧𝗵𝗿𝗲𝗲 𝗱𝗮𝘆𝘀')).toBe('Three days');
  });
});

describe('duplicate rule (0.5 title + 0.3 time + 0.2 venue/organizer)', () => {
  const t = new Date('2026-10-09T15:00:00Z');
  it('normalizes titles', () => {
    expect(normalizeTitle('🚀 Applied AI Meetup #14 – 2026')).toBe('applied ai meetup 14');
  });
  it('scores time proximity linearly between 30 and 120 minutes', () => {
    expect(timeProximity(t, new Date(t.getTime() + 30 * 60_000))).toBe(1);
    expect(timeProximity(t, new Date(t.getTime() + 75 * 60_000))).toBeCloseTo(0.5);
    expect(timeProximity(t, new Date(t.getTime() + 3 * 3600_000))).toBe(0);
  });
  it('merges, queues or separates by threshold', () => {
    const a = { startsAt: t, venueName: 'Demo Tech Campus', organizerName: 'Demo AI Community' };
    const b = { startsAt: new Date(t.getTime() + 30 * 60_000), venueName: 'Demo Tech Campus, Hall B', organizerName: 'Demo AI Community' };
    expect(decide(score({ titleSimilarity: 0.95, a, b }).total)).toBe('MERGE');
    expect(score({ titleSimilarity: 0.71, a, b }).total).toBe(0.86); // the demo's review example
    expect(decide(0.86)).toBe('REVIEW');
    expect(decide(score({ titleSimilarity: 0.2, a, b: { startsAt: new Date(t.getTime() + 5 * 3600_000) } }).total)).toBe('DISTINCT');
  });
});
