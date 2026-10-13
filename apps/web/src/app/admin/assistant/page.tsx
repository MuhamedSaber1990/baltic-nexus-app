'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { useToast } from '@/components/providers';
import { Empty, Loading, PageHead } from '@/components/ui';
import { useFormat, useT } from '@/lib/i18n';

interface Analytics {
  days: number; conversations: number; questions: number; answers: number; escalated: number; deflectionRate: number | null;
  ratings: { up: number; down: number; satisfaction: number | null }; fallbackRate: number | null; latencyMs: { avg: number | null; p90: number | null };
  tools: { name: string; count: number }[]; tickets: Record<string, number>; perDay: { day: string; conversations: number; questions: number }[];
  needsAttention: { question: string; answer: string; rating: number | null; fallback: boolean; at: string }[];
  knowledge: { articles: number; sections: number; embeddings: boolean }; model: { name: string; available: boolean };
}

const pct = (x: number | null) => (x === null ? '—' : `${Math.round(x * 100)}%`);
const secs = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)} s`);

function Dashboard() {
  const [days, setDays] = useState(30);
  const { data, reload } = useApi<Analytics>(`/admin/chat/analytics?days=${days}`);
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading />;
  const max = Math.max(1, ...data.perDay.map((d) => d.questions));
  async function reindex() {
    setBusy(true);
    try { const r = await api<{ articles: number; updated: number; sections: number }>('/admin/chat/reindex', { method: 'POST' }); toast(t('Help index rebuilt: {a} articles, {u} updated, {s} sections.', { a: r.articles, u: r.updated, s: r.sections })); reload(); }
    finally { setBusy(false); }
  }
  return (
    <div className="stack">
      <div className="between">
        <div className="toolbar" style={{ marginBottom: 0 }}>{[7, 30, 90].map((d) => <button key={d} type="button" className={`chip ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>{t('{n} days', { n: d })}</button>)}</div>
        <button className="btn small secondary" disabled={busy} onClick={reindex}>{t('Rebuild help index')}</button>
      </div>
      <div className="metrics">
        <div className="metric"><span>{t('Conversations')}</span><strong>{f.number(data.conversations)}</strong></div>
        <div className="metric"><span>{t('Questions')}</span><strong>{f.number(data.questions)}</strong></div>
        <div className="metric"><span>{t('Solved without a person')}</span><strong>{pct(data.deflectionRate)}</strong></div>
        <div className="metric"><span>{t('Helpful ratings')}</span><strong>{pct(data.ratings.satisfaction)} <small className="muted">({data.ratings.up} 👍 / {data.ratings.down} 👎)</small></strong></div>
        <div className="metric"><span>{t('Answer time (avg / 90%)')}</span><strong>{secs(data.latencyMs.avg)} / {secs(data.latencyMs.p90)}</strong></div>
        <div className="metric"><span>{t('Quoted without the model')}</span><strong>{pct(data.fallbackRate)}</strong></div>
        <div className="metric"><span>{t('Tickets')}</span><strong>{(data.tickets.NEW ?? 0) + (data.tickets.OPEN ?? 0)} {t('open')} · {data.tickets.RESOLVED ?? 0} {t('resolved')}</strong></div>
      </div>
      <div className="cols2">
        <div className="panel">
          <h3 className="sectiontitle">{t('Questions per day')}</h3>
          {data.perDay.length ? <div className="as-bars" role="img" aria-label={t('Questions per day')}>
            {data.perDay.map((d) => <div key={d.day} title={`${d.day}: ${d.questions}`}><i style={{ height: `${(d.questions / max) * 100}%` }} /><small>{d.day.slice(8)}</small></div>)}
          </div> : <Empty>{t('No questions yet.')}</Empty>}
        </div>
        <div className="panel">
          <h3 className="sectiontitle">{t('Lookups used')}</h3>
          {data.tools.length ? <table className="table"><tbody>{data.tools.map((x) => <tr key={x.name}><td><code>{x.name}</code></td><td style={{ textAlign: 'right' }}>{x.count}</td></tr>)}</tbody></table> : <Empty>{t('No lookups yet.')}</Empty>}
          <p className="small muted" style={{ marginTop: 12 }}>{t('Model {m} ({state}); {a} help articles in {s} sections; meaning search {e}.', { m: data.model.name, state: data.model.available ? t('available') : t('unavailable'), a: data.knowledge.articles, s: data.knowledge.sections, e: data.knowledge.embeddings ? t('on') : t('off') })}</p>
        </div>
      </div>
      <div className="panel">
        <h3 className="sectiontitle">{t('Answers to improve')}</h3>
        <p className="small muted">{t('Rated not helpful, or answered without the model. Add or fix help articles in apps/api/knowledge, then rebuild the index.')}</p>
        {data.needsAttention.length ? <div className="stack" style={{ gap: 10 }}>{data.needsAttention.map((n, i) => (
          <div key={i} className="sidebox"><b className="small">{n.question || '—'}</b><p className="small muted" style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>{n.answer}</p>
            <span className="small">{f.date(n.at)} · {n.rating === -1 ? '👎' : ''} {n.fallback ? t('quoted') : ''}</span></div>))}</div> : <Empty>{t('Nothing to review.')}</Empty>}
      </div>
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Admin')} title={t('Assistant')} sub={t('How the support assistant is doing: questions, answers solved without a person, ratings and gaps in the help articles.')} /><AdminOnly><Dashboard /></AdminOnly></>;
}
