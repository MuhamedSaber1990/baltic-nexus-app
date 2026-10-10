'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { DateBox, ErrorBox, Field, Loading } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';
import { fmtDate, fmtTime, label } from '@/lib/format';
import type { EventDetail } from '@/lib/events';
import { AddToCalendar } from '@/components/add-to-calendar';
import { AccessCode, EventAttend } from '@/components/event-attend';
import { GuestList } from '@/components/guest-list';

function Restricted({ e, onChange }: { e: EventDetail; onChange: () => void }) {
  const { me } = useSession();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await fn(); toast(done); onChange(); } catch (x) { toast((x as Error).message, 'error'); } finally { setBusy(false); }
  }
  return (
    <div className="panel" style={{ maxWidth: 560 }}>
      <div className="row" style={{ gap: 16, alignItems: 'center' }}>
        <DateBox date={e.startsAt} />
        <div><div className="eyebrow">Private event{e.organizerName ? ` · ${e.organizerName}` : ''}</div><h1 style={{ fontSize: 22, margin: '4px 0' }}>{e.title}</h1></div>
      </div>
      <p className="small muted">Only invited guests see the place and the guest list.</p>
      {me?.user ? <AccessCode eventId={e.id} code={code} setCode={setCode} busy={busy} run={run} />
        : <Link className="btn" href={`/login?returnTo=/events/${e.id}`}>Sign in to use your invitation or code</Link>}
    </div>
  );
}

export default function EventPage() {
  const { id } = useParams<{ id: string }>();
  const { data: e, error, reload } = useApi<EventDetail>(`/events/${id}`);
  const { me } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [report, setReport] = useState({ open: false, reason: 'WRONG_DETAILS', message: '', email: '' });

  useEffect(() => { if (e?.redirectTo) router.replace(`/events/${e.redirectTo}`); }, [e, router]);
  if (error) return <ErrorBox error={error} />;
  if (!e || e.redirectTo) return <Loading />;
  if (e.restricted) return <Restricted e={e} onChange={reload} />;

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

  const native = e.origin === 'NATIVE';
  const merged = e.sources.length > 1;
  const pageUrl = typeof window !== 'undefined' ? window.location.href : '';
  const attending = !!e.mine || e.isOrganizer;
  return (
    <div className="stack">
      {e.status === 'PENDING_REVIEW' && <div className="notice warn">This event is waiting for an admin to approve it. Only you can see it until then.</div>}
      <div className="grid2">
        <div className="panel">
          <div className="row" style={{ alignItems: 'center', gap: 16, borderBottom: '1px solid var(--line)', paddingBottom: 18, marginBottom: 18 }}>
            <DateBox date={e.startsAt} />
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">{e.city}{e.organizerPage ? <> · <Link href={`/organizations/${e.organizerPage.slug}`}>{e.organizerPage.name}</Link></> : e.organizerName ? ` · ${e.organizerName}` : ''}</div>
              <h1 style={{ fontSize: 22, margin: '4px 0 8px' }}>{e.title}</h1>
              <div className="tags">{e.visibility === 'PRIVATE' && <span className="tag">Private</span>}{native && <span className="tag">On Baltic Nexus</span>}
                {[...e.audienceTags, ...e.topicTags].map((t) => <span key={t} className="tag">{t}</span>)}<span className="tag">{e.language.toUpperCase()}</span></div>
            </div>
          </div>
          {e.cancelledAt && <div className="notice bad">The organizers cancelled this event.</div>}
          {e.summary && <><p className="sectiontitle">About this event</p><p className="muted" style={{ fontSize: 14, whiteSpace: 'pre-line' }}>{e.summary}</p></>}
          <div className="metrics" style={{ margin: '16px 0' }}>
            <div className="metric"><span>When</span><strong>{fmtDate(e.startsAt)} · {fmtTime(e.startsAt)}{e.endsAt ? `–${fmtTime(e.endsAt)}` : ''}</strong></div>
            <div className="metric"><span>Where</span><strong>{e.venueName ?? e.city}{e.address ? `, ${e.address}` : ''}</strong></div>
            <div className="metric"><span>{native ? 'Attending' : 'Format · price'}</span><strong>{native ? `${e.attendance.registered}${e.capacity ? ` of ${e.capacity}` : ''}${e.attendance.waitlisted ? ` · ${e.attendance.waitlisted} waiting` : ''}` : `${label(e.format)} · ${e.priceType === 'UNKNOWN' ? 'See source' : label(e.priceType)}`}</strong></div>
          </div>
          {!!e.sources.length && <>
            <p className="sectiontitle">Listed on</p>
            <div className="list">{e.sources.map((s, i) => (
              <div key={i} className="listrow">
                <span><b>{s.name}</b><br /><span className="small muted">{s.attribution ?? label(s.type)}</span></span>
                {s.url ? <a className="textbtn" href={s.url} target="_blank" rel="noopener noreferrer">Open ↗</a> : <span className="small muted">No public link</span>}
              </div>))}</div>
            <p className="small muted" style={{ marginTop: 12 }}>Last checked {fmtDate(e.lastCheckedAt)} · {fmtTime(e.lastCheckedAt)}</p>
          </>}
          <div className="btnrow">
            <AddToCalendar small={false} icsPath={`/events/${id}/ics`} item={{ title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, details: e.summary, location: [e.venueName, e.address, e.city].filter(Boolean).join(', '), link: pageUrl }} />
            <button className="btn secondary" onClick={toggleSave}>{e.saved ? '★ Saved' : 'Save event'}</button>
            {e.isOrganizer && native && <Link className="btn" href={`/events/${id}/manage`}>Manage event</Link>}
          </div>
        </div>
        <div className="stack">
          <div className="sidebox"><h4>{native ? 'Your place' : 'Going?'}</h4><EventAttend e={e} onChange={reload} /></div>
          {!native && <div className="sidebox"><h4>{merged ? 'Why you see it once' : 'Single source'}</h4>
            <p className="small muted">{merged ? `${e.sources.length} sources listed this event on the same date with a matching title and venue or organizer, so they were merged. Every source link is kept.` : 'Only one source lists this event so far. If another source adds it, duplicate detection merges them.'}</p></div>}
          {!native && <div className="sidebox"><h4>Something wrong?</h4>
            <p className="small muted">Report a wrong, changed or cancelled listing. An admin reviews every report.</p>
            {!report.open ? <button className="btn danger small" style={{ marginTop: 10 }} onClick={() => setReport({ ...report, open: true })}>Report a problem</button> : (
              <div>
                <Field label="Reason"><select id="report-reason" className="field" value={report.reason} onChange={(x) => setReport({ ...report, reason: x.target.value })}>
                  <option value="WRONG_DETAILS">Wrong details</option><option value="CHANGED">Changed</option><option value="CANCELLED">Cancelled</option><option value="DUPLICATE">Duplicate</option><option value="OTHER">Other</option></select></Field>
                <Field label="Details (optional)"><textarea id="report-message" className="field" value={report.message} onChange={(x) => setReport({ ...report, message: x.target.value })} /></Field>
                {!me?.user && <Field label="Your email (optional)"><input id="report-email" className="field" value={report.email} onChange={(x) => setReport({ ...report, email: x.target.value })} /></Field>}
                <div className="btnrow"><button className="btn small" onClick={sendReport}>Send report</button><button className="btn small secondary" onClick={() => setReport({ ...report, open: false })}>Cancel</button></div>
              </div>)}
          </div>}
        </div>
      </div>
      {me?.user && (attending ? <GuestList eventId={e.id} organizer={e.isOrganizer} /> : <div className="panel"><p className="sectiontitle">Guest list</p><p className="small muted" style={{ margin: 0 }}>{e.attendance.going} attending. {native ? 'Register' : 'Mark that you attend'} to see who else is going and connect with them.</p></div>)}
    </div>
  );
}
