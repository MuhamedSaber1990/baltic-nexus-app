'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, PageHead, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDateTime } from '@/lib/format';

interface Review {
  pending: { id: string; title: string; startsAt: string; city: string; organizerName: string | null; submitterEmail: string | null; canonicalUrl: string | null; links: { source: { name: string } }[] }[];
  held: { id: string; title: string; startsAt: string | null; city: string | null; venueName: string | null; url: string | null; holdReason: string; source: { name: string } }[];
  reports: { id: string; reason: string; message: string | null; createdAt: string; event: { id: string; title: string } }[];
}

function HeldRow({ h, onDone }: { h: Review['held'][number]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [city, setCity] = useState('Vilnius');
  const [venue, setVenue] = useState(h.venueName ?? '');
  const toast = useToast();
  async function publish() {
    try { await api(`/admin/events/held/${h.id}/publish`, { method: 'POST', json: { city, venueName: venue || undefined } }); toast('Published.'); onDone(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function dismiss() { await api(`/admin/events/held/${h.id}/dismiss`, { method: 'POST' }); toast('Dismissed.'); onDone(); }
  return (
    <div className="listrow" style={{ alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}>
        <b>{h.title}</b><div className="small muted">{h.startsAt ? fmtDateTime(h.startsAt) : 'No date'} · {h.city ?? 'no city'} · {h.source.name} {h.url && <a href={h.url} target="_blank" rel="noopener noreferrer">source ↗</a>}</div>
        {open && (
          <div className="row" style={{ marginTop: 10 }}>
            <select className="field" style={{ maxWidth: 140 }} value={city} onChange={(e) => setCity(e.target.value)}><option>Vilnius</option><option>Riga</option><option>Tallinn</option></select>
            <input className="field" style={{ maxWidth: 280 }} placeholder="Venue" value={venue} onChange={(e) => setVenue(e.target.value)} />
            <button className="btn small" onClick={publish}>Publish</button>
          </div>
        )}
      </div>
      <div className="row"><span className="badge warn">{h.holdReason}</span>
        {h.startsAt && <button className="textbtn" onClick={() => setOpen(!open)}>Fix and publish</button>}
        <button className="textbtn danger" onClick={dismiss}>Dismiss</button></div>
    </div>
  );
}

function ReviewQueue() {
  const { data, reload } = useApi<Review>('/admin/events/review');
  const toast = useToast();
  async function setStatus(id: string, status: string) { await api(`/admin/events/${id}`, { method: 'PATCH', json: { status } }); toast(status === 'PUBLISHED' ? 'Published.' : 'Updated.'); reload(); }
  async function resolve(id: string, outcome: string) { await api(`/admin/events/reports/${id}/resolve`, { method: 'POST', json: { outcome } }); reload(); }
  if (!data) return null;
  return (
    <div className="stack">
      <div className="panel">
        <div className="between"><p className="sectiontitle">Waiting for approval ({data.pending.length})</p><span className="small muted">Organizer submissions and records in a duplicate pair</span></div>
        {data.pending.length ? <div className="list">{data.pending.map((e) => (
          <div key={e.id} className="listrow">
            <div><b>{e.title}</b><div className="small muted">{fmtDateTime(e.startsAt)} · {e.city} · {e.organizerName} · {e.submitterEmail ? `submitted by ${e.submitterEmail}` : e.links.map((l) => l.source.name).join(', ')} {e.canonicalUrl && <a href={e.canonicalUrl} target="_blank" rel="noopener noreferrer">link ↗</a>}</div></div>
            <div className="row"><button className="btn small" onClick={() => setStatus(e.id, 'PUBLISHED')}>Approve</button><button className="btn small danger" onClick={() => setStatus(e.id, 'UNPUBLISHED')}>Reject</button></div>
          </div>))}</div> : <Empty>Nothing waiting.</Empty>}
      </div>
      <div className="panel">
        <div className="between"><p className="sectiontitle">Held from imports ({data.held.length})</p><span className="small muted">These failed a publication rule, so they never went live.</span></div>
        {data.held.length ? <div className="list">{data.held.map((h) => <HeldRow key={h.id} h={h} onDone={reload} />)}</div> : <Empty>No held imports.</Empty>}
      </div>
      <div className="panel">
        <p className="sectiontitle">Problem reports ({data.reports.length})</p>
        {data.reports.length ? <div className="list">{data.reports.map((r) => (
          <div key={r.id} className="listrow"><div><Link href={`/events/${r.event.id}`}><b>{r.event.title}</b></Link><div className="small muted"><Status value={r.reason} /> {r.message}</div></div>
            <div className="row"><button className="textbtn" onClick={() => resolve(r.id, 'RESOLVED')}>Resolved</button><button className="textbtn danger" onClick={() => resolve(r.id, 'DISMISSED')}>Dismiss</button></div></div>))}</div> : <Empty>No open reports.</Empty>}
      </div>
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Admin" title="Event review" sub="Approve submissions, fix held imports and handle reports." /><AdminOnly><ReviewQueue /></AdminOnly></>; }
