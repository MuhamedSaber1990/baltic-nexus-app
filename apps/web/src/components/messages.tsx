'use client';
import Link from 'next/link';
import { Icon } from './icon';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { fmtDate, fmtDateTime, fmtTime } from '@/lib/format';
import { ROLE_NAMES } from '@/lib/directory';
import { useLive, useSession, useToast } from './providers';
import { Empty, Loading } from './ui';
import { MeetingForm } from './meeting-form';
import { AddToCalendar } from './add-to-calendar';
import { useT } from '@/lib/i18n';

export interface ConversationRow { id: string; person?: { id: string; displayName: string; accountType: string }; lastMessageAt: string; unread: number; last: { mine: boolean; text: string; at: string } | null }
interface Msg { id: string; mine: boolean; body: string; createdAt: string; attachments: { id: string; filename: string; mimeType: string; sizeBytes: number }[] }
interface ChatMeeting { id: string; startsAt: string; endsAt: string; mode: string; location: string | null; onlineUrl: string | null; note: string | null; status: string; createdAt: string; mine: boolean; cancelledByMe: boolean }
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
  const t = useT();
  const toast = useToast();
  const { refresh } = useSession();
  const { data, reload } = useApi<Thread>(`/conversations/${id}`);
  const { data: meetings, reload: reloadMeetings } = useApi<ChatMeeting[]>(`/conversations/${id}/meetings`);
  useLive(['meeting'], useCallback(() => reloadMeetings(), [reloadMeetings]));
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
        {data.canSend && <MeetingForm inviteeId={data.person.id} name={data.person.displayName.split(' ')[0]!} onDone={reloadMeetings} />}
      </div>
      <div className="chat-body" aria-live="polite">
        {timeline(data.messages, meetings ?? []).map((item, i, all) => {
          const d = fmtDate(item.at);
          const showDay = i === 0 || fmtDate(all[i - 1]!.at) !== d;
          if (item.kind === 'meeting') return <div key={`m-${item.m.id}`}>{showDay && <div className="chat-day">{d}</div>}<ChatMeetingCard m={item.m} name={data.person.displayName} onChange={reloadMeetings} /></div>;
          const m = item.m;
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
          <textarea id="chat-text" className="field" placeholder={t('Write a message')} aria-label={t('Write a message')} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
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

type TimelineItem = { kind: 'message'; at: string; m: Msg } | { kind: 'meeting'; at: string; m: ChatMeeting };

/** Messages and meetings in one timeline; meetings sit where they were proposed. Only meetings within the loaded messages' span are shown when older messages exist. */
function timeline(messages: Msg[], meetings: ChatMeeting[]): TimelineItem[] {
  const oldest = messages.length >= 50 ? messages[0]!.createdAt : null;
  const items: TimelineItem[] = [...messages.map((m) => ({ kind: 'message' as const, at: m.createdAt, m })),
    ...meetings.filter((m) => !oldest || m.createdAt >= oldest).map((m) => ({ kind: 'meeting' as const, at: m.createdAt, m }))];
  return items.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
}

const MEETING_TONE: Record<string, string> = { PROPOSED: 'warn', ACCEPTED: 'ok', DECLINED: 'bad', CANCELLED: 'bad' };
const MEETING_TEXT: Record<string, string> = { PROPOSED: 'Waiting for an answer', ACCEPTED: 'Confirmed', DECLINED: 'Declined', CANCELLED: 'Cancelled' };

/** A meeting inside the conversation, with the actions each person has. */
function ChatMeetingCard({ m, name, onChange }: { m: ChatMeeting; name: string; onChange: () => void }) {
  const t = useT();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const open = m.status === 'PROPOSED' || m.status === 'ACCEPTED';
  async function act(action: string, done: string) {
    setBusy(true);
    try { await api(`/meetings/${m.id}/${action}`, { method: 'POST' }); toast(done); onChange(); } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  const place = m.mode === 'ONLINE' ? t('Video call') : m.location || t('Place to be agreed');
  return (
    <div className={`chatmeeting ${m.mine ? 'mine' : ''} ${open ? '' : 'closed'}`}>
      <div className="between">
        <b className="row" style={{ gap: 6 }}><Icon name="calendar" size={15} />{m.mine ? t('You proposed a meeting') : t('{name} proposed a meeting', { name: name.split(' ')[0]! })}</b>
        <span className={`badge ${MEETING_TONE[m.status] ?? ''}`}>{t(MEETING_TEXT[m.status] ?? m.status)}</span>
      </div>
      <div className="small">{fmtDate(m.startsAt, { weekday: 'long', day: 'numeric', month: 'long' })} · {fmtTime(m.startsAt)}–{fmtTime(m.endsAt)}</div>
      <div className="small muted">{m.mode === 'ONLINE' && m.onlineUrl && open ? <a href={m.onlineUrl} target="_blank" rel="noopener noreferrer">{place} ↗</a> : place}{m.note ? ` · “${m.note}”` : ''}</div>
      {open && <div className="row" style={{ marginTop: 6 }}>
        {m.status === 'PROPOSED' && !m.mine && <><button className="btn small" disabled={busy} onClick={() => act('accept', t('Meeting accepted.'))}>{t('Accept')}</button>
          <button className="btn small secondary" disabled={busy} onClick={() => act('decline', t('Meeting declined.'))}>{t('Decline')}</button></>}
        <AddToCalendar icsPath={`/meetings/${m.id}/ics`} item={{ title: t('Meeting with {name}', { name }), startsAt: m.startsAt, endsAt: m.endsAt, details: m.note, location: m.mode === 'ONLINE' ? m.onlineUrl : m.location }} />
        <button className="textbtn danger" disabled={busy} onClick={() => act('cancel', t('Meeting cancelled.'))}>{t('Cancel meeting')}</button>
      </div>}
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
