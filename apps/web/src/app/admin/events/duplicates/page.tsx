'use client';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, PageHead } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDateTime } from '@/lib/format';

interface Ev { id: string; title: string; startsAt: string; venueName: string | null; organizerName: string | null; links: { source: { name: string } }[] }
interface Data { pending: { id: string; score: number; matchReasons: { titleSimilarity: number; timeProximity: number; venueOrOrganizerMatch: number }; aiVerdict: string | null; aiConfidence: number | null; aiReason: string | null; a: Ev; b: Ev }[];
  recentMerges: { id: string; action: string; actor: string; recordId: string; title?: string; createdAt: string; context: { dropId?: string; score?: number } }[] }

function Col({ e }: { e: Ev }) {
  return <div className="sidebox" style={{ margin: 0 }}><span className="badge">{e.links.map((l) => l.source.name).join(', ')}</span><h4 style={{ margin: '10px 0 6px', fontSize: 14 }}>{e.title}</h4>
    <div className="small muted">{fmtDateTime(e.startsAt)}<br />{e.venueName}<br />Organizer: {e.organizerName ?? 'unknown'}</div></div>;
}

function Duplicates() {
  const { data, reload } = useApi<Data>('/admin/events/duplicates');
  const toast = useToast();
  async function act(id: string, what: 'merge' | 'keep') { await api(`/admin/events/duplicates/${id}/${what}`, { method: 'POST' }); toast(what === 'merge' ? 'Merged. Recorded in audit history.' : 'Kept separate. This pair will not be queued again.'); reload(); }
  async function undo(keepId: string, dropId: string) { await api('/admin/events/merges/undo', { method: 'POST', json: { keepId, dropId } }); toast('Merge undone.'); reload(); }
  if (!data) return null;
  return (
    <div className="stack">
      {data.pending.length ? data.pending.map((d) => (
        <div key={d.id} className="panel">
          <div className="pair"><Col e={d.a} /><Col e={d.b} /></div>
          <div className="row" style={{ marginTop: 14 }}>
            <span className="badge ok">Same date</span><span className="badge">Title similarity {d.matchReasons.titleSimilarity}</span>
            <span className="badge">Time {d.matchReasons.timeProximity}</span><span className={`badge ${d.matchReasons.venueOrOrganizerMatch ? 'ok' : ''}`}>Venue/organizer {d.matchReasons.venueOrOrganizerMatch ? 'match' : 'differs'}</span>
            <span className="badge warn">Score {d.score} · review</span>
            {d.aiVerdict && <span className={`badge ${d.aiVerdict === 'SAME' ? 'ok' : d.aiVerdict === 'DIFFERENT' ? 'bad' : ''}`} title={d.aiReason ?? undefined}>
              Second opinion: {d.aiVerdict === 'SAME' ? 'same event' : d.aiVerdict === 'DIFFERENT' ? 'different events' : 'unsure'}{d.aiConfidence != null ? ` (${Math.round(d.aiConfidence * 100)}%)` : ''}</span>}
          </div>
          <div className="btnrow"><button className="btn" onClick={() => act(d.id, 'merge')}>Merge into one event</button><button className="btn secondary" onClick={() => act(d.id, 'keep')}>Keep separate</button></div>
        </div>)) : <Empty>No duplicate pairs waiting. Scores of 0.90 or more merge automatically.</Empty>}
      <div className="panel">
        <p className="sectiontitle">Recent merges</p>
        {data.recentMerges.length ? <div className="list">{data.recentMerges.map((m) => (
          <div key={m.id} className="listrow"><div><b>{m.title ?? m.recordId}</b><div className="small muted">{m.action === 'event.auto_merge' ? `Automatic · score ${m.context.score}` : m.actor === 'system:ai-dedup' ? 'Automatic · score and second opinion agreed' : 'By admin'} · {fmtDateTime(m.createdAt)}</div></div>
            {m.action === 'event.merge' && m.context.dropId && <button className="textbtn" onClick={() => undo(m.recordId, m.context.dropId!)}>Undo</button>}</div>))}</div> : <Empty>No merges yet.</Empty>}
      </div>
    </div>
  );
}
export default function Page() { return <><PageHead eyebrow="Admin" title="Possible duplicates" sub="Same date and a score between 0.70 and 0.89. You decide." /><AdminOnly><Duplicates /></AdminOnly></>; }
