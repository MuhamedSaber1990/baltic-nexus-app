'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { DateBox, ErrorBox, Field, Loading } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';
import { useFormat, useT } from '@/lib/i18n';
import type { EventDetail } from '@/lib/events';
import { AddToCalendar } from '@/components/add-to-calendar';
import { AccessCode, EventAttend } from '@/components/event-attend';
import { GuestList } from '@/components/guest-list';
import { AdminEventEdit } from '@/components/admin-event-edit';
import { Icon } from '@/components/icon';

const FORMAT: Record<string, string> = { IN_PERSON: 'In person', ONLINE: 'Online', HYBRID: 'Hybrid' };
const PRICE: Record<string, string> = { FREE: 'Free', PAID: 'Paid' };

function Restricted({ e, onChange }: { e: EventDetail; onChange: () => void }) {
  const t = useT();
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
        <div><div className="eyebrow">{t('Private event')}{e.organizerName ? ` · ${e.organizerName}` : ''}</div><h1 style={{ fontSize: 22, margin: '4px 0' }}>{e.title}</h1></div>
      </div>
      <p className="small muted">{t('Only invited guests see the place and the guest list.')}</p>
      {me?.user ? <AccessCode eventId={e.id} code={code} setCode={setCode} busy={busy} run={run} />
        : <Link className="btn" href={`/login?returnTo=/events/${e.id}`}>{t('Sign in to use your invitation or code')}</Link>}
    </div>
  );
}

export default function EventPage() {
  const t = useT();
  const f = useFormat();
  const { id } = useParams<{ id: string }>();
  const { data: e, error, reload } = useApi<EventDetail>(`/events/${id}`);
  const { me } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [report, setReport] = useState({ open: false, reason: 'WRONG_DETAILS', message: '', email: '' });
  const [editing, setEditing] = useState(false);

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
      setReport({ ...report, open: false }); toast(t('Thanks. An admin will review this listing.'));
    } catch (err) { toast((err as Error).message, 'error'); }
  }

  const native = e.origin === 'NATIVE';
  const merged = e.sources.length > 1;
  const isAdmin = !!me?.workspaces?.admin;
  const pageUrl = typeof window !== 'undefined' ? window.location.href : '';
  const attending = !!e.mine || e.isOrganizer;
  return (
    <div className="stack">
      {e.status === 'PENDING_REVIEW' && <div className="notice warn">{t('This event is waiting for an admin to approve it. Only you can see it until then.')}</div>}
      {editing && <AdminEventEdit e={{ ...e, summary: e.summary ?? null, endsAt: e.endsAt ?? null, venueName: e.venueName ?? null, canonicalUrl: e.canonicalUrl ?? null, organizerName: e.organizerName ?? null }}
        onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
      <div className="grid2">
        <div className="panel">
          <div className="row" style={{ alignItems: 'center', gap: 16, borderBottom: '1px solid var(--line)', paddingBottom: 18, marginBottom: 18 }}>
            <DateBox date={e.startsAt} />
            <div style={{ minWidth: 0 }}>
              <div className="eyebrow">{e.city}</div>
              <h1 style={{ fontSize: 22, margin: '4px 0 8px' }}>{e.title}</h1>
              <div className="tags">{e.visibility === 'PRIVATE' && <span className="tag">{t('Private')}</span>}{native && <span className="tag">{t('On Baltic Nexus')}</span>}
                {[...e.audienceTags, ...e.topicTags].map((x) => <span key={x} className="tag">{t(x)}</span>)}<span className="tag">{e.language.toUpperCase()}</span></div>
            </div>
          </div>
          {e.cancelledAt && <div className="notice bad">{t('The organizers cancelled this event.')}</div>}
          {e.summary && <><p className="sectiontitle">{t('About this event')}</p><p className="muted" style={{ fontSize: 14, whiteSpace: 'pre-line' }}>{e.summary}</p></>}
          <div className="metrics facts" style={{ margin: '16px 0' }}>
            <div className="metric"><span>{t('When')}</span><strong>{e.allDay
              ? `${f.date(e.startsAt)}${e.endsAt && f.date(e.endsAt) !== f.date(e.startsAt) ? ` – ${f.date(e.endsAt)}` : ''} · ${t('All day')}`
              : `${f.date(e.startsAt)} · ${f.time(e.startsAt)}${e.endsAt ? `–${f.time(e.endsAt)}` : ''}`}</strong></div>
            <div className="metric"><span>{t('Where')}</span><strong>{e.venueName ?? e.city}{e.address ? `, ${e.address}` : ''}</strong></div>
            <div className="metric"><span>{native ? t('Attending') : t('Format and price')}</span><strong>{native
              ? `${e.attendance.registered}${e.capacity ? ` / ${e.capacity}` : ''}${e.attendance.waitlisted ? ` · ${t('{n} waiting', { n: e.attendance.waitlisted })}` : ''}`
              : `${t(FORMAT[e.format] ?? e.format)} · ${e.priceType === 'UNKNOWN' ? t('See the event page') : t(PRICE[e.priceType] ?? e.priceType)}`}</strong></div>
          </div>
          {!!e.sources.length && <>
            <p className="sectiontitle">{t('Listed on')}</p>
            <div className="list">{e.sources.map((s, i) => (
              <div key={i} className="listrow">
                <span><b>{s.name}</b><br /><span className="small muted">{s.attribution ?? s.type}</span></span>
                {s.url ? <a className="textbtn" href={s.url} target="_blank" rel="noopener noreferrer">{t('Open')} ↗</a> : <span className="small muted">{t('No public link')}</span>}
              </div>))}</div>
            <p className="small muted" style={{ marginTop: 12 }}>{t('Last checked {date}', { date: `${f.date(e.lastCheckedAt)} · ${f.time(e.lastCheckedAt)}` })}</p>
          </>}
          <div className="btnrow">
            <AddToCalendar small={false} icsPath={`/events/${id}/ics`} item={{ title: e.title, startsAt: e.startsAt, endsAt: e.endsAt, details: e.summary, location: [e.venueName, e.address, e.city].filter(Boolean).join(', '), link: pageUrl }} />
            <button className="btn secondary" onClick={toggleSave}><Icon name="heart" size={15} />{e.saved ? t('Saved') : t('Save event')}</button>
            {e.isOrganizer && native && <Link className="btn" href={`/events/${id}/manage`}>{t('Manage event')}</Link>}
            {isAdmin && !editing && <button className="btn secondary" onClick={() => setEditing(true)}><Icon name="settings" size={15} />{t('Edit as admin')}</button>}
          </div>
        </div>
        <div className="stack">
          {(e.organizerPage || e.organizerName) && <div className="sidebox organizer-side">
            <h4>{t('Organized by')}</h4>
            {e.organizerPage ? <Link href={`/organizations/${e.organizerPage.slug}`} className="organizer-link"><Icon name="building" size={18} /><b>{e.organizerPage.name}</b></Link>
              : <p className="m0"><b>{e.organizerName}</b></p>}
          </div>}
          <div className="sidebox"><h4>{native ? t('Your place') : t('Going?')}</h4><EventAttend e={e} onChange={reload} /></div>
          {!native && <div className="sidebox"><h4>{merged ? t('Why you see it once') : t('Single source')}</h4>
            <p className="small muted">{merged ? t('{n} sources listed this event on the same date with a matching title and venue or organizer, so they were merged. Every source link is kept.', { n: e.sources.length })
              : t('Only one source lists this event so far. If another source adds it, duplicate detection merges them.')}</p></div>}
          {!native && <div className="sidebox"><h4>{t('Something wrong?')}</h4>
            <p className="small muted">{t('Report a wrong, changed or cancelled listing. An admin reviews every report.')}</p>
            {!report.open ? <button className="btn danger small" style={{ marginTop: 10 }} onClick={() => setReport({ ...report, open: true })}>{t('Report a problem')}</button> : (
              <div>
                <Field label={t('Reason')}><select id="report-reason" className="field" value={report.reason} onChange={(x) => setReport({ ...report, reason: x.target.value })}>
                  <option value="WRONG_DETAILS">{t('Wrong details')}</option><option value="CHANGED">{t('Changed')}</option><option value="CANCELLED">{t('Cancelled')}</option><option value="DUPLICATE">{t('Duplicate')}</option><option value="OTHER">{t('Other')}</option></select></Field>
                <Field label={t('Details (optional)')}><textarea id="report-message" className="field" value={report.message} onChange={(x) => setReport({ ...report, message: x.target.value })} /></Field>
                {!me?.user && <Field label={t('Your email (optional)')}><input id="report-email" className="field" value={report.email} onChange={(x) => setReport({ ...report, email: x.target.value })} /></Field>}
                <div className="btnrow"><button className="btn small" onClick={sendReport}>{t('Send report')}</button><button className="btn small secondary" onClick={() => setReport({ ...report, open: false })}>{t('Cancel')}</button></div>
              </div>)}
          </div>}
        </div>
      </div>
      {me?.user && (attending ? <GuestList eventId={e.id} organizer={e.isOrganizer} />
        : <div className="panel"><p className="sectiontitle">{t('Guest list')}</p><p className="small muted m0">{t('{n} attending.', { n: e.attendance.going })} {native ? t('Register to see who else is going and connect with them.') : t('Mark that you attend to see who else is going and connect with them.')}</p></div>)}
    </div>
  );
}
