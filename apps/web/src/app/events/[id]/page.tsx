'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { DateBox, ErrorBox, Field, Loading } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';
import { fmtDate, fmtTime, label } from '@/lib/format';
import type { EventItem } from '@/components/event-card';

type Detail = EventItem & { redirectTo?: string; lastCheckedAt: string; sources: { name: string; type: string; url: string | null; attribution: string | null }[] };

export default function EventDetail() {
  const { id } = useParams<{ id: string }>();
  const { data: e, error, reload } = useApi<Detail>(`/events/${id}`);
  const { me } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [report, setReport] = useState({ open: false, reason: 'WRONG_DETAILS', message: '', email: '' });

  useEffect(() => { if (e?.redirectTo) router.replace(`/events/${e.redirectTo}`); }, [e, router]);
  if (error) return <ErrorBox error={error} />;
  if (!e || e.redirectTo) return <Loading />;

  async function toggleSave() {
    if (!me?.user) return router.push(`/login?returnTo=/events/${id}`);
    await api(`/events/${id}/save`, { method: e!.saved ? 'DELETE' : 'POST' }); reload();
  }
  async function sendReport() {
    try {
      await api(`/events/${id}/report`, { method: 'POST', json: { reason: report.reason, message: report.message || undefined, email: report.email || undefined } });
      setReport({ ...report, open: false }); toast('Thanks. An admin will review this listing.');
    } catch (err) { toast((err as Error).message, 'error'); }
  }

  const merged = e.sources.length > 1;
  return (
    <div className="grid2">
      <div className="panel">
        <div className="row" style={{ alignItems: 'center', gap: 16, borderBottom: '1px solid var(--line)', paddingBottom: 18, marginBottom: 18 }}>
          <DateBox date={e.startsAt} />
          <div>
            <div className="eyebrow">{e.city} · {e.country}{e.organizerName ? ` · ${e.organizerName}` : ''}</div>
            <h1 style={{ fontSize: 22, margin: '4px 0 8px' }}>{e.title}</h1>
            <div className="tags">{[...e.audienceTags, ...e.topicTags].map((t) => <span key={t} className="tag">{t}</span>)}<span className="tag">{e.language.toUpperCase()}</span></div>
          </div>
        </div>
        {e.summary && <><p className="sectiontitle">About this event</p><p className="muted" style={{ fontSize: 14 }}>{e.summary}</p></>}
        <div className="metrics" style={{ margin: '16px 0' }}>
          <div className="metric"><span>When</span><strong>{fmtDate(e.startsAt)} · {fmtTime(e.startsAt)}{e.endsAt ? `–${fmtTime(e.endsAt)}` : ''}</strong></div>
          <div className="metric"><span>Where</span><strong>{e.venueName ?? e.city}</strong></div>
          <div className="metric"><span>Format · price</span><strong>{label(e.format)} · {e.priceType === 'UNKNOWN' ? 'See source' : label(e.priceType)}</strong></div>
        </div>
        <p className="sectiontitle">Listed on</p>
        <div className="list">
          {e.sources.map((s, i) => (
            <div key={i} className="listrow">
              <span><b>{s.name}</b><br /><span className="small muted">{s.attribution ?? label(s.type)}</span></span>
              {s.url ? <a className="textbtn" href={s.url} target="_blank" rel="noopener noreferrer">Open ↗</a> : <span className="small muted">No public link</span>}
            </div>
          ))}
        </div>
        <p className="small muted" style={{ marginTop: 12 }}>Last checked {fmtDate(e.lastCheckedAt)} · {fmtTime(e.lastCheckedAt)}</p>
        <div className="btnrow">
          <a className="btn" href={apiUrl(`/events/${id}/ics`)}>Add to calendar</a>
          <button className="btn secondary" onClick={toggleSave}>{e.saved ? '★ Saved' : 'Save event'}</button>
          {e.canonicalUrl && <a className="btn secondary" href={e.canonicalUrl} target="_blank" rel="noopener noreferrer">Event page ↗</a>}
          <Link className="btn secondary" href="/events">Back to events</Link>
        </div>
      </div>
      <div>
        <div className="sidebox"><h4>{merged ? 'Why you see it once' : 'Single source'}</h4>
          <p className="small muted">{merged ? `${e.sources.length} sources listed this event on the same date with a matching title and venue or organizer, so they were merged. Every source link is kept.` : 'Only one source lists this event so far. If another source adds it, duplicate detection merges them.'}</p></div>
        <div className="sidebox"><h4>Something wrong?</h4>
          <p className="small muted">Report a wrong, changed or cancelled listing. An admin reviews every report.</p>
          {!report.open ? <button className="btn danger small" style={{ marginTop: 10 }} onClick={() => setReport({ ...report, open: true })}>Report a problem</button> : (
            <div>
              <Field label="Reason"><select className="field" value={report.reason} onChange={(x) => setReport({ ...report, reason: x.target.value })}>
                <option value="WRONG_DETAILS">Wrong details</option><option value="CHANGED">Changed</option><option value="CANCELLED">Cancelled</option><option value="DUPLICATE">Duplicate</option><option value="OTHER">Other</option></select></Field>
              <Field label="Details (optional)"><textarea className="field" value={report.message} onChange={(x) => setReport({ ...report, message: x.target.value })} /></Field>
              {!me?.user && <Field label="Your email (optional)"><input className="field" value={report.email} onChange={(x) => setReport({ ...report, email: x.target.value })} /></Field>}
              <div className="btnrow"><button className="btn small" onClick={sendReport}>Send report</button><button className="btn small secondary" onClick={() => setReport({ ...report, open: false })}>Cancel</button></div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
