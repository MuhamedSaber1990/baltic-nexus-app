import { describe, expect, it } from 'vitest';
import { parseRobots } from '../src/events/adapters/robots.js';
import { cleanUrl, collectLinks, nextListing } from '../src/events/adapters/crawl.js';
import { parseLtDate } from '../src/events/adapters/text.js';
import { contentHtml, placeFromMarkup, publishedAt } from '../src/events/page-reader.js';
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
