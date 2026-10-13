import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cosine, fuse, KnowledgeIndex, parseArticle, type Chunk } from '../src/chat/knowledge.js';
import { citedNumbers, systemPrompt } from '../src/chat/chat.service.js';

const DIR = path.resolve(import.meta.dirname, '../knowledge');
const load = (locale: string) => readdirSync(path.join(DIR, locale)).filter((f) => f.endsWith('.md'))
  .map((f) => parseArticle(f.slice(0, -3), locale, readFileSync(path.join(DIR, locale, f), 'utf8')));
const chunksOf = (...locales: string[]): Chunk[] => locales.flatMap(load).flatMap((a) => a.sections.map((s, i) => ({
  id: `${a.locale}/${a.slug}/${i}`, slug: a.slug, locale: a.locale, title: a.title, url: a.url, ordinal: i, heading: s.heading, text: s.text, embedding: [] })));

describe('Help articles', () => {
  it('parse front matter and one section per heading', () => {
    const a = parseArticle('x', 'en', '---\ntitle: Sign in\nurl: /login\n---\n\n## How?\nWith a code.\n\n## Locked\nWait 15 minutes.\n');
    expect(a).toMatchObject({ title: 'Sign in', url: '/login', sections: [{ heading: 'How?', text: 'With a code.' }, { heading: 'Locked', text: 'Wait 15 minutes.' }] });
  });

  it('exist in English and Lithuanian with the same sections in the same order', () => {
    const en = load('en'), lt = load('lt');
    expect(en.length).toBeGreaterThanOrEqual(9);
    expect(lt.map((a) => a.slug).sort()).toEqual(en.map((a) => a.slug).sort());
    for (const a of en) {
      const twin = lt.find((b) => b.slug === a.slug)!;
      expect(twin.sections.length, a.slug).toBe(a.sections.length);
      expect(twin.url).toBe(a.url);
      expect(a.sections.every((s) => s.text.length > 40)).toBe(true);
    }
  });
});

describe('Finding the right section', () => {
  const index = new KnowledgeIndex(chunksOf('en', 'lt'));
  const top = (q: string, locale = 'en') => index.search(q, locale, null, 3)[0]!;

  it('finds answers by words, with typos', () => {
    expect(top('my sign-in code did not arrive').heading).toMatch(/code did not arrive/i);
    expect(top('acount locked after wrong pasword').heading).toMatch(/locked/i);
    expect(top('what are the trust score tiers').slug).toBe('organizations-and-trust');
    expect(top('how many contact requests per day on ideas').slug).toBe('idea-panel');
    expect(top('delete my account').slug).toBe('privacy-and-data');
  });

  it('answers in the reader’s language when both versions match', () => {
    const c = top('Kaip ištrinti paskyrą?', 'lt');
    expect(c.locale).toBe('lt');
    expect(c.slug).toBe('privacy-and-data');
    // An English question from a Lithuanian reader still gets the Lithuanian section.
    expect(top('delete my account', 'lt').locale).toBe('lt');
  });

  it('never returns the same section twice in two languages', () => {
    const r = index.search('sign in code password', 'en', null, 4);
    expect(new Set(r.map((c) => `${c.slug}#${c.ordinal}`)).size).toBe(r.length);
  });

  it('fuses rankings so items high in both lists win', () => {
    const s = fuse([['a', 'b', 'c'], ['b', 'a', 'd']]);
    expect(s.get('a')).toBeCloseTo(s.get('b')!);
    expect(s.get('a')!).toBeGreaterThan(s.get('c')!);
    expect(s.get('c')!).toBeCloseTo(s.get('d')!);
    expect(cosine([1, 0], [1, 0])).toBe(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([], [1])).toBe(0);
  });
});

describe('Prompt and citations', () => {
  it('reads cited article numbers and ignores ones that do not exist', () => {
    expect(citedNumbers('Use a code [1]. See also [2, 3] and [9].', 3)).toEqual([1, 2, 3]);
    expect(citedNumbers('No sources.', 3)).toEqual([]);
  });

  it('tells visitors apart from signed-in people and numbers the articles', () => {
    const [c] = chunksOf('en');
    const visitor = systemPrompt({ locale: 'lt', user: undefined, articles: [c!], today: 'Monday' });
    expect(visitor).toContain('not signed in');
    expect(visitor).toContain('Answer in Lithuanian');
    expect(visitor).toContain(`[1] ${c!.title}`);
    const user = systemPrompt({ locale: 'en', user: { displayName: 'Rasa', platformRole: 'USER', accountType: 'INVESTOR', status: 'ACTIVE' } as any, articles: [], today: 'Monday' });
    expect(user).toContain('role INVESTOR');
    expect(user).toContain('(no matching help articles)');
  });
});
