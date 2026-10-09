import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ZodType } from 'zod';
import { PrismaService } from '../prisma.service.js';
import { config } from '../config.js';
import type { Prisma } from '../generated/prisma/client.js';

const TIMEOUT_MS = 8000;
const PAUSE_AFTER_ERROR_MS = 10 * 60_000;

/**
 * A second opinion from an open model on Groq's free API. Inputs must never contain personal data
 * (names, emails, bios): callers send event texts or taxonomy keywords only. Answers are cached by a
 * hash of the input, one call runs at a time, a daily budget caps usage, and after a rate-limit or
 * server error the service pauses. When it can't answer it returns null and the algorithm decides alone.
 */
@Injectable()
export class GroqService {
  private readonly log = new Logger('Groq');
  private pausedUntil = 0;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private readonly prisma: PrismaService) {}

  enabled() { return !!config().GROQ_API_KEY; }

  hash(kind: string, input: unknown) {
    return createHash('sha256').update(`${kind}:${config().GROQ_MODEL}:${JSON.stringify(input)}`).digest('hex');
  }

  /** The cached answer for this input, without calling the model. */
  async cached<T>(kind: string, input: unknown, schema: ZodType<T>): Promise<T | null> {
    const row = await this.prisma.aiOpinion.findUnique({ where: { kind_inputHash: { kind, inputHash: this.hash(kind, input) } } });
    const parsed = row ? schema.safeParse(row.output) : null;
    return parsed?.success ? parsed.data : null;
  }

  async ask<T>(kind: string, input: unknown, prompt: { system: string; user: string }, schema: ZodType<T>): Promise<T | null> {
    const hit = await this.cached(kind, input, schema);
    if (hit) return hit;
    if (!this.enabled() || Date.now() < this.pausedUntil) return null;
    const run = this.queue.then(() => this.call(kind, input, prompt, schema));
    this.queue = run.catch(() => null);
    return run;
  }

  private async call<T>(kind: string, input: unknown, prompt: { system: string; user: string }, schema: ZodType<T>): Promise<T | null> {
    const c = config();
    const since = new Date(); since.setUTCHours(0, 0, 0, 0);
    if ((await this.prisma.aiOpinion.count({ where: { createdAt: { gte: since } } })) >= c.GROQ_DAILY_BUDGET) return null;
    const started = Date.now();
    try {
      const res = await fetch(`${c.GROQ_BASE_URL}/chat/completions`, {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { authorization: `Bearer ${c.GROQ_API_KEY}`, 'content-type': 'application/json' },
        // gpt-oss models reason before answering; low effort keeps the reasoning short so the JSON answer fits.
        body: JSON.stringify({ model: c.GROQ_MODEL, temperature: 0, max_tokens: 600, response_format: { type: 'json_object' }, ...(c.GROQ_MODEL.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
          messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }] }),
      });
      if (res.status === 429 || res.status >= 500) {
        const wait = Number(res.headers.get('retry-after')) * 1000;
        this.pausedUntil = Date.now() + Math.max(PAUSE_AFTER_ERROR_MS, Number.isFinite(wait) ? wait : 0);
        this.log.warn(`Groq answered ${res.status}; pausing second opinions for ${Math.round((this.pausedUntil - Date.now()) / 60_000)} min`);
        return null;
      }
      if (!res.ok) { this.log.warn(`Groq answered ${res.status}`); return null; }
      const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      const parsed = schema.safeParse(JSON.parse(body.choices?.[0]?.message?.content ?? 'null'));
      if (!parsed.success) return null;
      await this.prisma.aiOpinion.upsert({ where: { kind_inputHash: { kind, inputHash: this.hash(kind, input) } }, update: {},
        create: { kind, inputHash: this.hash(kind, input), model: c.GROQ_MODEL, output: parsed.data as Prisma.InputJsonValue, latencyMs: Date.now() - started } });
      return parsed.data;
    } catch (e) {
      this.log.warn(`Groq call failed: ${String(e).slice(0, 160)}`);
      return null;
    }
  }
}
