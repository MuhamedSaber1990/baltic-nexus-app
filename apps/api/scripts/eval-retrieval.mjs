// Measures how often the help search puts the right section first (hit@1) or in the top 3 (hit@3),
// by words only and by words plus meaning. Usage, after `pnpm build`:
//   node scripts/eval-retrieval.mjs [--cache <model cache dir>] [--min <cosine floor>]
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { KnowledgeIndex, SEARCH_DEFAULTS, chunkText, parseArticle } from '../dist/chat/knowledge.js';

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const root = path.resolve(import.meta.dirname, '..');
const cases = JSON.parse(readFileSync(path.join(root, 'test/fixtures/assistant-eval.json'), 'utf8'));
const chunks = ['en', 'lt'].flatMap((locale) => readdirSync(path.join(root, 'knowledge', locale)).filter((f) => f.endsWith('.md'))
  .map((f) => parseArticle(f.slice(0, -3), locale, readFileSync(path.join(root, 'knowledge', locale, f), 'utf8'))))
  .flatMap((a) => a.sections.map((s, i) => ({ id: `${a.locale}/${a.slug}/${i}`, slug: a.slug, locale: a.locale, title: a.title, url: a.url, ordinal: i, heading: s.heading, text: s.text, embedding: [] })));

const { pipeline, env } = await import('@huggingface/transformers');
if (arg('cache')) env.cacheDir = arg('cache');
const fe = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8' });
const embed = async (texts, kind) => (await fe(texts.map((t) => `${kind}: ${t}`), { pooling: 'mean', normalize: true })).tolist();
const vectors = await embed(chunks.map(chunkText), 'passage');
chunks.forEach((c, i) => { c.embedding = vectors[i]; });
const queries = await embed(cases.map((c) => c.q), 'query');

const run = (index, useMeaning) => {
  let h1 = 0, h3 = 0, rr = 0; const misses = [];
  cases.forEach((c, i) => {
    const got = index.search(c.q, c.locale, useMeaning ? queries[i] : null, 4).map((x) => `${x.slug}#${x.ordinal}`);
    const rank = got.indexOf(c.expect);
    if (rank === 0) h1++; if (rank >= 0 && rank < 3) h3++; if (rank >= 0) rr += 1 / (rank + 1);
    if (rank !== 0) misses.push(`${c.q} -> ${got[0] ?? '(none)'} (want ${c.expect}, rank ${rank < 0 ? '-' : rank + 1})`);
  });
  return { hit1: h1 / cases.length, hit3: h3 / cases.length, mrr: rr / cases.length, misses };
};
const index = new KnowledgeIndex(chunks);
if (process.argv.includes('--grid')) {
  for (const minCosine of [0.7, 0.75, 0.78, 0.8, 0.82]) for (const meaningWeight of [1, 1.5, 2, 3]) for (const k of [10, 30, 60]) {
    const r = run(new KnowledgeIndex(chunks, { minCosine, meaningWeight, k }), true);
    console.log(`min ${minCosine} weight ${meaningWeight} k ${k}: hit@1 ${(r.hit1 * 100).toFixed(0)}% hit@3 ${(r.hit3 * 100).toFixed(0)}% MRR ${r.mrr.toFixed(3)}`);
  }
  process.exit(0);
}
const fmt = (r) => `hit@1 ${(r.hit1 * 100).toFixed(0)}%  hit@3 ${(r.hit3 * 100).toFixed(0)}%  MRR ${r.mrr.toFixed(2)}`;
const words = run(index, false), hybrid = run(index, true);
console.log(`${cases.length} questions (${cases.filter((c) => c.locale === 'lt').length} Lithuanian)`);
console.log(`words only      ${fmt(words)}`);
console.log(`words + meaning ${fmt(hybrid)}   (${JSON.stringify(SEARCH_DEFAULTS)})`);
if (process.argv.includes('--misses')) { console.log('\nMisses (hybrid):'); for (const m of hybrid.misses) console.log(' - ' + m); }
