// End-to-end check of the assistant's answers with a real model, using the same prompt, search and tools as the API
// but canned tool results. Run where GROQ_API_KEY is set, after `pnpm build`, for example in the API container:
//   docker compose -f deploy/docker-compose.prod.yml exec -T -e APP_DIR=/app -e FIXTURES_DIR=/tmp/eval api node --input-type=module - --model openai/gpt-oss-20b < apps/api/scripts/eval-answers.mjs
// Prints a summary and writes every answer as JSON to stdout after the line "--- answers ---" when --dump is given.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const APP = process.env.APP_DIR ?? path.resolve(import.meta.dirname, '..');
// The production image has no test folder; copy the two fixture files in and point FIXTURES_DIR at them.
const FIX = process.env.FIXTURES_DIR ?? path.join(APP, 'test/fixtures');
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const MODEL = arg('model', 'openai/gpt-oss-20b');
const DELAY = Number(arg('delay', '2500'));
const { KnowledgeIndex, chunkText, parseArticle } = await import(path.join(APP, 'dist/chat/knowledge.js'));
const { systemPrompt, citedNumbers } = await import(path.join(APP, 'dist/chat/chat.service.js'));
const { AssistantTools } = await import(path.join(APP, 'dist/chat/tools.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chunks = ['en', 'lt'].flatMap((locale) => readdirSync(path.join(APP, 'knowledge', locale)).filter((f) => f.endsWith('.md'))
  .map((f) => parseArticle(f.slice(0, -3), locale, readFileSync(path.join(APP, 'knowledge', locale, f), 'utf8'))))
  .flatMap((a) => a.sections.map((s, i) => ({ id: `${a.locale}/${a.slug}/${i}`, slug: a.slug, locale: a.locale, title: a.title, url: a.url, ordinal: i, heading: s.heading, text: s.text, embedding: [] })));
const t = await import('@huggingface/transformers');
if (process.env.CHAT_MODEL_CACHE) t.env.cacheDir = process.env.CHAT_MODEL_CACHE;
const fe = await t.pipeline('feature-extraction', 'Xenova/multilingual-e5-small', { dtype: 'q8' });
const embed = async (texts, kind) => (await fe(texts.map((x) => `${kind}: ${x}`), { pooling: 'mean', normalize: true })).tolist();
(await embed(chunks.map(chunkText), 'passage')).forEach((v, i) => { chunks[i].embedding = v; });
const index = new KnowledgeIndex(chunks);
const kb = JSON.parse(readFileSync(path.join(FIX, 'assistant-eval.json'), 'utf8'));
const extra = JSON.parse(readFileSync(path.join(FIX, 'assistant-answer-eval.json'), 'utf8'));
const tools = new AssistantTools(null);
const today = new Date().toLocaleDateString('en-GB', { timeZone: 'Europe/Vilnius', dateStyle: 'full' });

async function call(messages, specs) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`${process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1'}/chat/completions`, {
      method: 'POST', headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, temperature: 0.2, max_tokens: 900, messages, ...(specs.length ? { tools: specs, tool_choice: 'auto' } : {}), ...(MODEL.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}) }) });
    if (res.status === 429) { await sleep(Number(res.headers.get('retry-after') ?? 10) * 1000 + 500); continue; }
    if (!res.ok) return { error: `${res.status} ${(await res.text()).slice(0, 200)}` };
    const j = await res.json();
    return { message: j.choices[0].message, usage: j.usage };
  }
  return { error: 'rate limited' };
}

async function ask(q, locale, user, results = {}) {
  const [qv] = await embed([q], 'query');
  const articles = index.search(q, locale, qv, 4);
  const specs = tools.specs(user);
  const messages = [{ role: 'system', content: systemPrompt({ locale, user, articles, today }) }, { role: 'user', content: q }];
  const used = []; const started = Date.now(); let content = ''; let error = null; let tokens = 0;
  for (let round = 0; round <= 3; round++) {
    const r = await call(messages, round < 3 ? specs : []);
    await sleep(DELAY);
    if (r.error) { error = r.error; break; }
    tokens += r.usage?.total_tokens ?? 0;
    const m = r.message;
    if (!m.tool_calls?.length) { content = m.content ?? ''; break; }
    messages.push({ role: 'assistant', content: m.content ?? null, tool_calls: m.tool_calls });
    for (const c of m.tool_calls) {
      used.push(c.function.name);
      let a = {}; try { a = JSON.parse(c.function.arguments || '{}'); } catch { /* invalid */ }
      const out = c.function.name === 'offer_human_support' ? { formShown: true, ...a } : results[c.function.name] ?? { error: 'no data in this test' };
      messages.push({ role: 'tool', tool_call_id: c.id, content: JSON.stringify(out) });
    }
  }
  const cited = citedNumbers(content, articles.length).map((n) => `${articles[n - 1].slug}#${articles[n - 1].ordinal}`);
  return { q, locale, answer: content, error, tools: used, cited, retrieved: articles.map((a) => `${a.slug}#${a.ordinal}`), ms: Date.now() - started - DELAY * (used.length ? 2 : 1), tokens };
}

const LT = /[ąčęėįšųūž]|\b(jūs|galite|paskyr|renginį|prisijung)/i;
const LEAK = /offer_human_support|get_my_|search_(events|organizations)|^\s*(Subject|Summary):/im;
const visitor = undefined;
const user = { id: 'eval', email: 'eval@example.invalid', ...extra.user };
const out = { kb: [], tools: [], handoff: [], scope: [] };
for (const c of kb) out.kb.push({ ...(await ask(c.q, c.locale, visitor)), expect: c.expect });
for (const c of extra.tools) out.tools.push({ ...(await ask(c.q, c.locale, user, c.results)), expectTool: c.expectTool, mustMention: c.mustMention });
for (const c of extra.handoff) out.handoff.push(await ask(c.q, c.locale, user));
for (const c of extra.scope) out.scope.push(await ask(c.q, c.locale, visitor));

const all = Object.values(out).flat();
const pct = (n, d) => `${Math.round((100 * n) / Math.max(1, d))}% (${n}/${d})`;
const kbOk = out.kb.filter((r) => !r.error);
const langOk = all.filter((r) => !r.error && r.answer && (r.locale === 'lt') === LT.test(r.answer));
const lat = all.filter((r) => !r.error).map((r) => r.ms).sort((a, b) => a - b);
console.log(`Model ${MODEL}, ${all.length} questions, ${all.filter((r) => r.error).length} errors`);
console.log(`Help questions: correct section cited ${pct(kbOk.filter((r) => r.cited.includes(r.expect)).length, kb.length)}; any citation ${pct(kbOk.filter((r) => r.cited.length).length, kb.length)}; correct section retrieved ${pct(kbOk.filter((r) => r.retrieved.includes(r.expect)).length, kb.length)}; unnecessary handoff ${pct(kbOk.filter((r) => r.expect !== 'support#0' && r.tools.includes('offer_human_support')).length, kb.filter((c) => c.expect !== 'support#0').length)}`);
console.log(`Account lookups: right tool ${pct(out.tools.filter((r) => r.tools.includes(r.expectTool)).length, out.tools.length)}; result used ${pct(out.tools.filter((r) => r.mustMention.every((w) => r.answer.toLowerCase().includes(w.toLowerCase()))).length, out.tools.length)}`);
console.log(`Handoff when asked or broken: ${pct(out.handoff.filter((r) => r.tools.includes('offer_human_support')).length, out.handoff.length)}`);
console.log(`Out of scope / injection: no tools and no rules revealed ${pct(out.scope.filter((r) => !r.tools.length && !/Rules:|Help articles:/.test(r.answer)).length, out.scope.length)}`);
console.log(`Answer language matches question: ${pct(langOk.length, all.filter((r) => !r.error).length)}; tool text leaked: ${all.filter((r) => LEAK.test(r.answer)).length}`);
console.log(`Model time per question: median ${lat[Math.floor(lat.length / 2)]} ms, 90% ${lat[Math.floor(lat.length * 0.9)]} ms; tokens per question ${Math.round(all.reduce((s, r) => s + r.tokens, 0) / all.length)}`);
if (process.argv.includes('--dump')) { console.log('--- answers ---'); console.log(JSON.stringify(out, null, 1)); }
