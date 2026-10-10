'use client';
import Link from 'next/link';
import { useCallback } from 'react';
import { useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { ROLE_NAMES } from '@/lib/directory';
import { useCan, useLive, useSession } from '@/components/providers';
import { Loading, PageHead, SignedIn, Status } from '@/components/ui';

interface Dash {
  attending: { id: string; title: string; startsAt: string; venueName: string | null; city: string; status: string; cancelledAt: string | null }[];
  meetings: { id: string; startsAt: string; status: string; location: string | null; mode: string; with: { id: string; displayName: string }; needsAnswer: boolean }[];
  pendingConnectionRequests: number; pendingMeetingProposals: number; pendingFeedback: number;
  suggestedEvents: { id: string; title: string; startsAt: string; venueName: string | null; matched?: string[] }[];
}

interface Suggestion { person?: { id: string; displayName: string; accountType: string; profile: { headline: string | null } | null }; score: number; reasons: string[]; event: { id: string; title: string } }

function Dashboard() {
  const { me } = useSession();
  const can = useCan();
  const { data, reload } = useApi<Dash>('/dashboard');
  const { data: people } = useApi<Suggestion[]>('/matching/suggestions');
  useLive(['meeting', 'connection', 'notification'], useCallback(() => reload(), [reload]));
  if (!data) return <Loading />;
  const app = me?.application;
  return (
    <div className="stack">
      {app?.status === 'PENDING' && <div className="notice">Your application to be {ROLE_NAMES[app.requestedType]} is waiting for an admin. Meanwhile you can attend events and meet people there.</div>}
      {app?.status === 'REJECTED' && me?.user?.accountType === 'GENERAL' && <div className="notice warn">Your {ROLE_NAMES[app.requestedType]} application wasn’t approved{app.decisionNote ? `: ${app.decisionNote}` : '.'} You can apply again from <Link href="/account">your account</Link>.</div>}
      {(data.pendingConnectionRequests > 0 || data.pendingMeetingProposals > 0 || data.pendingFeedback > 0) && (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {data.pendingConnectionRequests > 0 && <Link className="btn" href="/network">{data.pendingConnectionRequests} connection request{data.pendingConnectionRequests > 1 ? 's' : ''} waiting</Link>}
          {data.pendingMeetingProposals > 0 && <Link className="btn" href="/calendar">{data.pendingMeetingProposals} meeting proposal{data.pendingMeetingProposals > 1 ? 's' : ''} to answer</Link>}
          {data.pendingFeedback > 0 && <Link className="btn secondary" href="/feedback">Rate {data.pendingFeedback} recent event{data.pendingFeedback > 1 ? 's or meetings' : ' or meeting'}</Link>}
        </div>)}
      <div className="grid2">
        <div className="panel">
          <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>Your next events</p><Link className="textbtn" href="/events/mine">All</Link></div>
          {data.attending.length ? <div className="list" style={{ marginTop: 8 }}>{data.attending.map((e) => (
            <Link key={e.id} href={`/events/${e.id}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
              <span><b>{e.title}</b><br /><span className="small muted">{fmtDateTime(e.startsAt)} · {e.venueName ?? e.city}</span></span>
              <Status value={e.cancelledAt ? 'CANCELLED' : e.status === 'WAITLISTED' ? 'PENDING' : 'CONFIRMED'} text={e.cancelledAt ? 'Cancelled' : e.status === 'WAITLISTED' ? 'Waitlist' : 'Going'} />
            </Link>))}</div> : <p className="small muted">You aren’t attending anything yet. <Link href="/events">Browse Vilnius events</Link>.</p>}
        </div>
        <div className="panel">
          <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>Meetings</p><Link className="textbtn" href="/calendar">Calendar</Link></div>
          {data.meetings.length ? <div className="list" style={{ marginTop: 8 }}>{data.meetings.map((m) => (
            <div key={m.id} className="listrow">
              <span><b>{m.with.displayName}</b><br /><span className="small muted">{fmtDateTime(m.startsAt)} · {m.mode === 'ONLINE' ? 'Video call' : m.location ?? 'Place to agree'}</span></span>
              <Status value={m.status === 'ACCEPTED' ? 'CONFIRMED' : 'PENDING'} text={m.needsAnswer ? 'Answer needed' : m.status === 'ACCEPTED' ? 'Confirmed' : 'Waiting'} />
            </div>))}</div> : <p className="small muted">No meetings yet. Connect with people at events, then propose a meeting from your conversation.</p>}
        </div>
      </div>
      {!!people?.length && <div className="panel">
        <p className="sectiontitle">People to meet at your events</p>
        <div className="list">{people.filter((s) => s.person).map((s) => (
          <div key={s.person!.id} className="listrow">
            <span style={{ minWidth: 0 }}><Link href={`/people/${s.person!.id}`} style={{ color: 'inherit' }}><b>{s.person!.displayName}</b></Link>
              <span className="small muted"> · {ROLE_NAMES[s.person!.accountType]}{s.person!.profile?.headline ? ` · ${s.person!.profile.headline}` : ''}</span>
              <div className="small muted">{Math.round(s.score * 100)}% match · {s.reasons[0] ?? ''} · at <Link href={`/events/${s.event.id}`}>{s.event.title}</Link></div></span>
          </div>))}</div>
      </div>}
      <div className="panel">
        <p className="sectiontitle">Events you might like</p>
        {data.suggestedEvents.length ? <div className="list">{data.suggestedEvents.map((e) => (
          <Link key={e.id} href={`/events/${e.id}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
            <span><b>{e.title}</b><br /><span className="small muted">{fmtDateTime(e.startsAt)}{e.venueName ? ` · ${e.venueName}` : ''}{e.matched?.length ? ` · matches ${e.matched.join(', ').toLowerCase()}` : ''}</span></span>
          </Link>))}</div> : <p className="small muted">Add interests on your <Link href="/onboarding?next=/dashboard">profile</Link> to get suggestions.</p>}
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Link className="btn secondary" href="/events">Browse events</Link>
        {can('events.create') && <Link className="btn secondary" href="/events/new">Create an event</Link>}
        {can('people.search') && <Link className="btn secondary" href="/people">Find people</Link>}
        <Link className="btn secondary" href="/network">Connections</Link>
      </div>
    </div>
  );
}

export default function Page() {
  const { me } = useSession();
  return <><PageHead eyebrow="Dashboard" title={me?.user ? `Hello, ${me.user.displayName.split(' ')[0]}` : 'Dashboard'} /><SignedIn what="your dashboard"><Dashboard /></SignedIn></>;
}
