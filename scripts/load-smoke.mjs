#!/usr/bin/env node
// Load smoke test: hits the busiest read endpoints with a fixed number of parallel clients for a while and
// reports throughput, latency percentiles and errors per endpoint. No dependencies (Node 22+ fetch).
//
//   node scripts/load-smoke.mjs --base http://localhost:4000 --concurrency 25 --seconds 30
//   node scripts/load-smoke.mjs --base https://api.balticnexus.dpdns.org --concurrency 2 --seconds 60 --rate 4
//
// --rate caps total requests per second (use it against production: the API allows 300 requests per minute
// per IP, so stay under 5/s). 429 answers are counted separately from errors. Exits 1 when more than 1% of
// requests fail or the overall p95 is above --p95 milliseconds (default 800).

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const base = (args.base ?? 'http://localhost:4000').replace(/\/$/, '');
const concurrency = Number(args.concurrency ?? 10);
const seconds = Number(args.seconds ?? 20);
const rate = args.rate ? Number(args.rate) : Infinity;
const p95Limit = Number(args.p95 ?? 800);

async function discover() {
  const r = await fetch(`${base}/api/events`);
  if (!r.ok) throw new Error(`Could not list events at ${base} (${r.status})`);
  const body = await r.json();
  const items = Array.isArray(body) ? body : body.items ?? body.events ?? [];
  return items.map((e) => e.id).filter(Boolean);
}

const pct = (sorted, p) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;

async function main() {
  const ids = await discover();
  const paths = [
    { name: 'health', path: () => '/api/health' },
    { name: 'events list', path: () => '/api/events' },
    { name: 'events search', path: () => '/api/events?q=startup' },
    { name: 'taxonomy', path: () => '/api/meta/taxonomy' },
    ...(ids.length ? [{ name: 'event detail', path: () => `/api/events/${ids[Math.floor(Math.random() * ids.length)]}` }] : []),
  ];
  const stats = new Map(paths.map((p) => [p.name, { times: [], ok: 0, limited: 0, failed: 0, statuses: {} }]));
  const end = Date.now() + seconds * 1000;
  const gap = Number.isFinite(rate) ? 1000 / rate : 0;
  let nextSlot = Date.now();
  let n = 0;

  console.log(`Load smoke: ${base}, ${concurrency} clients, ${seconds}s${Number.isFinite(rate) ? `, max ${rate}/s` : ''}, ${ids.length} events found`);
  async function client() {
    while (Date.now() < end) {
      if (gap) {
        const wait = nextSlot - Date.now();
        nextSlot = Math.max(nextSlot, Date.now()) + gap;
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        if (Date.now() >= end) break;
      }
      const p = paths[n++ % paths.length];
      const s = stats.get(p.name);
      const t = performance.now();
      try {
        const res = await fetch(base + p.path(), { headers: { accept: 'application/json' } });
        await res.arrayBuffer();
        s.times.push(performance.now() - t);
        s.statuses[res.status] = (s.statuses[res.status] ?? 0) + 1;
        if (res.status === 429) s.limited++; else if (res.ok) s.ok++; else s.failed++;
      } catch {
        s.failed++;
        s.statuses.network = (s.statuses.network ?? 0) + 1;
      }
    }
  }
  const started = Date.now();
  await Promise.all(Array.from({ length: concurrency }, client));
  const elapsed = (Date.now() - started) / 1000;

  const all = [];
  let ok = 0, limited = 0, failed = 0;
  console.log('\nendpoint         requests   ok  429  err    p50    p95    p99  (ms)');
  for (const [name, s] of stats) {
    const sorted = [...s.times].sort((a, b) => a - b);
    all.push(...sorted); ok += s.ok; limited += s.limited; failed += s.failed;
    const total = s.ok + s.limited + s.failed;
    console.log(`${name.padEnd(16)} ${String(total).padStart(8)} ${String(s.ok).padStart(4)} ${String(s.limited).padStart(4)} ${String(s.failed).padStart(4)} ${pct(sorted, 50).toFixed(0).padStart(6)} ${pct(sorted, 95).toFixed(0).padStart(6)} ${pct(sorted, 99).toFixed(0).padStart(6)}${s.failed ? `  statuses ${JSON.stringify(s.statuses)}` : ''}`);
  }
  all.sort((a, b) => a - b);
  const total = ok + limited + failed;
  const p95 = pct(all, 95);
  console.log(`\nTotal ${total} requests in ${elapsed.toFixed(1)}s = ${(total / elapsed).toFixed(1)}/s · ok ${ok} · rate-limited ${limited} · failed ${failed} · p50 ${pct(all, 50).toFixed(0)} ms · p95 ${p95.toFixed(0)} ms · p99 ${pct(all, 99).toFixed(0)} ms`);
  const bad = failed / Math.max(1, total) > 0.01 || p95 > p95Limit;
  console.log(bad ? `FAIL: more than 1% errors or p95 above ${p95Limit} ms` : 'PASS');
  process.exit(bad ? 1 : 0);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
