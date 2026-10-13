import MiniSearch from 'minisearch';

/** A help article: front matter (title, url) and one section per "## " heading. */
export interface Article { slug: string; locale: string; title: string; url: string; sections: { heading: string; text: string }[] }

export interface Chunk { id: string; slug: string; locale: string; title: string; url: string; ordinal: number; heading: string; text: string; embedding: number[] }

export function parseArticle(slug: string, locale: string, md: string): Article {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(md);
  const meta = Object.fromEntries((fm?.[1] ?? '').split('\n').map((l) => l.split(/:\s*/, 2) as [string, string]).filter(([k, v]) => k && v));
  const body = fm ? md.slice(fm[0].length) : md;
  const sections = body.split(/^## /m).slice(1).map((s) => {
    const nl = s.indexOf('\n');
    return { heading: s.slice(0, nl).trim(), text: s.slice(nl + 1).trim() };
  }).filter((s) => s.heading && s.text);
  return { slug, locale, title: meta.title ?? slug, url: meta.url ?? '/', sections };
}

/** The text a section is searched and embedded by: article title, question and answer. */
export const chunkText = (c: Pick<Chunk, 'title' | 'heading' | 'text'>) => `${c.title}. ${c.heading}\n${c.text}`;

export function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i]! * b[i]!; na += a[i]! * a[i]!; nb += b[i]! * b[i]!; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Reciprocal rank fusion: each ranking adds 1 / (k + rank) for the items it contains. */
export function fuse(rankings: string[][], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const ranking of rankings) ranking.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1)));
  return scores;
}

/** Below this similarity a section is not counted as a meaning match (multilingual-e5 scores sit high, around 0.7-0.9). */
export const MIN_COSINE = 0.8;

/**
 * Finds the help sections that answer a question by combining a word index (BM25 with typo tolerance) and,
 * when available, meaning similarity. The same section exists in English and Lithuanian; the reader's
 * language wins when both match.
 */
export class KnowledgeIndex {
  private readonly words: MiniSearch<Chunk>;
  private readonly byId: Map<string, Chunk>;

  constructor(readonly chunks: Chunk[]) {
    this.byId = new Map(chunks.map((c) => [c.id, c]));
    this.words = new MiniSearch<Chunk>({ fields: ['title', 'heading', 'text'], storeFields: [], searchOptions: { boost: { heading: 3, title: 1.5 }, fuzzy: 0.2, prefix: true, combineWith: 'OR' } });
    this.words.addAll(chunks);
  }

  search(query: string, locale: string, queryEmbedding: number[] | null, limit = 4): Chunk[] {
    const byWords = this.words.search(query).map((r) => String(r.id));
    const byMeaning = queryEmbedding
      ? this.chunks.map((c) => ({ id: c.id, s: cosine(queryEmbedding, c.embedding) })).filter((x) => x.s >= MIN_COSINE).sort((a, b) => b.s - a.s).map((x) => x.id)
      : [];
    const fused = [...fuse([byWords.slice(0, 20), byMeaning.slice(0, 20)])].sort((a, b) => b[1] - a[1]);
    const picked = new Map<string, Chunk>();
    for (const [id] of fused) {
      const c = this.byId.get(id)!;
      const key = `${c.slug}#${c.ordinal}`;
      if (picked.has(key)) continue;
      // Prefer the reader's language version of the same section.
      const twin = c.locale === locale ? c : this.chunks.find((o) => o.slug === c.slug && o.ordinal === c.ordinal && o.locale === locale);
      picked.set(key, twin ?? c);
      if (picked.size >= limit) break;
    }
    return [...picked.values()];
  }
}
