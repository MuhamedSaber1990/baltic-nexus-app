'use client';
import { api, apiUrl, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, PageHead } from '@/components/ui';
import { useToast } from '@/components/providers';
import { useFormat, useT } from '@/lib/i18n';

interface Ev { id: string; title: string; startsAt: string; venueName: string | null; organizerName: string | null; links: { source: { name: string } }[] }
interface Data { pending: { id: string; score: number; matchReasons: { titleSimilarity: number; timeProximity: number; venueOrOrganizerMatch: number }; aiVerdict: string | null; aiConfidence: number | null; aiReason: string | null; a: Ev; b: Ev }[];
  recentMerges: { id: string; action: string; actor: string; recordId: string; title?: string; createdAt: string; context: { dropId?: string; score?: number } }[] }

function Col({ e }: { e: Ev }) {
  const t = useT();
  const f = useFormat();
  const dt = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  return <div className="sidebox" style={{ margin: 0 }}><span className="badge">{e.links.map((l) => l.source.name).join(', ')}</span><h4 style={{ margin: '10px 0 6px', fontSize: 14 }}>{e.title}</h4>
    <div className="small muted">{dt(e.startsAt)}<br />{e.venueName}<br />{t('Organizer:')} {e.organizerName ?? t('unknown')}</div></div>;
}

function Duplicates() {
  const { data, reload } = useApi<Data>('/admin/events/duplicates');
  const toast = useToast();
  const t = useT();
  const f = useFormat();
  const dt = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  async function act(id: string, what: 'merge' | 'keep') { await api(`/admin/events/duplicates/${id}/${what}`, { method: 'POST' }); toast(what === 'merge' ? t('Merged. Recorded in audit history.') : t('Kept separate. This pair will not be queued again.')); reload(); }
  async function undo(keepId: string, dropId: string) { await api('/admin/events/merges/undo', { method: 'POST', json: { keepId, dropId } }); toast(t('Merge undone.')); reload(); }
  if (!data) return null;
  return (
    <div className="stack">
      <div className="between"><span className="small muted">{t('Every pair the score put up for review and every automatic merge, with the decision taken.')}</span>
        <a className="btn secondary small" href={apiUrl('/admin/events/duplicates/export.csv')}>{t('Download decisions CSV')}</a></div>
      {data.pending.length ? data.pending.map((d) => (
        <div key={d.id} className="panel">
          <div className="pair"><Col e={d.a} /><Col e={d.b} /></div>
          <div className="row" style={{ marginTop: 14 }}>
            <span className="badge ok">{t('Same date')}</span><span className="badge">{t('Title similarity {n}', { n: d.matchReasons.titleSimilarity })}</span>
            <span className="badge">{t('Time {n}', { n: d.matchReasons.timeProximity })}</span><span className={`badge ${d.matchReasons.venueOrOrganizerMatch ? 'ok' : ''}`}>{d.matchReasons.venueOrOrganizerMatch ? t('Venue/organizer match') : t('Venue/organizer differs')}</span>
            <span className="badge warn">{t('Score {n} · review', { n: d.score })}</span>
            {d.aiVerdict && <span className={`badge ${d.aiVerdict === 'SAME' ? 'ok' : d.aiVerdict === 'DIFFERENT' ? 'bad' : ''}`} title={d.aiReason ?? undefined}>
              {t('Second opinion:')} {d.aiVerdict === 'SAME' ? t('same event') : d.aiVerdict === 'DIFFERENT' ? t('different events') : t('unsure')}{d.aiConfidence != null ? ` (${Math.round(d.aiConfidence * 100)}%)` : ''}</span>}
          </div>
          <div className="btnrow"><button className="btn" onClick={() => act(d.id, 'merge')}>{t('Merge into one event')}</button><button className="btn secondary" onClick={() => act(d.id, 'keep')}>{t('Keep separate')}</button></div>
        </div>)) : <Empty>{t('No duplicate pairs waiting. Scores of 0.90 or more merge automatically.')}</Empty>}
      <div className="panel">
        <p className="sectiontitle">{t('Recent merges')}</p>
        {data.recentMerges.length ? <div className="list">{data.recentMerges.map((m) => (
          <div key={m.id} className="listrow"><div><b>{m.title ?? m.recordId}</b><div className="small muted">{m.action === 'event.auto_merge' ? t('Automatic · score {n}', { n: m.context.score ?? '' }) : m.actor === 'system:ai-dedup' ? t('Automatic · score and second opinion agreed') : t('By admin')} · {dt(m.createdAt)}</div></div>
            {m.action === 'event.merge' && m.context.dropId && <button className="textbtn" onClick={() => undo(m.recordId, m.context.dropId!)}>{t('Undo')}</button>}</div>))}</div> : <Empty>{t('No merges yet.')}</Empty>}
      </div>
    </div>
  );
}
export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Admin')} title={t('Possible duplicates')} sub={t('Same date and a score between 0.70 and 0.89. You decide.')} /><AdminOnly><Duplicates /></AdminOnly></>; }
