'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { AdminOnly } from '@/components/admin-only';
import { Empty, PageHead, Status } from '@/components/ui';
import { CitySelect } from '@/components/event-filters';
import { useToast } from '@/components/providers';
import { useFormat, useT } from '@/lib/i18n';

interface Review {
  pending: { id: string; title: string; startsAt: string; city: string; organizerName: string | null; submitterEmail: string | null; canonicalUrl: string | null; links: { source: { name: string } }[] }[];
  held: { id: string; title: string; startsAt: string | null; city: string | null; venueName: string | null; url: string | null; holdReason: string; source: { name: string } }[];
  reports: { id: string; reason: string; message: string | null; createdAt: string; event: { id: string; title: string } }[];
}

function HeldRow({ h, onDone }: { h: Review['held'][number]; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [venue, setVenue] = useState(h.venueName ?? '');
  // No default: a preselected city published foreign and small-town events as Vilnius.
  const [city, setCity] = useState('');
  const toast = useToast();
  const t = useT();
  const f = useFormat();
  const dt = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  async function publish() {
    try { await api(`/admin/events/held/${h.id}/publish`, { method: 'POST', json: { city, venueName: venue || undefined } }); toast(t('Published.')); onDone(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function dismiss() { await api(`/admin/events/held/${h.id}/dismiss`, { method: 'POST' }); toast(t('Dismissed.')); onDone(); }
  return (
    <div className="listrow" style={{ alignItems: 'flex-start' }}>
      <div style={{ flex: 1 }}>
        <b>{h.title}</b><div className="small muted">{h.startsAt ? dt(h.startsAt) : t('No date')} · {h.city ?? t('no city')} · {h.source.name} {h.url && <a href={h.url} target="_blank" rel="noopener noreferrer">{t('source')} ↗</a>}</div>
        {open && (
          <div className="row" style={{ marginTop: 10 }}>
            <div style={{ maxWidth: 200 }}><CitySelect value={city} onChange={setCity} placeholder={t('Choose the city')} /></div>
            <input className="field" style={{ maxWidth: 280 }} placeholder={t('Venue')} aria-label={t('Venue')} value={venue} onChange={(e) => setVenue(e.target.value)} />
            <button className="btn small" disabled={!city} onClick={publish}>{t('Publish')}</button>
          </div>
        )}
      </div>
      <div className="row"><span className="badge warn">{h.holdReason}</span>
        {h.startsAt && <button className="textbtn" onClick={() => setOpen(!open)}>{t('Fix and publish')}</button>}
        <button className="textbtn danger" onClick={dismiss}>{t('Dismiss')}</button></div>
    </div>
  );
}

function ReviewQueue() {
  const { data, reload } = useApi<Review>('/admin/events/review');
  const toast = useToast();
  const t = useT();
  const f = useFormat();
  const dt = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  async function setStatus(id: string, status: string) { await api(`/admin/events/${id}`, { method: 'PATCH', json: { status } }); toast(status === 'PUBLISHED' ? t('Published.') : t('Updated.')); reload(); }
  async function resolve(id: string, outcome: string) { await api(`/admin/events/reports/${id}/resolve`, { method: 'POST', json: { outcome } }); reload(); }
  if (!data) return null;
  return (
    <div className="stack">
      <div className="panel">
        <div className="between"><p className="sectiontitle">{t('Waiting for approval ({n})', { n: data.pending.length })}</p><span className="small muted">{t('Organizer submissions and records in a duplicate pair')}</span></div>
        {data.pending.length ? <div className="list">{data.pending.map((e) => (
          <div key={e.id} className="listrow">
            <div><b>{e.title}</b><div className="small muted">{dt(e.startsAt)} · {e.city} · {e.organizerName} · {e.submitterEmail ? t('submitted by {email}', { email: e.submitterEmail }) : e.links.map((l) => l.source.name).join(', ')} {e.canonicalUrl && <a href={e.canonicalUrl} target="_blank" rel="noopener noreferrer">{t('link')} ↗</a>}</div></div>
            <div className="row"><button className="btn small" onClick={() => setStatus(e.id, 'PUBLISHED')}>{t('Approve')}</button><button className="btn small danger" onClick={() => setStatus(e.id, 'UNPUBLISHED')}>{t('Reject')}</button></div>
          </div>))}</div> : <Empty>{t('Nothing waiting.')}</Empty>}
      </div>
      <div className="panel">
        <div className="between"><p className="sectiontitle">{t('Held from imports ({n})', { n: data.held.length })}</p><span className="small muted">{t('These failed a publication rule, so they never went live.')}</span></div>
        {data.held.length ? <div className="list">{data.held.map((h) => <HeldRow key={h.id} h={h} onDone={reload} />)}</div> : <Empty>{t('No held imports.')}</Empty>}
      </div>
      <div className="panel">
        <p className="sectiontitle">{t('Problem reports ({n})', { n: data.reports.length })}</p>
        {data.reports.length ? <div className="list">{data.reports.map((r) => (
          <div key={r.id} className="listrow"><div><Link href={`/events/${r.event.id}`}><b>{r.event.title}</b></Link><div className="small muted"><Status value={r.reason} /> {r.message}</div></div>
            <div className="row"><button className="textbtn" onClick={() => resolve(r.id, 'RESOLVED')}>{t('Resolved')}</button><button className="textbtn danger" onClick={() => resolve(r.id, 'DISMISSED')}>{t('Dismiss')}</button></div></div>))}</div> : <Empty>{t('No open reports.')}</Empty>}
      </div>
    </div>
  );
}

export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Admin')} title={t('Event review')} sub={t('Approve submissions, fix held imports and handle reports.')} /><AdminOnly><ReviewQueue /></AdminOnly></>; }
