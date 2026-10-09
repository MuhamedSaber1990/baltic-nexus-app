'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtTime } from '@/lib/format';
import { ROLE_NAMES } from '@/lib/directory';
import { useLive, useSession, useToast } from './providers';
import { Empty, Loading } from './ui';
import { MeetingForm } from './meeting-form';

export interface ConversationRow { id: string; person?: { id: string; displayName: string; accountType: string }; lastMessageAt: string; unread: number; last: { mine: boolean; text: string; at: string } | null }
interface Msg { id: string; mine: boolean; body: string; createdAt: string; attachments: { id: string; filename: string; mimeType: string; sizeBytes: number }[] }
interface Thread { id: string; person: { id: string; displayName: string; accountType: string; profile: { headline: string | null } | null }; otherLastReadAt: string; canSend: boolean; messages: Msg[] }

export function ConversationList({ activeId }: { activeId?: string }) {
  const { data, reload } = useApi<ConversationRow[]>('/conversations');
  useLive(['message', 'read'], useCallback(() => reload(), [reload]));
  if (!data) return <Loading />;
  if (!data.length) return <p className="small muted" style={{ padding: 12 }}>No conversations yet. Connect with someone to start one.</p>;
  return (
    <div className="list">{data.map((c) => (
      <Link key={c.id} href={`/messages/${c.id}`} className={`listrow ${c.id === activeId ? 'active' : ''}`} style={{ display: 'block', color: 'inherit', textDecoration: 'none', background: c.id === activeId ? 'var(--pale)' : undefined }}>
        <div className="between"><b>{c.person?.displayName ?? 'Deleted user'}</b>{c.unread > 0 ? <span className="badge ok">{c.unread}</span> : <span className="small muted">{c.last ? fmtDate(c.last.at, { day: 'numeric', month: 'short' }) : ''}</span>}</div>
        <div className="small muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.last ? `${c.last.mine ? 'You: ' : ''}${c.last.text}` : 'No messages yet'}</div>
      </Link>))}</div>
  );
}

export function ConversationView({ id }: { id: string }) {
  const toast = useToast();
  const { refresh } = useSession();
  const { data, reload } = useApi<Thread>(`/conversations/${id}`);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useLive(['message', 'read'], useCallback((e: { conversationId?: string }) => { if (e.conversationId === id) reload(); }, [id, reload]));
  const lastId = data?.messages.at(-1)?.id;
  const hasUnread = !!data?.messages.some((m) => !m.mine);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [lastId]);
  useEffect(() => { if (lastId && hasUnread) void api(`/conversations/${id}/read`, { method: 'POST' }).then(() => refresh()); }, [id, lastId, hasUnread, refresh]);
  if (!data) return <Loading />;

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() && !file) return;
    setBusy(true);
    try {
      if (file) {
        const fd = new FormData(); fd.append('body', text); fd.append('file', file);
        const r = await fetch(apiUrl(`/conversations/${id}/messages`), { method: 'POST', body: fd, credentials: 'include' });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? 'The file could not be sent.');
      } else await api(`/conversations/${id}/messages`, { method: 'POST', json: { body: text } });
      setText(''); setFile(null); reload();
    } catch (x) { toast((x as Error).message, 'error'); } finally { setBusy(false); }
  }
  async function download(attId: string) {
    try { const r = await api<{ url: string }>(`/conversations/${id}/attachments/${attId}`); window.location.assign(r.url); } catch (x) { toast((x as Error).message, 'error'); }
  }
  const seen = new Date(data.otherLastReadAt);
  const lastMine = [...data.messages].reverse().find((m) => m.mine);
  return (
    <div className="chat">
      <div className="chat-head between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span><Link href={`/people/${data.person.id}`} style={{ color: 'inherit' }}><b>{data.person.displayName}</b></Link>
          <span className="small muted"> · {ROLE_NAMES[data.person.accountType]}{data.person.profile?.headline ? ` · ${data.person.profile.headline}` : ''}</span></span>
        {data.canSend && <MeetingForm inviteeId={data.person.id} name={data.person.displayName.split(' ')[0]!} />}
      </div>
      <div className="chat-body" aria-live="polite">
        {data.messages.map((m, i) => {
          const d = fmtDate(m.createdAt);
          const showDay = i === 0 || fmtDate(data.messages[i - 1]!.createdAt) !== d;
          return (
            <div key={m.id}>
              {showDay && <div className="chat-day">{d}</div>}
              <div className={`bubble ${m.mine ? 'mine' : ''}`}>
                {m.body && <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>}
                {m.attachments.map((a) => <button key={a.id} className="textbtn" onClick={() => download(a.id)}>📎 {a.filename} ({Math.max(1, Math.round(a.sizeBytes / 1024))} KB)</button>)}
                <div className="bubble-time" title={fmtDateTime(m.createdAt)}>{fmtTime(m.createdAt)}{m.id === lastMine?.id && new Date(m.createdAt) <= seen ? ' · Seen' : ''}</div>
              </div>
            </div>);
        })}
        <div ref={end} />
      </div>
      {data.canSend ? (
        <form className="chat-compose" onSubmit={send}>
          <textarea id="chat-text" className="field" placeholder="Write a message" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <label className="textbtn" style={{ cursor: 'pointer' }}>📎 {file ? file.name : 'Attach a file'}<input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
            <button className="btn small" disabled={busy || (!text.trim() && !file)}>Send</button>
          </div>
        </form>
      ) : <p className="small muted" style={{ padding: 12, margin: 0 }}>You are no longer connected, so you can read but not send messages here.</p>}
    </div>
  );
}

export function MessagesShell({ activeId }: { activeId?: string }) {
  return (
    <div className="messages">
      <aside className="panel" style={{ padding: 0, overflow: 'auto' }}><ConversationList activeId={activeId} /></aside>
      <section className="panel" style={{ padding: 0, minWidth: 0 }}>{activeId ? <ConversationView id={activeId} /> : <Empty>Choose a conversation.</Empty>}</section>
    </div>
  );
}
