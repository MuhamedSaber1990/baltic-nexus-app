import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { config } from '../config.js';

const TIMEOUT_MS = 30_000;
const PAUSE_AFTER_ERROR_MS = 2 * 60_000;

export type LlmMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface ToolSpec { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }

export interface LlmTurn { content: string; toolCalls: ToolCall[] }

/**
 * Chat completions on Groq's OpenAI-compatible API, streamed token by token, with tool calls.
 * Unlike the second-opinion client this one carries the asker's own question and records, so it is
 * used only by the support assistant. Returns null when it can't answer (no key, paused, budget, error).
 */
@Injectable()
export class ChatLlmService {
  private readonly log = new Logger('ChatLlm');
  private pausedUntil = 0;
  constructor(private readonly prisma: PrismaService) {}

  available() { return !!config().GROQ_API_KEY && config().CHAT_ENABLED && Date.now() >= this.pausedUntil; }

  async withinBudget() {
    const since = new Date(); since.setUTCHours(0, 0, 0, 0);
    const used = await this.prisma.chatMessage.count({ where: { role: 'ASSISTANT', fallback: false, createdAt: { gte: since } } });
    return used < config().CHAT_DAILY_BUDGET;
  }

  async complete(messages: LlmMessage[], tools: ToolSpec[], onToken: (t: string) => void): Promise<LlmTurn | null> {
    if (!this.available()) return null;
    const c = config();
    try {
      const res = await fetch(`${c.GROQ_BASE_URL}/chat/completions`, {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { authorization: `Bearer ${c.GROQ_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model: c.CHAT_MODEL, temperature: 0.2, max_tokens: 900, stream: true, messages,
          ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
          ...(c.CHAT_MODEL.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}) }),
      });
      if (res.status === 429 || res.status >= 500) {
        const wait = Number(res.headers.get('retry-after')) * 1000;
        this.pausedUntil = Date.now() + Math.max(PAUSE_AFTER_ERROR_MS, Number.isFinite(wait) ? wait : 0);
        this.log.warn(`Groq answered ${res.status}; the assistant quotes help articles for ${Math.round((this.pausedUntil - Date.now()) / 1000)} s`);
        return null;
      }
      if (!res.ok || !res.body) { this.log.warn(`Groq answered ${res.status}: ${(await res.text()).slice(0, 200)}`); return null; }
      return await this.read(res.body, onToken);
    } catch (e) {
      this.log.warn(`Groq call failed: ${String(e).slice(0, 160)}`);
      return null;
    }
  }

  /** Reads the server-sent event stream: text deltas go to onToken, tool call fragments are joined by index. */
  private async read(body: ReadableStream<Uint8Array>, onToken: (t: string) => void): Promise<LlmTurn> {
    const decoder = new TextDecoder();
    let buffer = '', content = '';
    const calls: ToolCall[] = [];
    for await (const bytes of body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(bytes, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        const delta = (JSON.parse(data) as { choices?: { delta?: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[] }).choices?.[0]?.delta;
        if (delta?.content) { content += delta.content; onToken(delta.content); }
        for (const t of delta?.tool_calls ?? []) {
          const call = (calls[t.index] ??= { id: t.id ?? `call_${t.index}`, type: 'function', function: { name: '', arguments: '' } });
          if (t.id) call.id = t.id;
          if (t.function?.name) call.function.name += t.function.name;
          if (t.function?.arguments) call.function.arguments += t.function.arguments;
        }
      }
    }
    return { content, toolCalls: calls.filter(Boolean) };
  }
}
