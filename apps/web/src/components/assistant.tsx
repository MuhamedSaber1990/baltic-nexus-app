'use client';
import Link from 'next/link';
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { askAssistant, type Citation } from '@/lib/assistant';
import { useLocale } from '@/lib/i18n';
import { useSession } from './providers';
import { Icon } from './icon';

interface Msg { key: string; id?: string; role: 'user' | 'assistant'; text: string; citations: Citation[]; tools: string[]; rating?: 1 | -1; fallback?: boolean; pending?: boolean; error?: string }
interface Handoff { subject: string; body: string; email: string; sent?: string; error?: string; busy?: boolean }

const STORE = 'bn_assistant';
const TOOL_LABELS: Record<string, string> = {
  get_my_upcoming_events: 'Checking your events…', get_my_meetings: 'Checking your meetings…', get_my_role_application: 'Checking your application…',
  get_my_notifications: 'Checking your notifications…', search_events: 'Searching events…', search_organizations: 'Searching organizations…', offer_human_support: 'Preparing the support form…',
};

/** Inline formatting the assistant uses: **bold**, citation marks [1] and site paths like /events/123. */
function inline(text: string, cites: Citation[]): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\[\d+(?:\s*,\s*\d+)*\]|(?:^|(?<=[\s(]))\/[a-z][a-z0-9\-/]*[a-z0-9])/g).filter(Boolean).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <b key={i}>{part.slice(2, -2)}</b>;
    const marks = /^\[(\d+(?:\s*,\s*\d+)*)\]$/.exec(part);
    if (marks) return <Fragment key={i}>{marks[1]!.split(',').map((n) => { const c = cites.find((x) => x.n === Number(n.trim())); return c ? <a key={n} className="as-cite" href={c.url} title={`${c.title} — ${c.heading}`}>{n.trim()}</a> : null; })}</Fragment>;
    if (/^\/[a-z]/.test(part)) return <Link key={i} href={part}>{part}</Link>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function Rich({ text, cites }: { text: string; cites: Citation[] }) {
  const blocks = text.trim().split(/\n{2,}/);
  return <>{blocks.map((b, i) => {
    const lines = b.split('\n');
    if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) return <ul key={i}>{lines.map((l, j) => <li key={j}>{inline(l.replace(/^\s*[-*•]\s+/, ''), cites)}</li>)}</ul>;
    return <p key={i}>{lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l, cites)}</Fragment>)}</p>;
  })}</>;
}

export function Assistant() {
  const { me } = useSession();
  const { t, locale } = useLocale();
  const user = me?.user;
  const [open, setOpen] = useState(false);
  const [conversation, setConversation] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const owner = user?.id ?? 'visitor';
  const seq = useRef(0);
  const nextKey = (p: string) => `${p}${++seq.current}`;

  // A different person (signing in or out) starts afresh.
  const [shownFor, setShownFor] = useState(owner);
  if (shownFor !== owner) { setShownFor(owner); setConversation(null); setMessages([]); setHandoff(null); }

  // Pick up the conversation of this browser tab after a page change.
  useEffect(() => {
    let saved: { owner: string; id: string } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(STORE) ?? 'null'); } catch { /* storage unavailable */ }
    if (!saved || saved.owner !== owner) return;
    api<{ messages: { id: string; role: 'USER' | 'ASSISTANT'; content: string; citations: Citation[] | null; rating: number | null }[] }>(`/chat/conversations/${saved.id}`)
      .then((c) => { setConversation(saved!.id); setMessages(c.messages.map((m) => ({ key: m.id, id: m.id, role: m.role === 'USER' ? 'user' : 'assistant', text: m.content, citations: m.citations ?? [], tools: [], rating: (m.rating as 1 | -1 | null) ?? undefined }))); })
      .catch(() => { try { sessionStorage.removeItem(STORE); } catch { /* ignore */ } });
  }, [owner]);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [messages, handoff]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  const update = (key: string, fn: (m: Msg) => Msg) => setMessages((all) => all.map((m) => (m.key === key ? fn(m) : m)));

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setDraft('');
    const key = nextKey('a');
    setMessages((all) => [...all, { key: nextKey('u'), role: 'user', text: q, citations: [], tools: [] }, { key, role: 'assistant', text: '', citations: [], tools: [], pending: true }]);
    try {
      let id = conversation;
      if (!id) {
        id = (await api<{ id: string }>('/chat/conversations', { method: 'POST', json: { locale } })).id;
        setConversation(id);
        try { sessionStorage.setItem(STORE, JSON.stringify({ owner, id })); } catch { /* storage unavailable */ }
      }
      await askAssistant(id, q, (e) => {
        if (e.type === 'token') update(key, (m) => ({ ...m, text: m.text + e.text }));
        else if (e.type === 'tool') update(key, (m) => ({ ...m, tools: [...m.tools, e.name] }));
        else if (e.type === 'handoff') setHandoff({ subject: e.subject, body: e.summary, email: '' });
        else if (e.type === 'done') update(key, (m) => ({ ...m, id: e.messageId, citations: e.citations, fallback: e.fallback, pending: false }));
        else if (e.type === 'error') update(key, (m) => ({ ...m, pending: false, error: e.message }));
      });
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 403 || status === 404) { setConversation(null); try { sessionStorage.removeItem(STORE); } catch { /* ignore */ } }
      update(key, (m) => ({ ...m, pending: false, error: status === 429 ? t('Too many questions in a short time. Please wait a minute.') : t('The assistant is not available right now. Please try again, or contact support below.') }));
    } finally {
      update(key, (m) => ({ ...m, pending: false }));
      setBusy(false);
    }
  }

  async function rate(m: Msg, rating: 1 | -1) {
    if (!m.id) return;
    update(m.key, (x) => ({ ...x, rating }));
    await api(`/chat/messages/${m.id}/rating`, { method: 'POST', json: { rating } }).catch(() => undefined);
  }

  async function sendTicket(e: FormEvent) {
    e.preventDefault();
    if (!handoff) return;
    setHandoff({ ...handoff, busy: true, error: undefined });
    try {
      const r = await api<{ reference: string }>('/support/tickets', { method: 'POST', json: { subject: handoff.subject, body: handoff.body, ...(user ? {} : { email: handoff.email }), ...(conversation ? { conversationId: conversation } : {}) } });
      setHandoff({ ...handoff, busy: false, sent: r.reference });
    } catch (err) {
      setHandoff({ ...handoff, busy: false, error: err instanceof Error ? err.message : String(err) });
    }
  }

  function restart() {
    setConversation(null); setMessages([]); setHandoff(null);
    try { sessionStorage.removeItem(STORE); } catch { /* ignore */ }
  }

  const suggestions = user
    ? [t('What are my next events?'), t('Do I have any meetings coming up?'), t('What is the status of my role application?')]
    : [t('How do I sign in?'), t('Which events are coming up this month?'), t('What does the trust score mean?')];

  return (
    <>
      {!open && <button type="button" className="as-launcher" onClick={() => setOpen(true)} aria-label={t('Open the Baltic Nexus assistant')}><Icon name="chat" size={20} /><span>{t('Help')}</span></button>}
      {open && (
        <section className="as-panel" role="dialog" aria-label={t('Baltic Nexus assistant')} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
          <header className="as-head">
            <div><b>{t('Nexus Assistant')}</b><span>{user ? t('Answers from our help articles and your account') : t('Answers from our help articles')}</span></div>
            <div className="row" style={{ gap: 4 }}>
              {messages.length > 0 && <button type="button" className="as-icon" onClick={restart} title={t('New conversation')} aria-label={t('New conversation')}><Icon name="plus" size={16} /></button>}
              <button type="button" className="as-icon" onClick={() => setOpen(false)} aria-label={t('Close')}>×</button>
            </div>
          </header>

          <div className="as-list" ref={listRef} aria-live="polite">
            {!messages.length && (
              <div className="as-welcome">
                <p>{user ? t('Hi {name}! Ask me how Baltic Nexus works, or about your events, meetings and application.', { name: user.displayName.split(' ')[0]! }) : t('Hi! Ask me how Baltic Nexus works. Sign in to also ask about your own events and meetings.')}</p>
                <div className="as-suggest">{suggestions.map((s) => <button key={s} type="button" className="chip" onClick={() => send(s)}>{s}</button>)}</div>
              </div>
            )}
            {messages.map((m) => (
              <div key={m.key} className={`as-msg ${m.role}`}>
                {m.role === 'user' ? <p>{m.text}</p> : (
                  <>
                    {m.pending && !m.text && <p className="as-typing">{m.tools.length ? t(TOOL_LABELS[m.tools.at(-1)!] ?? 'Looking that up…') : t('Thinking…')}</p>}
                    {m.text && <Rich text={m.text} cites={m.citations} />}
                    {m.error && <p className="as-error">{m.error}</p>}
                    {!m.pending && m.citations.length > 0 && (
                      <div className="as-sources"><span>{t('Sources')}</span>{m.citations.map((c) => <a key={c.n} href={c.url}>{c.n}. {c.heading}</a>)}</div>
                    )}
                    {!m.pending && m.id && (
                      <div className="as-rate">
                        {m.fallback && <span className="small muted">{t('Quoted from the help articles')}</span>}
                        <button type="button" aria-pressed={m.rating === 1} className={m.rating === 1 ? 'on' : ''} onClick={() => rate(m, 1)} title={t('Helpful')} aria-label={t('Helpful')}>👍</button>
                        <button type="button" aria-pressed={m.rating === -1} className={m.rating === -1 ? 'on' : ''} onClick={() => rate(m, -1)} title={t('Not helpful')} aria-label={t('Not helpful')}>👎</button>
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
            {handoff && (
              <form className="as-ticket" onSubmit={sendTicket}>
                {handoff.sent ? (
                  <p>{t('Sent. The team will answer by email, usually within two working days. Reference: {ref}', { ref: handoff.sent })}</p>
                ) : (
                  <>
                    <b>{t('Contact the Baltic Nexus team')}</b>
                    {!user && <input className="field" type="email" required placeholder={t('Your email')} aria-label={t('Your email')} value={handoff.email} onChange={(e) => setHandoff({ ...handoff, email: e.target.value })} />}
                    <input className="field" required minLength={3} maxLength={120} placeholder={t('Subject')} aria-label={t('Subject')} value={handoff.subject} onChange={(e) => setHandoff({ ...handoff, subject: e.target.value })} />
                    <textarea className="field" required minLength={5} maxLength={4000} rows={3} placeholder={t('What do you need help with?')} aria-label={t('What do you need help with?')} value={handoff.body} onChange={(e) => setHandoff({ ...handoff, body: e.target.value })} />
                    {conversation && <span className="small muted">{t('This conversation is attached so you don’t have to repeat yourself.')}</span>}
                    {handoff.error && <p className="as-error">{handoff.error}</p>}
                    <div className="row"><button className="btn small" disabled={handoff.busy}>{t('Send to the team')}</button><button type="button" className="btn small secondary" onClick={() => setHandoff(null)}>{t('Cancel')}</button></div>
                  </>
                )}
              </form>
            )}
          </div>

          <form className="as-input" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
            <textarea ref={inputRef} rows={1} maxLength={1000} value={draft} placeholder={t('Ask a question…')} aria-label={t('Your question')}
              onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(draft); } }} />
            <button className="btn small" disabled={busy || !draft.trim()} aria-label={t('Send')}><Icon name="arrow" size={16} /></button>
          </form>
          <footer className="as-foot">
            <button type="button" onClick={() => setHandoff((h) => h ?? { subject: '', body: '', email: '' })}>{t('Talk to a person')}</button>
            <span>{t('Answers can be wrong; check the linked page.')} <Link href="/privacy">{t('Privacy')}</Link></span>
          </footer>
        </section>
      )}
    </>
  );
}
