'use client';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { useLive, useToast } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { AddToCalendar } from '@/components/add-to-calendar';
import { addDays, dayKey, dayStart, itemHref, Timetable, weekday, type AgendaItem } from '@/components/timetable';

const TEXT: Record<string, string> = { PROPOSED: 'Waiting for an answer', ACCEPTED: 'Confirmed', DECLINED: 'Declined', CANCELLED: 'Cancelled', GOING: 'Going', REGISTERED: 'Registered', CHECKED_IN: 'Checked in', WAITLISTED: 'Waitlist' };
const TONE: Record<string, string> = { PROPOSED: 'PENDING', ACCEPTED: 'CONFIRMED', GOING: 'CONFIRMED', REGISTERED: 'CONFIRMED', CHECKED_IN: 'CONFIRMED', WAITLISTED: 'PENDING', DECLINED: 'DECLINED', CANCELLED: 'CANCELLED' };
const blockTone = (i: AgendaItem) => (i.status === 'CANCELLED' || i.status === 'DECLINED' ? 'off' : i.status === 'PROPOSED' || i.status === 'WAITLISTED' ? 'tentative' : '');

function Subscribe() {
  const t = useT();
  const toast = useToast();
  const [shown, setShown] = useState(false);
  const { data, reload } = useApi<{ url: string; webcal: string }>(shown ? '/calendar/feed-url' : null);
  async function rotate() {
    try { await api('/calendar/feed-url/rotate', { method: 'POST' }); reload(); toast(t('New link made. Calendars using the old one stop updating.')); } catch (e) { toast((e as Error).message, 'error'); }
  }
  const copy = (s: string) => navigator.clipboard.writeText(s).then(() => toast(t('Link copied.')), () => toast(t('Copy failed. Select the link instead.'), 'error'));
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Add to your calendar app')}</p>
      <p className="small muted">{t('A private link that keeps Google Calendar, Outlook or Apple Calendar up to date with your events and meetings. Anyone with the link can see them, so keep it to yourself.')}</p>
      {!shown ? <button className="btn small" onClick={() => setShown(true)}>{t('Show my calendar link')}</button> : !data ? <Loading /> : (
        <div className="stack">
          <input id="cal-url" className="field" readOnly value={data.url} onFocus={(e) => e.target.select()} aria-label={t('Calendar link')} />
          <span className="row"><button className="btn small" onClick={() => copy(data.url)}>{t('Copy link')}</button><a className="btn small secondary" href={data.webcal}>{t('Open in calendar app')}</a><button className="textbtn danger" onClick={rotate}>{t('Make a new link')}</button></span>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>{t('Google Calendar: Other calendars → + → From URL, then paste the link.')}</li>
            <li>{t('Outlook: Add calendar → Subscribe from web, then paste the link.')}</li>
            <li>{t('Apple Calendar: File → New Calendar Subscription, or tap “Open in calendar app” on iPhone.')}</li>
          </ul>
        </div>)}
    </div>
  );
}

/** One item with its actions: answer or cancel a meeting, add it to a calendar, open its page. */
function ItemRow({ i, onChange }: { i: AgendaItem; onChange: () => void }) {
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  async function act(action: string, done: string) {
    try { await api(`/meetings/${i.id}/${action}`, { method: 'POST' }); toast(done); onChange(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  const href = itemHref(i);
  const open = i.status !== 'CANCELLED' && i.status !== 'DECLINED';
  const title = i.kind === 'meeting' && i.with ? <>{t('Meeting with')} <Link href={`/people/${i.with.id}`}>{i.with.displayName}</Link></> : href ? <Link href={href}>{i.title}</Link> : i.title;
  return (
    <div className="listrow" style={{ display: 'block' }}>
      <div className="between">
        <span><span className="small muted" style={{ fontFamily: 'var(--font-mono)' }}>{f.time(i.startsAt)}–{f.time(i.endsAt)}</span> <b>{title}</b></span>
        <Status value={TONE[i.status] ?? i.status} text={t(TEXT[i.status] ?? i.status)} />
      </div>
      <p className="small muted" style={{ margin: '4px 0' }}>{i.location}{i.note ? ` · “${i.note}”` : ''}</p>
      {open && (i.kind === 'meeting' || i.kind === 'event') && <span className="row">
        {i.kind === 'meeting' && i.status === 'PROPOSED' && !i.mine && <><button className="btn small" onClick={() => act('accept', t('Meeting accepted.'))}>{t('Accept')}</button><button className="btn small secondary" onClick={() => act('decline', t('Meeting declined.'))}>{t('Decline')}</button></>}
        <AddToCalendar icsPath={i.kind === 'meeting' ? `/meetings/${i.id}/ics` : `/events/${i.id}/ics`}
          item={{ title: i.kind === 'meeting' && i.with ? t('Meeting with {name}', { name: i.with.displayName }) : i.title, startsAt: i.startsAt, endsAt: i.endsAt, details: i.note, location: i.location }} />
        {i.kind === 'meeting' && <button className="textbtn danger" onClick={() => act('cancel', t('Meeting cancelled.'))}>{t('Cancel meeting')}</button>}
      </span>}
    </div>
  );
}

function ListView() {
  const t = useT();
  const f = useFormat();
  const { data, reload } = useApi<AgendaItem[]>('/calendar/agenda');
  const [cutoff] = useState(() => Date.now() - 3600_000);
  useLive(['meeting'], useCallback(() => reload(), [reload]));
  if (!data) return <Loading />;
  const upcoming = data.filter((i) => new Date(i.endsAt).getTime() >= cutoff);
  if (!upcoming.length) return <Empty>{t('Nothing planned.')} <Link href="/events">{t('Browse events')}</Link></Empty>;
  const days = [...new Set(upcoming.map((i) => dayKey(i.startsAt)))];
  return (
    <div className="stack">{days.map((d) => (
      <div key={d} className="panel">
        <p className="sectiontitle">{f.date(`${d}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <div className="list">{upcoming.filter((i) => dayKey(i.startsAt) === d).map((i) => <ItemRow key={`${i.kind}-${i.id}`} i={i} onChange={reload} />)}</div>
      </div>))}</div>
  );
}

function GridView({ view }: { view: 'week' | 'day' }) {
  const t = useT();
  const f = useFormat();
  const [today] = useState(() => dayKey(Date.now()));
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState<AgendaItem | null>(null);
  const start = view === 'week' ? addDays(anchor, -weekday(anchor)) : anchor;
  const count = view === 'week' ? 7 : 1;
  const days = Array.from({ length: count }, (_, i) => addDays(start, i));
  const { data, reload } = useApi<AgendaItem[]>(`/calendar/agenda?from=${encodeURIComponent(dayStart(start).toISOString())}&to=${encodeURIComponent(dayStart(addDays(start, count)).toISOString())}`);
  useLive(['meeting'], useCallback(() => reload(), [reload]));
  const label = view === 'week'
    ? `${f.date(`${days[0]}T12:00:00Z`, { day: 'numeric', month: 'short' })} – ${f.date(`${days[6]}T12:00:00Z`, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : f.date(`${start}T12:00:00Z`, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const sel = selected && data?.find((i) => i.kind === selected.kind && i.id === selected.id);
  return (
    <div className="stack">
      <div className="between">
        <span className="row">
          <button className="btn small secondary" onClick={() => setAnchor(addDays(anchor, -count))} aria-label={t('Previous')}>←</button>
          <button className="btn small secondary" onClick={() => setAnchor(today)}>{t('Today')}</button>
          <button className="btn small secondary" onClick={() => setAnchor(addDays(anchor, count))} aria-label={t('Next')}>→</button>
          <b>{label}</b>
        </span>
        <span className="small muted">{t('Times in Vilnius time')}</span>
      </div>
      {!data ? <Loading /> : <Timetable days={days} items={data} today={today} selected={sel ? `${sel.kind}-${sel.id}` : undefined} onSelect={setSelected} tone={blockTone} />}
      {data && !data.length && <p className="small muted" style={{ margin: 0 }}>{t('Nothing planned in this period.')} <Link href="/events">{t('Browse events')}</Link></p>}
      {sel && <div className="panel list"><ItemRow i={sel} onChange={reload} /></div>}
    </div>
  );
}

function Schedule() {
  const t = useT();
  const [view, setView] = useState<'week' | 'day' | 'list'>('week');
  return (
    <div className="stack">
      <div className="segmented" role="tablist" aria-label={t('View')}>
        {(['week', 'day', 'list'] as const).map((v) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{t(v === 'week' ? 'Week' : v === 'day' ? 'Day' : 'List')}</button>)}
      </div>
      {view === 'list' ? <ListView /> : <GridView key={view} view={view} />}
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Calendar')} title={t('Your schedule')} sub={t('Events you attend, 1-on-1 meetings and visit agendas, in Vilnius time.')} />
    <SignedIn what="your calendar"><div className="stack"><Schedule /><Subscribe /></div></SignedIn></>;
}
