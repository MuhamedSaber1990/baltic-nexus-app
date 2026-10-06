'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { Empty, Field, Loading, PageHead, SignedIn, Stars, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDate } from '@/lib/format';

interface Report {
  visit: { id: string; title: string; status: string; startDate: string; endDate: string; coordinatorSummary: string | null; guests: { name: string; organization: string }[] };
  metrics: { meetings: number; confirmed: number; agendaItems: number; changeRequests: number; changesAccepted: number; averageRating: number | null; ratingsCount: number };
  feedback: { author: string; authorType: string; item: string; rating: number | null; comments: string | null; followUpNeeded: boolean; followUpNotes: string | null }[];
  followUps: { by: string; notes: string }[];
}

function ReportView() {
  const { id } = useParams<{ id: string }>();
  const { data: r, reload } = useApi<Report>(`/visits/${id}/report`);
  if (!r) return <Loading />;
  return <ReportBody key={r.visit.id} r={r} id={id} reload={reload} />;
}

function ReportBody({ r, id, reload }: { r: Report; id: string; reload: () => void }) {
  const toast = useToast();
  const [summary, setSummary] = useState(r.visit.coordinatorSummary ?? '');
  const [mine, setMine] = useState(r.followUps.filter((f) => f.by === 'Coordinator').map((f) => f.notes).join('\n'));

  async function save() {
    await api(`/visits/${id}/coordinator-feedback`, { method: 'POST', json: { coordinatorSummary: summary, followUps: mine.split('\n').map((s) => s.trim()).filter((s) => s.length > 1) } });
    toast('Summary saved.'); reload();
  }
  async function close() {
    try { await save(); await api(`/visits/${id}`, { method: 'PATCH', json: { status: 'CLOSED' } }); toast('Visit closed. The report is stored with the visit.'); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  const m = r.metrics;
  return (
    <>
      <PageHead eyebrow={`Visit report · ${fmtDate(r.visit.startDate, { day: 'numeric', month: 'short', timeZone: 'UTC' })}–${fmtDate(r.visit.endDate, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`}
        title={r.visit.title} sub={r.visit.guests.map((g) => `${g.name}, ${g.organization}`).join(' · ')}
        actions={<><Status value={r.visit.status} /><button className="btn small secondary" onClick={() => window.print()}>Print or save as PDF</button><Link className="btn small secondary" href={`/visits/${id}`}>Back to programme</Link></>} />
      <div className="metrics" style={{ marginBottom: 16 }}>
        <div className="metric"><span>Meetings</span><strong>{m.meetings}</strong></div>
        <div className="metric"><span>Confirmed</span><strong>{m.confirmed} of {m.meetings}</strong></div>
        <div className="metric"><span>Change requests</span><strong>{m.changeRequests} ({m.changesAccepted} accepted)</strong></div>
        <div className="metric"><span>Average rating</span><strong>{m.averageRating ?? '–'}{m.averageRating ? ' / 5' : ''} <span className="small muted">({m.ratingsCount})</span></strong></div>
        <div className="metric"><span>Follow-ups</span><strong>{r.followUps.length}</strong></div>
      </div>
      <div className="grid2">
        <div className="panel">
          <p className="sectiontitle">Feedback from the guest and partners</p>
          {r.feedback.filter((f) => f.authorType !== 'COORDINATOR').length ? <div className="list">{r.feedback.filter((f) => f.authorType !== 'COORDINATOR').map((f, i) => (
            <div key={i} className="listrow" style={{ alignItems: 'flex-start' }}><div><b className="small">{f.item}</b> <span className="small muted">· {f.author} ({f.authorType.toLowerCase()})</span>
              {f.comments && <div className="small">{f.comments}</div>}{f.followUpNeeded && <div className="small" style={{ color: 'var(--warn-fg)' }}>Follow-up: {f.followUpNotes}</div>}</div>
              {f.rating ? <Stars value={f.rating} /> : null}</div>))}</div> : <Empty>No feedback yet. Guests and partners give it through their links after the visit.</Empty>}
        </div>
        <div>
          <div className="sidebox"><h4>Follow-ups</h4>{r.followUps.length ? <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{r.followUps.map((f, i) => <li key={i}><b>{f.by}:</b> {f.notes}</li>)}</ul> : <p className="small muted">None flagged.</p>}</div>
          <div className="sidebox"><h4>Coordinator summary</h4>
            <Field label="Summary"><textarea className="field" style={{ minHeight: 120 }} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
            <Field label="Your follow-ups (one per line)"><textarea className="field" value={mine} onChange={(e) => setMine(e.target.value)} /></Field>
            <div className="btnrow"><button className="btn small secondary" onClick={save}>Save</button>{r.visit.status === 'COMPLETED' && <button className="btn small" onClick={close}>Close visit</button>}</div>
          </div>
        </div>
      </div>
    </>
  );
}
export default function Page() { return <SignedIn what="this report"><ReportView /></SignedIn>; }
