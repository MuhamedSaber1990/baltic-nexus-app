'use client';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDate, fmtTime } from '@/lib/format';
import { useLive, useToast } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface Item { kind: 'event' | 'meeting'; id: string; title: string; startsAt: string; endsAt: string; location: string; status: string; mine?: boolean; with?: { id: string; displayName: string }; note?: string | null; mode?: string }

const TEXT: Record<string, string> = { PROPOSED: 'Waiting for answer', ACCEPTED: 'Confirmed', DECLINED: 'Declined', CANCELLED: 'Cancelled', GOING: 'Going', REGISTERED: 'Registered', CHECKED_IN: 'Checked in', WAITLISTED: 'Waitlist' };
const TONE: Record<string, string> = { PROPOSED: 'PENDING', ACCEPTED: 'CONFIRMED', GOING: 'CONFIRMED', REGISTERED: 'CONFIRMED', CHECKED_IN: 'CONFIRMED', WAITLISTED: 'PENDING', DECLINED: 'DECLINED', CANCELLED: 'CANCELLED' };

function Subscribe() {
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const { data, reload } = useApi<{ url: string; webcal: string }>(shown ? '/calendar/feed-url' : null);
  async function rotate() {
    try { await api('/calendar/feed-url/rotate', { method: 'POST' }); reload(); toast('New link made. Calendars using the old one stop updating.'); } catch (e) { toast((e as Error).message, 'error'); }
  }
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast('Link copied.'), () => toast('Copy failed. Select the link instead.', 'error'));
  return (
    <div className="panel">
      <p className="sectiontitle">Add to your calendar app</p>
      <p className="small muted">A private link that keeps Google Calendar, Outlook or Apple Calendar up to date with your events and meetings. Anyone with the link can see them, so keep it to yourself.</p>
      {!shown ? <button className="btn small" onClick={() => setShown(true)}>Show my calendar link</button> : !data ? <Loading /> : (
        <div className="stack">
          <input id="cal-url" className="field" readOnly value={data.url} onFocus={(e) => e.target.select()} aria-label="Calendar link" />
          <span className="row"><button className="btn small" onClick={() => copy(data.url)}>Copy link</button><a className="btn small secondary" href={data.webcal}>Open in calendar app</a><button className="textbtn danger" onClick={rotate}>Make a new link</button></span>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li><b>Google Calendar:</b> Other calendars → + → From URL, then paste the link.</li>
            <li><b>Outlook:</b> Add calendar → Subscribe from web, then paste the link.</li>
            <li><b>Apple Calendar:</b> File → New Calendar Subscription, or tap “Open in calendar app” on iPhone.</li>
          </ul>
        </div>)}
    </div>
  );
}

function Agenda() {
  const toast = useToast();
  const { data, reload } = useApi<Item[]>('/calendar/agenda');
  const [cutoff] = useState(() => Date.now() - 3600_000);
  useLive(['meeting'], useCallback(() => reload(), [reload]));
  if (!data) return <Loading />;
  async function act(id: string, action: string, done: string) {
    try { await api(`/meetings/${id}/${action}`, { method: 'POST' }); toast(done); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  const upcoming = data.filter((i) => new Date(i.endsAt).getTime() >= cutoff);
  if (!upcoming.length) return <Empty>Nothing planned. Register for an <Link href="/events">event</Link>, or propose a meeting to one of your connections.</Empty>;
  const days = [...new Set(upcoming.map((i) => fmtDate(i.startsAt, { weekday: 'long', day: 'numeric', month: 'long' })))];
  return (
    <div className="stack">{days.map((d) => (
      <div key={d} className="panel">
        <p className="sectiontitle">{d}</p>
        <div className="list">{upcoming.filter((i) => fmtDate(i.startsAt, { weekday: 'long', day: 'numeric', month: 'long' }) === d).map((i) => (
          <div key={`${i.kind}-${i.id}`} className="listrow" style={{ display: 'block' }}>
            <div className="between">
              <span><span className="small muted" style={{ fontFamily: 'var(--font-mono)' }}>{fmtTime(i.startsAt)}–{fmtTime(i.endsAt)}</span>{' '}
                {i.kind === 'event' ? <Link href={`/events/${i.id}`}><b>{i.title}</b></Link> : <b>{i.with ? <>Meeting with <Link href={`/people/${i.with.id}`}>{i.with.displayName}</Link></> : i.title}</b>}</span>
              <Status value={TONE[i.status] ?? i.status} text={TEXT[i.status] ?? i.status} />
            </div>
            <p className="small muted" style={{ margin: '4px 0' }}>{i.location}{i.note ? ` · “${i.note}”` : ''}</p>
            {i.kind === 'meeting' && i.status !== 'CANCELLED' && i.status !== 'DECLINED' && <span className="row">
              {i.status === 'PROPOSED' && !i.mine && <><button className="btn small" onClick={() => act(i.id, 'accept', 'Accepted.')}>Accept</button><button className="btn small secondary" onClick={() => act(i.id, 'decline', 'Declined.')}>Decline</button></>}
              <button className="textbtn danger" onClick={() => act(i.id, 'cancel', 'Meeting cancelled.')}>Cancel meeting</button>
            </span>}
          </div>))}</div>
      </div>))}</div>
  );
}

export default function Page() {
  return <><PageHead eyebrow="Calendar" title="Your schedule" sub="Events you attend and 1-on-1 meetings, in Vilnius time." />
    <SignedIn what="your calendar"><div className="grid2"><Agenda /><Subscribe /></div></SignedIn></>;
}
