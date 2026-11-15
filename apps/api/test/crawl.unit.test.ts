import { describe, expect, it } from 'vitest';
import { parseRobots } from '../src/events/adapters/robots.js';
import { cleanUrl, collectLinks, nextListing } from '../src/events/adapters/crawl.js';
import { parseLtDate } from '../src/events/adapters/text.js';
import { contentHtml, parseEventPage, placeFromMarkup, publishedAt } from '../src/events/page-reader.js';
import { detectCity, evaluate } from '../src/events/rules.js';
import { readFileSync } from 'node:fs';

describe('robots.txt', () => {
  const text = `
User-agent: Amazonbot
Disallow: /

User-agent: BalticNexusEventImport
Disallow: /private/
Allow: /private/open-
Crawl-delay: 5

User-agent: *
Disallow: /events/draft-*
Disallow: /tmp$
Crawl-delay: 1
`;
  it('uses the group that names our user agent over the "*" group', () => {
    const r = parseRobots(text);
    expect(r.allows('/events/draft-1/')).toBe(true);   // the "*" rules do not apply to us
    expect(r.allows('/private/x')).toBe(false);
    expect(r.allows('/private/open-day')).toBe(true);  // longer Allow wins
    expect(r.crawlDelayMs).toBe(5000);
  });
  it('falls back to the "*" group with wildcards and anchors', () => {
    const r = parseRobots(text, 'SomeOtherBot');
    expect(r.allows('/events/draft-1/')).toBe(false);
    expect(r.allows('/events/final/')).toBe(true);
    expect(r.allows('/tmp')).toBe(false);
    expect(r.allows('/tmp/file')).toBe(true);
    expect(r.crawlDelayMs).toBe(1000);
  });
  it('treats an empty Disallow and an empty file as allow everything', () => {
    expect(parseRobots('User-agent: *\nDisallow:\n').allows('/anything')).toBe(true);
    expect(parseRobots('').allows('/anything')).toBe(true);
  });
});

describe('listing links', () => {
  const html = `
<a href="/events/one/?utm_source=x#top">One</a>
<a href="https://www.example.lt/events/two/">Two</a>
<a href="/events/one/">One again</a>
<a href="https://other.example/events/three/">Elsewhere</a>
<a href="/about/">About</a>
<a href="/renginiai/keturi/">Keturi</a>
<a href="/events/feed/">RSS</a>
<a href="/events/flyer.pdf">Flyer</a>
<a href="/events-categories/renginys/">Category</a>
<a href="/events/tag/startups/">Tag</a>
<a href="/events/page/2/">Page 2</a>
<a href="/en/events/">English listing</a>
<a href="/renginiai/">LT listing</a>
<a href="mailto:x@example.lt">Mail</a>`;
  it('resolves relative links, keeps the site, strips tracking and repeats', () => {
    expect(collectLinks(html, 'https://example.lt/events/')).toEqual(['https://example.lt/events/one/', 'https://www.example.lt/events/two/', 'https://example.lt/renginiai/keturi/']);
  });
  it('leaves out links matching the exclude pattern', () => {
    expect(collectLinks(html, 'https://example.lt/events/', undefined, /two|keturi/)).toEqual(['https://example.lt/events/one/']);
  });
  it('takes a custom pattern', () => {
    expect(collectLinks(html, 'https://example.lt/events/', /\/renginiai\//i)).toEqual(['https://example.lt/renginiai/keturi/']);
  });
  it('finds the next listing page', () => {
    expect(nextListing('<link rel="next" href="/events/page/2/">', 'https://example.lt/events/')).toBe('https://example.lt/events/page/2/');
    expect(nextListing('<a class="more" href="/events/?page=3">more</a>', 'https://example.lt/events/', /page=\d/)).toBe('https://example.lt/events/?page=3');
    expect(nextListing('<a href="/events/">same</a>', 'https://example.lt/events/')).toBeUndefined();
  });
  it('cleans addresses', () => {
    expect(cleanUrl(new URL('https://a.lt/e/?utm_medium=mail&id=5&fbclid=1#x'))).toBe('https://a.lt/e/?id=5');
  });
});

describe('Lithuanian dates', () => {
  const ref = new Date('2026-10-22T00:00:00Z');
  it('reads the full form with a time range', () => {
    const w = parseLtDate('Renginys vyks 2026 m. gruodžio 3 d. 10:00–12:30 Vilniuje.', ref)!;
    expect(w.startsAt.toISOString()).toBe('2026-12-03T08:00:00.000Z');
    expect(w.endsAt!.toISOString()).toBe('2026-12-03T10:30:00.000Z');
    expect(w.allDay).toBe(false);
  });
  it('reads the short form and moves a past month to next year', () => {
    expect(parseLtDate('Kviečiame lapkričio 5 d. 18 val.', ref)!.startsAt.toISOString()).toBe('2026-11-05T16:00:00.000Z');
    expect(parseLtDate('Konferencija vasario 10 d.', ref)!.startsAt.toISOString()).toBe('2027-02-10T07:00:00.000Z');
  });
  it('reads numeric forms', () => {
    expect(parseLtDate('Data: 2026-11-20', ref)!.startsAt.toISOString()).toBe('2026-11-20T07:00:00.000Z');
    expect(parseLtDate('Data: 20.11.2026 09:30', ref)!.startsAt.toISOString()).toBe('2026-11-20T07:30:00.000Z');
    expect(parseLtDate('No date here', ref)).toBeUndefined();
  });
});

describe('deadlines are not event dates', () => {
  const ref = new Date('2026-08-20T12:00:00Z');
  it('skips a date that follows "iki" (until) and takes the event date', () => {
    const w = parseLtDate('Registracija į konferenciją iki rugsėjo 9 d. 17.00 val. Konferencija vyks 2026-09-10 09:00 – 13:00.', ref)!;
    expect(w.startsAt.toISOString()).toBe('2026-09-10T06:00:00.000Z');
  });
  it('does not borrow the time of a later deadline', () => {
    const w = parseLtDate('Konferencija vyks 2026 m. rugsėjo 10 d. Registracija iki rugsėjo 9 d. 17.00 val.', ref)!;
    expect(w).toMatchObject({ allDay: true });
    expect(w.startsAt.toISOString().slice(0, 10)).toBe('2026-09-10');
  });
  it('still reads a time range written with "iki"', () => {
    const w = parseLtDate('Renginys vyks 2026 m. rugsėjo 10 d. 10:00 iki 12:00', ref)!;
    expect([w.startsAt.toISOString(), w.endsAt!.toISOString()]).toEqual(['2026-09-10T07:00:00.000Z', '2026-09-10T09:00:00.000Z']);
  });
  it('reads a day written out as "dieną"', () => {
    const w = parseLtDate('Lapkričio 4 dieną, nuo 10:00 iki 12:00 val. Kauno prekybos, pramonės ir amatų rūmuose.', new Date('2026-10-20T12:00:00Z'))!;
    expect([w.startsAt.toISOString(), w.endsAt!.toISOString()]).toEqual(['2026-11-04T08:00:00.000Z', '2026-11-04T10:00:00.000Z']);
  });
  it('takes the time from a later mention of the same day', () => {
    const w = parseLtDate('Lazdijuose lapkričio 20 dieną atidaroma verslo erdvė. Atidarymas vyks lapkričio 20 d. 14.30–17.30 val. Sodų g. 10.', new Date('2026-11-10T12:00:00Z'))!;
    expect([w.startsAt.toISOString(), w.allDay, w.index]).toEqual(['2026-11-20T12:30:00.000Z', false, 11]);
    // A later mention of another day does not change the first date.
    expect(parseLtDate('Paroda veiks lapkričio 3 d. Susitikimas su autore lapkričio 11 d. 16.00 val.', new Date('2026-10-20T12:00:00Z'))!.startsAt.toISOString().slice(0, 10)).toBe('2026-11-03');
  });
  it('returns nothing when a deadline is the only date', () => {
    expect(parseLtDate('Paraiškos priimamos iki gruodžio 31 d.', ref)).toBeUndefined();
  });
});

describe('labelled fields on an event page', () => {
  const ref = new Date('2026-08-20T12:00:00Z');
  const page = (extra: string, body: string) => `<html><head><title>Konferencija</title><meta property="og:title" content="Konferencija"></head><body>${extra}<main><h1>Konferencija</h1><p>${body}</p></main></body></html>`;
  it('takes the start from a labelled field outside the text, not from a registration deadline', async () => {
    const { readEventPage } = await import('../src/events/adapters/crawl.js');
    const html = page('<dl><dd><span class="field-label">Pradžia: </span><span class="field-value">2026-09-10 09:00</span></dd></dl>', 'Registracija į konferenciją iki rugsėjo 9 d. 17.00 val.');
    expect(readEventPage(html, 'https://example.lt/renginiai/1', ref)).toMatchObject({ startsAt: new Date('2026-09-10T06:00:00Z'), allDay: false });
  });
  it('prefers a labelled date that has a time', async () => {
    const { readEventPage } = await import('../src/events/adapters/crawl.js');
    const html = page('<div><b>Data:</b> <span>2026-11-19, nuo 15:00 iki 17:00</span></div>', 'Data: 2026 m. lapkričio 19 d. (ketvirtadienis). Kviečiame visus narius.');
    expect(readEventPage(html, 'https://example.lt/renginiai/2', ref)!.startsAt!.toISOString()).toBe('2026-11-19T13:00:00.000Z');
  });
  it('takes the venue from a labelled field, and the city from that venue', async () => {
    const { readEventPage } = await import('../src/events/adapters/crawl.js');
    const html = page('', 'Data: 2026 m. lapkričio 12 d. Vieta: Jonavos kultūros centras (Žeimių g. 15, Jonava)</p><p>Kauno prekybos, pramonės ir amatų rūmai, Kaunas');
    expect(readEventPage(html, 'https://example.lt/renginiai/3', ref)).toMatchObject({ venueName: 'Jonavos kultūros centras (Žeimių g. 15, Jonava)', city: 'Jonava' });
  });
  it('keeps the time from the text when the labelled field gives only the day, and ignores labels inside tags', async () => {
    const { readEventPage } = await import('../src/events/adapters/crawl.js');
    const html = page('<meta name="d" content="Vieta: Senoji salė […]" /><div>Data: 2026-10-30</div>', 'Renginys vyks 2026 m. spalio 30 d. 19:00 val. biure. Kviečiame visus bendruomenės narius ir jų svečius dalyvauti vakaro programoje.');
    const e = readEventPage(html, 'https://example.lt/renginiai/5', ref)!;
    expect([e.startsAt!.toISOString(), e.allDay, e.venueName]).toEqual(['2026-10-30T17:00:00.000Z', false, undefined]);
  });
  it('ignores a label with no value after it', async () => {
    const { readEventPage } = await import('../src/events/adapters/crawl.js');
    const html = page('', 'Renginys vyks 2026 m. lapkričio 12 d. Kaune.</p><div><span>Vieta:</span></div><div><label>El. pašto adresas*</label></div><p>');
    expect(readEventPage(html, 'https://example.lt/renginiai/4', ref)!.venueName).toBeUndefined();
  });
});

describe('events abroad named by their country', () => {
  const ref = new Date('2026-08-20T12:00:00Z');
  const now = new Date('2026-10-20T00:00:00Z');
  const page = (body: string) => `<html><head><title>Renginys</title><meta property="og:title" content="Renginys"></head><body><main><h1>Renginys</h1><p>${body}</p><p>Kviečiame registruotis ir dalyvauti. Daugiau informacijos suteiks organizatoriai, vietų skaičius ribotas.</p></main></body></html>`;
  const read = async (body: string) => (await import('../src/events/adapters/crawl.js')).readEventPage(page(body), 'https://example.lt/renginiai/9', ref)!;
  it('holds an event whose labelled venue is in another country', async () => {
    const e = await read('Renginio data: 2027 m. sausio 26-28 d. Vieta: Logroño (Logronjas), Ispanija');
    expect(e.city).toBe('Spain');
    expect(evaluate(e, now)).toEqual({ ok: false, reason: 'Outside the Baltics (Spain)' });
  });
  it('holds an event that the text says takes place in another country', async () => {
    const e = await read('Data: 2026-11-17. Paroda vyks lapkričio 17-19 d. Brėmene, Vokietijoje. Kviesime jungtis iki 8 organizacijų.');
    expect(evaluate(e, now)).toEqual({ ok: false, reason: 'Outside the Baltics (Germany)' });
  });
  it('keeps a Lithuanian event that only mentions another country', async () => {
    expect((await read('Data: 2026-11-17. Seminaras apie eksportą vyks Kaune. Lektorius dešimt metų dirbo Vokietijoje.')).city).toBe('Kaunas');
    expect((await read('Data: 2026-11-17. Susitikimas su JAV ambasadoriumi vyks Vilniuje.')).city).toBe('Vilnius');
    expect((await read('Data: 2026-11-17. Renginys vyks nuotoliu. Pranešėja gyvena Vokietijoje.')).city).not.toBe('Germany');
  });
});

describe('links to other sites on an event page', () => {
  it('keeps links to pages on other sites, without social networks, home pages and the page\'s own site', async () => {
    const { outLinks } = await import('../src/events/adapters/crawl.js');
    const html = '<a href="https://luma.com/abc123?utm_source=x">Register</a><a href="/kontaktai">Kontaktai</a><a href="https://www.facebook.com/events/1">FB</a>'
      + '<a href="https://example.org/">Home</a><a href="https://chamber.lt/renginiai/kitas/">Kitas</a><a href="https://www.b2match.com/e/rioja/">B2B</a>';
    expect(outLinks(html, 'https://chamber.lt/renginiai/rioja/')).toEqual(['luma.com/abc123', 'b2match.com/e/rioja']);
  });
});

describe('event page details', () => {
  const page = readFileSync(new URL('./fixtures/crawl/event-tribe.html', import.meta.url), 'utf8');
  it('reads the venue block of The Events Calendar', () => {
    expect(placeFromMarkup(page)).toEqual({ venueName: 'Šiaulių valstybinė kolegija', address: 'Aušros al. 40, Šiauliai', city: 'Šiauliai' });
    expect(placeFromMarkup('<span itemprop="addressLocality">Kaunas</span><span itemprop="streetAddress">K. Donelaičio g. 73</span>'))
      .toEqual({ venueName: null, address: 'K. Donelaičio g. 73, Kaunas', city: 'Kaunas' });
  });
  it('keeps the event text and drops sidebars, headers and navigation', () => {
    const text = contentHtml(page);
    expect(text).toContain('Praktinės dirbtuvės');
    expect(text).not.toContain('Singapore');
    expect(contentHtml('<header>Menu Kaunas</header><p>Only body text about Vilnius, long enough to stand as the page content on its own.</p><aside>Riga</aside>')).not.toMatch(/Kaunas|Riga/);
  });
  it('finds the publication date in JSON-LD or meta tags', () => {
    expect(publishedAt('<script type="application/ld+json">{"@graph":[{"@type":"WebPage","datePublished":"2025-03-27T12:47:14+00:00"}]}</script>')!.toISOString()).toBe('2025-03-27T12:47:14.000Z');
    expect(publishedAt('<meta property="article:published_time" content="2026-01-05T08:00:00Z">')!.toISOString()).toBe('2026-01-05T08:00:00.000Z');
    expect(publishedAt('<p>none</p>')).toBeUndefined();
  });
});

describe('dates without a time', () => {
  const ref = new Date('2026-10-20T00:00:00Z');
  it('reads a midnight-to-midnight range as whole days (Innovation Agency headers)', () => {
    const w = parseLtDate('Renginiai 2026-11-09 00:00 – 2026-11-11 00:00 Kelnas, Vokietija Mokamas', ref)!;
    expect(w.allDay).toBe(true);
    expect(w.startsAt.toISOString()).toBe('2026-11-09T07:00:00.000Z');
    expect(w.endsAt!.toISOString()).toBe('2026-11-11T16:00:00.000Z');
  });
  it('keeps a real time range and never reads the year as the end hour', () => {
    const w = parseLtDate('Renginiai 2026-11-05 10:00 – 16:00 „Spiečius“ Šakiuose', ref)!;
    expect([w.allDay, w.startsAt.toISOString(), w.endsAt!.toISOString()]).toEqual([false, '2026-11-05T08:00:00.000Z', '2026-11-05T14:00:00.000Z']);
    expect(parseLtDate('Data: 2026-11-05 10:00 - 2026-11-06 12:00', ref)!.endsAt!.toISOString()).toBe('2026-11-06T10:00:00.000Z');
  });
  it('reads times written with a dot and never invents an impossible hour', () => {
    const w = parseLtDate('Lapkričio 12 d. 14.30 val. kviečiame dalyvauti diskusijoje', ref)!;
    expect([w.allDay, w.startsAt.toISOString()]).toEqual([false, '2026-11-12T12:30:00.000Z']);
    const r = parseLtDate('Lapkričio 19 d. 9.30–10.30 val. nuotolinis seminaras', ref)!;
    expect([r.startsAt.toISOString(), r.endsAt!.toISOString()]).toEqual(['2026-11-19T07:30:00.000Z', '2026-11-19T08:30:00.000Z']);
    const odd = parseLtDate('Lapkričio 12 d. 30 val. trukmės kursai', ref)!;
    expect(odd.allDay).toBe(true);
    expect(Number.isNaN(odd.startsAt.getTime())).toBe(false);
  });
  it('treats a JSON-LD day from 00:00 to 23:59:59 as all day, whatever the offset says', () => {
    const page = (start: string, end: string) => `<script type="application/ld+json">{"@type":"Event","name":"Partnerystės dienos","startDate":"${start}","endDate":"${end}"}</script>`;
    const e = parseEventPage(page('2026-11-06T00:00:00+00:00', '2026-11-13T23:59:59+00:00'), 'https://infobalt.lt/event/x/');
    expect([e.allDay, e.startsAt, e.endsAt]).toEqual([true, '2026-11-06T07:00:00.000Z', '2026-11-13T16:00:00.000Z']);
    const timed = parseEventPage(page('2026-11-24T13:00:00+02:00', '2026-11-24T17:00:00+02:00'), 'https://infobalt.lt/event/y/');
    expect([timed.allDay, timed.startsAt]).toEqual([false, '2026-11-24T11:00:00.000Z']);
  });
});

describe('places named in Lithuanian', () => {
  const now = new Date('2026-10-20T00:00:00Z');
  const item = (city: string | undefined) => ({ externalId: 'x', title: 't', startsAt: new Date('2026-11-09T07:00:00Z'), city, isOnline: false, text: '' });
  it('holds events abroad instead of taking Vilnius from the page footer', () => {
    expect(detectCity('2026-11-03 00:00 – 2026-11-04 00:00 Berlynas Nemokamas … Juozo Balčikonio g. 3, Vilnius')).toBe('Berlin');
    expect(detectCity('verslo misija į Diuseldorfą')).toBe('Düsseldorf');
    expect(detectCity('Kelnas, Vokietija')).toBe('Cologne');
    expect(detectCity('Varšuva Mokamas')).toBe('Warsaw');
    expect(evaluate(item('Berlin'), now)).toEqual({ ok: false, reason: 'Outside the Baltics (Berlin)' });
  });
  it('publishes events in smaller towns under the town, not under Vilnius from the footer', () => {
    expect(detectCity('„Spiečius“ Šakiuose, Bažnyčios g. 4 … Vilnius, Lietuva')).toBe('Šakiai');
    expect(detectCity('Molėtai, Vilniaus g. 1')).toBe('Molėtai');
    expect(evaluate(item('Šakiai'), now)).toEqual({ ok: true });
  });
  it('takes the city of a university branch, not the city in the university name', () => {
    expect(detectCity('Vilniaus universiteto Šiaulių akademijos I rūmuose (P. Višinskio g. 25, Šiauliai)')).toBe('Šiauliai');
    expect(detectCity('Vilniaus universiteto Kauno fakulteto salėje')).toBe('Kaunas');
    expect(detectCity('Vilniaus universitete, Universiteto g. 3')).toBe('Vilnius');
  });
  it('does not read street names as towns', () => {
    expect(detectCity('Trakų g. 7, Vilnius')).toBe('Vilnius');
    expect(detectCity('Varšuvos g. 3, Vilnius')).toBe('Vilnius');
    expect(detectCity('Nidoje, Kuršių nerijoje')).toBe('Neringa');
  });
});
