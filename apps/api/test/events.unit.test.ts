import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { icalFeed, startupLithuania } from '../src/events/adapters/index.js';
import { parseHeaderDate, parseProseDate, plainLetters } from '../src/events/adapters/text.js';
import { detectCity, evaluate, placeOf } from '../src/events/rules.js';
import { decide, judgePair, linkKey, normalizeTitle, score, timeProximity, titleMatch, titleSimilarity } from '../src/events/dedup.js';

const dir = new URL('./fixtures/startup-lithuania/', import.meta.url);
const pages = JSON.parse(readFileSync(new URL('pages.json', dir), 'utf8')) as Record<string, string>;
const fixtureGet = async (u: string) => readFileSync(new URL(u.endsWith('/feed/') ? 'feed.xml' : pages[u]!, dir), 'utf8');
const NOW = new Date('2026-10-06T12:00:00Z');

describe('Startup Lithuania import (real feed snapshot, 6 Oct 2026)', () => {
  it('publishes the Lithuanian and online events and holds the rest with reasons', async () => {
    const evs = await startupLithuania({ id: 's', adapter: 'startup-lithuania', url: 'https://www.startuplithuania.com/events/feed/' }, fixtureGet, 0);
    expect(evs).toHaveLength(10);
    const verdict = (part: string) => evaluate(evs.find((e) => e.title.includes(part))!, NOW);
    const ok = evs.filter((e) => evaluate(e, NOW).ok).map((e) => e.title);
    expect(ok).toEqual(['Solita Summit 2026', 'Flaming Shield ’26: DEFEND THE SKY | Defence Technology Hackathon', 'Marketing Oscar – from Las Vegas back to Vilnius',
      '🚀 Vilnius Founders: Building Global Brands with Orbio Co-Founder Marius Buzaitis']);
    expect(placeOf(evs.find((e) => e.title.includes('Solita'))!)).toEqual({ city: 'Online', country: 'Lithuania', format: 'ONLINE' });
    expect(placeOf(evs.find((e) => e.title.includes('Flaming Shield'))!)).toMatchObject({ city: 'Kaunas', country: 'Lithuania', format: 'IN_PERSON' });
    expect(verdict('Wolves Summit')).toEqual({ ok: false, reason: 'Outside the Baltics (Krakow)' });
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

describe('Luma calendar import (Vilnius Founders export, 6 Oct 2026)', () => {
  const ics = readFileSync(new URL('./fixtures/luma/vilnius-founders.ics', import.meta.url), 'utf8');
  const load = () => icalFeed({ id: 'l', adapter: 'ical', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-iVB97cIEYEuArQ4' }, async () => ics);

  it('publishes the upcoming Vilnius events and holds the London ones', async () => {
    const upcoming = (await load()).filter((e) => e.startsAt! > NOW);
    expect(upcoming).toHaveLength(4);
    const ok = upcoming.filter((e) => evaluate(e, NOW).ok);
    expect(ok.map((e) => e.startsAt!.toISOString())).toEqual(['2026-10-15T15:00:00.000Z', '2026-11-12T16:00:00.000Z']);
    for (const e of upcoming.filter((e) => e.title.includes('in London'))) expect(evaluate(e, NOW)).toEqual({ ok: false, reason: 'Outside the Baltics (London)' });
  });

  it('uses the public event page as the link and never a Luma link as the venue', async () => {
    const e = (await load()).find((x) => x.startsAt?.toISOString() === '2026-10-15T15:00:00.000Z')!;
    expect(e.url).toBe('https://luma.com/vilnius-5fas'); // the same page Startup Lithuania links to, so the two listings can merge
    expect(e.venueName).toBeUndefined();
    expect(e.city).toBe('Vilnius');
    expect(e.text).not.toMatch(/https?:/);
  });
});

describe('Lithuania only', () => {
  const ev = (city: string) => ({ externalId: city, title: `Founders meetup in ${city}`, startsAt: new Date('2026-11-05T16:00:00Z'), city, isOnline: false, text: '' });

  it('publishes every Lithuanian city and holds Riga and Tallinn as outside Lithuania', () => {
    for (const c of ['Vilnius', 'Kaunas', 'Klaipėda', 'Šiauliai', 'Panevėžys']) expect(evaluate(ev(c), NOW)).toEqual({ ok: true });
    expect(evaluate(ev('Riga'), NOW)).toEqual({ ok: false, reason: 'Outside Lithuania (Riga)' });
    expect(evaluate(ev('Tallinn'), NOW)).toEqual({ ok: false, reason: 'Outside Lithuania (Tallinn)' });
  });

  it('publishes online-only events under the Online city', () => {
    const online = { ...ev('Vilnius'), city: undefined, isOnline: true };
    expect(evaluate(online, NOW)).toEqual({ ok: true });
    expect(placeOf(online)).toEqual({ city: 'Online', country: 'Lithuania', format: 'ONLINE' });
    expect(placeOf({ ...online, city: 'Kaunas' })).toEqual({ city: 'Kaunas', country: 'Lithuania', format: 'HYBRID' });
  });

  it('recognizes names with diacritics, without them, and in Lithuanian case forms', () => {
    expect(detectCity('Startup Fair Šiauliuose')).toBe('Šiauliai');
    expect(detectCity('Meetup at Siauliai Bank hall')).toBe('Šiauliai');
    expect(detectCity('Renginys vyks Kaune, Žalgirio arenoje')).toBe('Kaunas');
    expect(detectCity('Klaipeda Science Park')).toBe('Klaipėda');
    expect(detectCity('Vilniaus universitetas, Saulėtekio al. 9')).toBe('Vilnius');
    expect(detectCity('Kaunastic coffee')).toBeUndefined();
  });

  it('still recognizes Riga and Tallinn in event text', () => {
    expect(detectCity('Startup night at Teikums, Riga')).toBe('Riga');
    expect(detectCity('Lift99, Tallinn')).toBe('Tallinn');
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

describe('duplicate rule across websites', () => {
  const at = (iso: string) => new Date(iso);
  it('recognises the same quoted event name inside different wording', () => {
    const a = 'Elektrėnuose – karjeros diena ir konferencija „Stiprus regionas – vietinių kūrinys“';
    const b = 'EPMC KARJEROS DIENA „STIPRUS REGIONAS - VIETINIŲ KŪRINYS“ 2026!';
    expect(titleSimilarity(a, b)).toBeLessThan(0.7);
    expect(titleMatch(a, b)).toBe(0.9);
    // A longer quoted name that starts with the shorter one is the same name.
    expect(titleMatch('Konferencija „Versli ir laiminga. 10 metų formulė: kas toliau?“', 'Konferencija „Versli ir laiminga“ mini 10 metų sukaktį')).toBe(0.9);
  });
  it('does not treat a one-word quoted name as an event name', () => {
    // „Spiečius“ is a venue brand shared by many different events.
    const a = 'DI verslo efektyvumui „Spiečius“ erdvėje', b = 'Mokesčių naujovės „Spiečius“ lankytojams';
    expect(titleMatch(a, b)).toBe(titleSimilarity(a, b));
  });
  it('recognises a title contained in a longer one, but needs three shared words', () => {
    expect(titleMatch('Berkeley Innovation Forum, Europe 2026', 'European Alumni: Berkeley Innovation Forum Europe 2026')).toBe(0.85);
    expect(titleMatch('Eksportuotojų klubo susitikimas „Parduoti VS Padėti nusipirkti“', 'Teisininkų klubo susitikimas „Ar žinotumėte, ką daryti?“')).toBeLessThan(0.5);
    expect(titleMatch('Bio-Europe 2026', 'Gyvybės mokslų tarptautinė paroda Bio Europe 2026')).toBeLessThan(0.7);
  });
  it('does not count the clock time against an event whose page gives no time', () => {
    const timed = { startsAt: at('2026-11-17T17:00:00Z') }, allDay = { startsAt: at('2026-11-17T07:00:00Z'), allDay: true };
    expect(score({ titleSimilarity: 1, a: timed, b: allDay }).reasons.timeProximity).toBe(1);
    expect(score({ titleSimilarity: 1, a: timed, b: { startsAt: at('2026-11-17T07:00:00Z') } }).reasons.timeProximity).toBe(0);
  });
  it('treats a link from one event page to the other as strong evidence of the same event', () => {
    expect(linkKey('https://www.b2match.com/e/riojawinemission2027/?utm_source=x#top')).toBe('b2match.com/e/riojawinemission2027');
    const a = { title: 'Tarptautinis verslo kontaktų renginys „Rioja Wine Trade Mission 2027“', startsAt: at('2027-01-26T07:00:00Z'), allDay: true, city: 'Kaunas', url: 'https://chamber.lt/renginiai/rioja/', links: ['b2match.com/e/riojawinemission2027'] };
    const b = { title: 'RIOJA WINE TRADE MISSION 2027', startsAt: at('2027-01-26T07:00:00Z'), allDay: true, city: null, url: 'https://www.b2match.com/e/riojawinemission2027' };
    const linked = judgePair(a, b);
    expect(linked).toMatchObject({ compared: true, linked: true, decision: 'REVIEW' });
    // Without the link the pair is not even compared, because the second page names no city.
    expect(judgePair({ ...a, links: [] }, b)).toMatchObject({ compared: false, decision: 'NOT COMPARED' });
    // A link never joins events on different days.
    expect(judgePair(a, { ...b, startsAt: at('2027-01-27T07:00:00Z') })).toMatchObject({ compared: false });
  });
  it('still keeps different events in the same city on the same day apart', () => {
    const a = { title: 'Marketingo klubo susitikimas „Kiek CO₂ slepiasi už vieno paspaudimo“', startsAt: at('2026-11-18T13:00:00Z'), city: 'Kaunas' };
    const b = { title: 'Kauno personalo vadovų klubo susitikimas „Žmonės kainuoja. Sprendimai kainuoja daugiau“', startsAt: at('2026-11-18T14:00:00Z'), city: 'Kaunas' };
    expect(judgePair(a, b)).toMatchObject({ compared: true, decision: 'DISTINCT' });
  });
});

