'use client';
import { ApiError, apiUrl } from './api';

export interface Citation { n: number; title: string; heading: string; url: string }
export type AssistantEvent =
  | { type: 'meta'; conversationId: string }
  | { type: 'tool'; name: string }
  | { type: 'token'; text: string }
  | { type: 'handoff'; subject: string; summary: string }
  | { type: 'done'; messageId: string; citations: Citation[]; fallback: boolean }
  | { type: 'error'; message: string };

/** Sends a question and calls onEvent for each line of the streamed answer (newline-delimited JSON). */
export async function askAssistant(conversationId: string, text: string, onEvent: (e: AssistantEvent) => void, signal?: AbortSignal) {
  const res = await fetch(apiUrl(`/chat/conversations/${conversationId}/messages`), {
    method: 'POST', credentials: 'include', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }),
  });
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({})) as { message?: string };
    throw new ApiError(res.status, body.message ?? `Request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) onEvent(JSON.parse(line) as AssistantEvent);
    }
  }
  if (buffer.trim()) onEvent(JSON.parse(buffer) as AssistantEvent);
}
