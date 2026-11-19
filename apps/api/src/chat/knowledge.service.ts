import { Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaService } from '../prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { config } from '../config.js';
import { chunkText, KnowledgeIndex, parseArticle, type Chunk } from './knowledge.js';

/** apps/api/knowledge, from both src/chat (tests) and dist/chat (build). */
export const KNOWLEDGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../knowledge');
const EMBEDDING_MODEL = 'Xenova/multilingual-e5-small';
/** The order a new person reads the help page in. Articles not listed here come last. */
const HELP_ORDER = ['getting-started', 'roles-and-approvals', 'events', 'organizations-and-trust', 'network-meetings-calendar', 'idea-panel', 'go-vilnius-visits', 'privacy-and-data', 'support'];

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): number[][] }>;

/** Turns text into vectors with a small multilingual model that runs on this server. Loaded on first use. */
@Injectable()
export class EmbeddingService {
  private readonly log = new Logger('Embeddings');
  private loading: Promise<Extractor | null> | null = null;

  enabled() { return config().CHAT_EMBEDDINGS === 'local'; }

  private extractor() {
    this.loading ??= (async () => {
      try {
        const t = await import('@huggingface/transformers');
        if (config().CHAT_MODEL_CACHE) t.env.cacheDir = config().CHAT_MODEL_CACHE;
        const started = Date.now();
        const fe = await t.pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8' });
        this.log.log(`Embedding model ready in ${Date.now() - started} ms`);
        return fe as unknown as Extractor;
      } catch (e) {
        this.log.warn(`Embedding model unavailable, searching by words only: ${String(e).slice(0, 200)}`);
        return null;
      }
    })();
    return this.loading;
  }

  /** e5 models expect "query: " and "passage: " prefixes. Returns null when embeddings are off or failed. */
  async embed(texts: string[], kind: 'query' | 'passage'): Promise<number[][] | null> {
    if (!this.enabled() || !texts.length) return null;
    const fe = await this.extractor();
    if (!fe) return null;
    const out = await fe(texts.map((t) => `${kind}: ${t}`), { pooling: 'mean', normalize: true });
    return out.tolist().map((v) => v.map((x) => Math.round(x * 1e5) / 1e5));
  }
}

/** Loads the help articles into the database, embeds changed ones, and keeps a search index in memory. */
@Injectable()
export class KnowledgeService implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger('Knowledge');
  private index: KnowledgeIndex | null = null;
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService, private readonly embeddings: EmbeddingService) {}

  onModuleInit() { this.queue.register('chat.reindex', () => this.reindex().then(() => undefined)); }

  async onApplicationBootstrap() {
    if (!config().CHAT_ENABLED) return;
    // Indexing can take a minute the first time (model download), so it runs as a job.
    try { await this.queue.add('chat.reindex', {}, { jobId: `chat-reindex-${Date.now()}`, attempts: 2 }); }
    catch (e) { this.log.warn(`Could not queue the help index: ${String(e)}`); }
  }

  /** Reads apps/api/knowledge/<locale>/*.md, updates changed articles and removes deleted ones. */
  async reindex() {
    const files = existsSync(KNOWLEDGE_DIR) ? readdirSync(KNOWLEDGE_DIR).flatMap((locale) =>
      existsSync(path.join(KNOWLEDGE_DIR, locale)) && /^[a-z]{2}$/.test(locale)
        ? readdirSync(path.join(KNOWLEDGE_DIR, locale)).filter((f) => f.endsWith('.md')).map((f) => ({ locale, slug: f.slice(0, -3), file: path.join(KNOWLEDGE_DIR, locale, f) }))
        : []) : [];
    const wantEmbeddings = this.embeddings.enabled();
    let changed = 0;
    for (const f of files) {
      const md = readFileSync(f.file, 'utf8');
      const checksum = createHash('sha256').update(md).update(wantEmbeddings ? ':e5' : ':words').digest('hex');
      const existing = await this.prisma.knowledgeDocument.findUnique({ where: { slug_locale: { slug: f.slug, locale: f.locale } } });
      if (existing?.checksum === checksum) continue;
      const a = parseArticle(f.slug, f.locale, md);
      const vectors = await this.embeddings.embed(a.sections.map((s) => chunkText({ title: a.title, ...s })), 'passage');
      await this.prisma.$transaction(async (tx) => {
        const doc = await tx.knowledgeDocument.upsert({ where: { slug_locale: { slug: a.slug, locale: a.locale } },
          update: { title: a.title, url: a.url, checksum }, create: { slug: a.slug, locale: a.locale, title: a.title, url: a.url, checksum } });
        await tx.knowledgeChunk.deleteMany({ where: { documentId: doc.id } });
        await tx.knowledgeChunk.createMany({ data: a.sections.map((s, i) => ({ documentId: doc.id, ordinal: i, heading: s.heading, text: s.text, embedding: vectors?.[i] ?? [] })) });
      });
      changed++;
    }
    const keep = new Set(files.map((f) => `${f.locale}/${f.slug}`));
    const stale = (await this.prisma.knowledgeDocument.findMany({ select: { id: true, slug: true, locale: true } })).filter((d) => !keep.has(`${d.locale}/${d.slug}`));
    if (stale.length) await this.prisma.knowledgeDocument.deleteMany({ where: { id: { in: stale.map((d) => d.id) } } });
    await this.load();
    this.log.log(`Help index: ${files.length} articles, ${changed} updated, ${stale.length} removed`);
    return { articles: files.length, updated: changed, removed: stale.length, sections: this.index?.chunks.length ?? 0 };
  }

  private async load() {
    const rows = await this.prisma.knowledgeChunk.findMany({ include: { document: true }, orderBy: [{ documentId: 'asc' }, { ordinal: 'asc' }] });
    this.index = new KnowledgeIndex(rows.map((r): Chunk => ({ id: r.id, slug: r.document.slug, locale: r.document.locale, title: r.document.title, url: r.document.url,
      ordinal: r.ordinal, heading: r.heading, text: r.text, embedding: r.embedding })));
  }

  /** The articles of one language as they are written, in reading order, for the public help page. */
  articles(locale: string) {
    const dir = path.join(KNOWLEDGE_DIR, locale);
    if (!/^[a-z]{2}$/.test(locale) || !existsSync(dir)) return [];
    const order = (slug: string) => { const i = HELP_ORDER.indexOf(slug); return i < 0 ? HELP_ORDER.length : i; };
    return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => parseArticle(f.slice(0, -3), locale, readFileSync(path.join(dir, f), 'utf8')))
      .sort((a, b) => order(a.slug) - order(b.slug) || a.slug.localeCompare(b.slug)).map(({ slug, title, url, sections }) => ({ slug, title, url, sections }));
  }

  async search(query: string, locale: string, limit = 4): Promise<Chunk[]> {
    if (!this.index) await this.load();
    const [q] = (await this.embeddings.embed([query], 'query')) ?? [null];
    return this.index!.search(query, locale, q ?? null, limit);
  }

  async stats() {
    const [articles, sections] = await Promise.all([this.prisma.knowledgeDocument.count(), this.prisma.knowledgeChunk.count()]);
    return { articles, sections, embeddings: this.embeddings.enabled() };
  }
}
