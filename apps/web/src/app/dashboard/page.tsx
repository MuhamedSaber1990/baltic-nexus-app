'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { ROLE_NAMES } from '@/lib/directory';
import { useCan, useLive, useSession } from '@/components/providers';
import { Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { AddToCalendar } from '@/components/add-to-calendar';

interface Dash {
  attending: { id: string; title: string; startsAt: string; venueName: string | null; city: string; status: string; cancelledAt: string | null }[];
  meetings: { id: string; startsAt: string; endsAt: string; status: string; location: string | null; mode: string; with: { id: string; displayName: string }; needsAnswer: boolean }[];
  pendingConnectionRequests: number; pendingMeetingProposals: number; pendingFeedback: number; pendingIdeaRequests: number;
  suggestedEvents: { id: string; title: string; startsAt: string; venueName: string | null; matched?: string[] }[];
  checklist: { profile: boolean; interestsAndGoals: boolean; role: boolean; organization: boolean; eventRegistered: boolean; connected: boolean; ideaPosted: boolean | null };
}
interface Suggestion { person?: { id: string; displayName: string; accountType: string; profile: { headline: string | null } | null }; score: number; reasons: string[]; event: { id: string; title: string } }
interface Visit { id: string; company: string; startDate: string; endDate: string }

/** Visit agendas shared with the person, from another part of the platform. Missing endpoint (404) or errors: nothing is shown. */
function useVisits() {
  const [visits, setVisits] = useState<Visit[]>([]);
  useEffect(() => {
    let live = true;
    api<Visit[] | { items?: Visit[] }>('/me/visits').then((r) => { if (live) setVisits(Array.isArray(r) ? r : r?.items ?? []); }, () => {});
    return () => { live = false; };
  }, []);
  return visits;
}

function Checklist({ d }: { d: Dash['checklist'] }) {
  const t = useT();
  const { me } = useSession();
  const general = me?.user?.accountType === 'GENERAL';
  const steps = [
    { done: d.profile, label: 'Complete your profile', hint: 'A headline and your city help people know who you are.', href: '/onboarding?next=/dashboard' },
    { done: d.interestsAndGoals, label: 'Set your interests and goals', hint: 'They power event and people suggestions.', href: '/onboarding?next=/dashboard' },
    ...(general ? [{ done: d.role, label: 'Apply for a role', hint: 'Investors, Businesses, Startups and Entrepreneurs get more tools after approval.', href: '/account' }] : []),
    { done: d.organization, label: 'Join or create an organization', hint: 'Show where you work and organize events as a team.', href: '/organizations' },
    { done: d.eventRegistered, label: 'Register for an event', hint: 'Meet people on the guest list of events you attend.', href: '/events' },
    { done: d.connected, label: 'Connect with someone', hint: 'Connections can message you and meet you.', href: '/network' },
    ...(d.ideaPosted !== null ? [{ done: d.ideaPosted, label: 'Post an idea', hint: 'Share it anonymously with Investors and Businesses.', href: '/ideas/new' }] : []),
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <div className="panel">
      <div className="between">
        <p className="sectiontitle" style={{ margin: 0 }}>{t('Get started')}</p>
        <span className="small muted">{t('{done} of {total} done', { done, total: steps.length })}</span>
      </div>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}><span style={{ width: `${(done / steps.length) * 100}%` }} /></div>
      <div className="checklist">{steps.map((s) => (
        <Link key={s.label} href={s.href} className={`checkstep ${s.done ? 'done' : ''}`}>
          <span className="checkmark" aria-hidden="true">{s.done ? '✓' : ''}</span>
          <span><b>{t(s.label)}</b><br /><span className="small muted">{t(s.hint)}</span></span>
          <span className="sr-only">{s.done ? t('Done') : t('To do')}</span>
        </Link>))}</div>
    </div>
  );
}

function Dashboard() {
  const t = useT();
  const f = useFormat();
  const { me } = useSession();
  const can = useCan();
  const { data, reload } = useApi<Dash>('/dashboard');
  const { data: people } = useApi<Suggestion[]>('/matching/suggestions');
  const visits = useVisits();
  useLive(['meeting', 'connection', 'notification'], useCallback(() => reload(), [reload]));
  if (!data) return <Loading />;
  const app = me?.application;
  const when = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  const toAnswer = data.meetings.filter((m) => m.needsAnswer);
  const upcoming = data.meetings.filter((m) => !m.needsAnswer);
  const pending = [
    data.pendingConnectionRequests > 0 && { href: '/network', text: t('{n} connection requests waiting', { n: data.pendingConnectionRequests }) },
    data.pendingMeetingProposals > 0 && { href: '/calendar', text: t('{n} meeting proposals to answer', { n: data.pendingMeetingProposals }) },
    data.pendingIdeaRequests > 0 && { href: '/ideas/inbox', text: t('{n} requests about your ideas', { n: data.pendingIdeaRequests }) },
  ].filter(Boolean) as { href: string; text: string }[];
  const meetingRow = (m: Dash['meetings'][number]) => (
    <div key={m.id} className="listrow" style={{ display: 'block' }}>
      <div className="between">
        <span><b>{m.with.displayName}</b><br /><span className="small muted">{when(m.startsAt)} · {m.mode === 'ONLINE' ? t('Video call') : m.location ?? t('Place to be agreed')}</span></span>
        <Status value={m.status === 'ACCEPTED' ? 'CONFIRMED' : 'PENDING'} text={m.needsAnswer ? t('Answer needed') : m.status === 'ACCEPTED' ? t('Confirmed') : t('Waiting for an answer')} />
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        {m.needsAnswer && <Link className="btn small" href="/calendar">{t('Answer')}</Link>}
        <AddToCalendar icsPath={`/meetings/${m.id}/ics`} item={{ title: t('Meeting with {name}', { name: m.with.displayName }), startsAt: m.startsAt, endsAt: m.endsAt, location: m.mode === 'ONLINE' ? null : m.location }} />
      </div>
    </div>);
  return (
    <div className="stack">
      {app?.status === 'PENDING' && <div className="notice">{t('Your application to be {role} is waiting for an admin. Meanwhile you can attend events and meet people there.', { role: t(ROLE_NAMES[app.requestedType] ?? app.requestedType) })}</div>}
      {app?.status === 'REJECTED' && me?.user?.accountType === 'GENERAL' && <div className="notice warn">{t('Your {role} application was not approved.', { role: t(ROLE_NAMES[app.requestedType] ?? app.requestedType) })}{app.decisionNote ? ` ${app.decisionNote}` : ''} <Link href="/account">{t('You can apply again from your account.')}</Link></div>}
      <Checklist d={data.checklist} />

      {(pending.length > 0 || data.pendingFeedback > 0) && <div className="panel">
        <p className="sectiontitle">{t('Waiting for you')}</p>
        <div className="row">
          {pending.map((p) => <Link key={p.href} className="btn" href={p.href}>{p.text}</Link>)}
          {data.pendingFeedback > 0 && <Link className="btn secondary" href="/feedback">{t('Give feedback on {n} recent events or meetings', { n: data.pendingFeedback })}</Link>}
        </div>
      </div>}

      {visits.length > 0 && <div className="panel">
        <p className="sectiontitle">{t('Your visit agendas')}</p>
        <div className="list">{visits.map((v) => (
          <Link key={v.id} href={`/visits/${v.id}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span><b>{v.company}</b><br /><span className="small muted">{f.date(v.startDate, { day: 'numeric', month: 'short' })} – {f.date(v.endDate, { day: 'numeric', month: 'short', year: 'numeric' })}</span></span>
            <span className="textbtn">{t('Open')} →</span>
          </Link>))}</div>
      </div>}

      <div className="dashgrid">
        <div className="panel">
          <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Your next events')}</p><Link className="textbtn" href="/events/mine">{t('All')}</Link></div>
          {data.attending.length ? <div className="list" style={{ marginTop: 8 }}>{data.attending.map((e) => (
            <Link key={e.id} href={`/events/${e.id}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
              <span><b>{e.title}</b><br /><span className="small muted">{when(e.startsAt)} · {e.venueName ?? e.city}</span></span>
              <Status value={e.cancelledAt ? 'CANCELLED' : e.status === 'WAITLISTED' ? 'PENDING' : 'CONFIRMED'} text={e.cancelledAt ? t('Cancelled') : e.status === 'WAITLISTED' ? t('Waitlist') : t('Going')} />
            </Link>))}</div> : <p className="small muted">{t('You are not attending anything yet.')} <Link href="/events">{t('Browse Vilnius events')}</Link></p>}
        </div>
        <div className="panel">
          <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Meetings')}</p><Link className="textbtn" href="/calendar">{t('Calendar')}</Link></div>
          {toAnswer.length > 0 && <><p className="small" style={{ margin: '10px 0 0' }}><b>{t('To answer')}</b></p><div className="list">{toAnswer.map(meetingRow)}</div></>}
          {upcoming.length > 0 && <><p className="small" style={{ margin: '10px 0 0' }}><b>{t('Upcoming')}</b></p><div className="list">{upcoming.map(meetingRow)}</div></>}
          {!data.meetings.length && <p className="small muted">{t('No meetings yet. Connect with people at events, then propose a meeting from your conversation.')}</p>}
        </div>
      </div>

      <div className="dashgrid">
        <div className="panel">
          <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('People to meet')}</p>{can('people.search') && <Link className="textbtn" href="/people">{t('Find people')}</Link>}</div>
          {people?.some((s) => s.person) ? <div className="list" style={{ marginTop: 8 }}>{people.filter((s) => s.person).slice(0, 6).map((s) => (
            <div key={s.person!.id} className="listrow">
              <span style={{ minWidth: 0 }}><Link href={`/people/${s.person!.id}`} style={{ color: 'inherit' }}><b>{s.person!.displayName}</b></Link>
                <span className="small muted"> · {t(ROLE_NAMES[s.person!.accountType] ?? s.person!.accountType)}{s.person!.profile?.headline ? ` · ${s.person!.profile.headline}` : ''}</span>
                <div className="small muted">{t('{n}% match', { n: Math.round(s.score * 100) })}{s.reasons[0] ? ` · ${s.reasons[0]}` : ''} · <Link href={`/events/${s.event.id}`}>{s.event.title}</Link></div></span>
            </div>))}</div> : <p className="small muted">{t('Register for events to see who you should meet there.')}</p>}
        </div>
        <div className="panel">
          <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Events you might like')}</p><Link className="textbtn" href="/events">{t('All events')}</Link></div>
          {data.suggestedEvents.length ? <div className="list" style={{ marginTop: 8 }}>{data.suggestedEvents.map((e) => (
            <Link key={e.id} href={`/events/${e.id}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
              <span><b>{e.title}</b><br /><span className="small muted">{when(e.startsAt)}{e.venueName ? ` · ${e.venueName}` : ''}</span></span>
            </Link>))}</div> : <p className="small muted">{t('Add interests on your profile to get suggestions.')} <Link href="/onboarding?next=/dashboard">{t('Edit profile')}</Link></p>}
        </div>
      </div>

      <div className="row">
        <Link className="btn secondary" href="/events">{t('Browse events')}</Link>
        <Link className="btn secondary" href="/events/new">{t('Add an event')}</Link>
        <Link className="btn secondary" href="/network">{t('Connections')}</Link>
      </div>
    </div>
  );
}

export default function Page() {
  const t = useT();
  const { me } = useSession();
  return <><PageHead eyebrow={t('Dashboard')} title={me?.user ? t('Welcome, {name}', { name: me.user.displayName.split(' ')[0]! }) : t('Dashboard')}
    sub={t('Your events, meetings and people to meet in the Vilnius ecosystem, in one place.')} /><SignedIn what="your dashboard"><Dashboard /></SignedIn></>;
}
