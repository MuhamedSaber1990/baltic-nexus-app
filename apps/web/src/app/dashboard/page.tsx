'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { ROLE_NAMES } from '@/lib/directory';
import { useCan, useLive, useSession } from '@/components/providers';
import { Loading, SignedIn } from '@/components/ui';
import { AddToCalendar } from '@/components/add-to-calendar';
import { Icon, type IconName } from '@/components/icon';

interface Dash {
  attending: { id: string; title: string; startsAt: string; venueName: string | null; city: string; status: string; cancelledAt: string | null }[];
  meetings: { id: string; startsAt: string; endsAt: string; status: string; location: string | null; mode: string; with: { id: string; displayName: string }; needsAnswer: boolean }[];
  pendingConnectionRequests: number; pendingMeetingProposals: number; pendingFeedback: number; pendingIdeaRequests: number;
  suggestedEvents: { id: string; title: string; startsAt: string; venueName: string | null; matched?: string[] }[];
  checklist: { profile: boolean; interestsAndGoals: boolean; role: boolean; organization: boolean; eventRegistered: boolean; connected: boolean; ideaPosted: boolean | null };
  stats?: { connections: number; upcomingEvents: number; meetingsThisWeek: number };
}
interface AgendaItem { kind: 'event' | 'meeting' | 'visit'; id: string; title: string; startsAt: string; endsAt: string; location: string; status: string; link: string }
interface Suggestion { person?: { id: string; displayName: string; accountType: string; profile: { headline: string | null } | null }; score: number; reasons: string[]; event: { id: string; title: string } }
interface Visit { id: string; company: string; startDate: string; endDate: string }
interface GovOverview { counts: { upcoming: number; inProgress: number; awaitingFeedback: number; pendingProposals: number; unconfirmedInstitutions: number } }

/** Visit agendas shared with the person. Missing endpoint or errors: nothing is shown. */
function useVisits() {
  const [visits, setVisits] = useState<Visit[]>([]);
  useEffect(() => {
    let live = true;
    api<Visit[] | { items?: Visit[] }>('/me/visits').then((r) => { if (live) setVisits(Array.isArray(r) ? r : r?.items ?? []); }, () => {});
    return () => { live = false; };
  }, []);
  return visits;
}

/** A link path from the absolute link the API builds for calendar apps. */
const pathOf = (link: string) => { try { return new URL(link).pathname; } catch { return link; } };
const KIND_ICON: Record<AgendaItem['kind'], IconName> = { event: 'ticket', meeting: 'users', visit: 'globe' };

/** The next two weeks as one timeline: events, meetings and visit agenda items, grouped by day. */
function NextUp({ items }: { items: AgendaItem[] }) {
  const t = useT();
  const f = useFormat();
  const days = new Map<string, AgendaItem[]>();
  for (const i of items) {
    const key = f.date(i.startsAt, { weekday: 'long', day: 'numeric', month: 'long' });
    days.set(key, [...(days.get(key) ?? []), i]);
  }
  if (!items.length) return (
    <div className="dash-empty">
      <Icon name="calendar" size={28} />
      <p><b>{t('Nothing planned for the next two weeks.')}</b><br />{t('Register for an event or propose a meeting, and it shows up here.')}</p>
      <Link className="btn small" href="/events">{t('Find an event')}</Link>
    </div>);
  return (
    <div className="nextup">{[...days.entries()].map(([day, list]) => (
      <section key={day} className="nextup-day">
        <h3>{day}</h3>
        <ul>{list.map((i) => (
          <li key={`${i.kind}-${i.id}`} className={`nextup-item kind-${i.kind} ${i.status === 'CANCELLED' ? 'is-cancelled' : ''}`}>
            <span className="nextup-time">{f.time(i.startsAt)}</span>
            <span className="nextup-dot" aria-hidden="true"><Icon name={KIND_ICON[i.kind]} size={14} /></span>
            <Link className="nextup-body" href={pathOf(i.link)}>
              <b>{i.title}</b>
              <span>{[i.location, i.kind === 'meeting' && i.status === 'PROPOSED' ? t('Waiting for an answer') : null, i.status === 'CANCELLED' ? t('Cancelled') : null, i.status === 'WAITLISTED' ? t('Waitlist') : null].filter(Boolean).join(' · ')}</span>
            </Link>
          </li>))}</ul>
      </section>))}</div>
  );
}

function Checklist({ d }: { d: Dash['checklist'] }) {
  const t = useT();
  const { me } = useSession();
  const general = me?.user?.accountType === 'GENERAL';
  const steps = [
    { done: d.profile, label: 'Complete your profile', href: '/onboarding?next=/dashboard' },
    { done: d.interestsAndGoals, label: 'Set your interests and goals', href: '/onboarding?next=/dashboard' },
    ...(general ? [{ done: d.role, label: 'Apply for a role', href: '/account' }] : []),
    { done: d.organization, label: 'Join or create an organization', href: '/organizations' },
    { done: d.eventRegistered, label: 'Register for an event', href: '/events' },
    { done: d.connected, label: 'Connect with someone', href: '/network' },
    ...(d.ideaPosted !== null ? [{ done: d.ideaPosted, label: 'Post an idea', href: '/ideas/new' }] : []),
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const pct = Math.round((done / steps.length) * 100);
  return (
    <section className="dash-card">
      <div className="dash-card-head">
        <h2>{t('Get started')}</h2>
        <span className="ring" style={{ '--pct': `${pct}%` } as CSSProperties} role="img" aria-label={t('{done} of {total} done', { done, total: steps.length })}><span>{done}/{steps.length}</span></span>
      </div>
      <ul className="dash-steps">{steps.map((s) => (
        <li key={s.label} className={s.done ? 'done' : ''}>
          <Link href={s.href}><span className="stepmark" aria-hidden="true">{s.done && <Icon name="check" size={13} />}</span>{t(s.label)}</Link>
        </li>))}</ul>
    </section>
  );
}

function Dashboard() {
  const t = useT();
  const f = useFormat();
  const { me } = useSession();
  const can = useCan();
  const { data, reload } = useApi<Dash>('/dashboard');
  const [range] = useState(() => { const from = new Date(Date.now() - 2 * 3600_000); return { from: from.toISOString(), to: new Date(from.getTime() + 14 * 86_400_000).toISOString() }; });
  const { data: agenda, reload: reloadAgenda } = useApi<AgendaItem[]>(`/calendar/agenda?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}`);
  const { data: people } = useApi<Suggestion[]>('/matching/suggestions');
  const { data: gov } = useApi<GovOverview>(me?.gov ? '/govilnius/overview' : null);
  const visits = useVisits();
  useLive(['meeting', 'connection', 'notification'], useCallback(() => { reload(); reloadAgenda(); }, [reload, reloadAgenda]));
  if (!data) return <Loading />;
  const app = me?.application;
  const toAnswer = data.meetings.filter((m) => m.needsAnswer);
  const waiting: { icon: IconName; href: string; text: string; strong?: boolean }[] = [
    ...toAnswer.map((m) => ({ icon: 'users' as IconName, href: '/calendar', text: t('{name} proposed a meeting on {date}', { name: m.with.displayName, date: `${f.date(m.startsAt)}, ${f.time(m.startsAt)}` }), strong: true })),
    ...(data.pendingConnectionRequests > 0 ? [{ icon: 'link' as IconName, href: '/network', text: t('{n} connection requests waiting', { n: data.pendingConnectionRequests }), strong: true }] : []),
    ...(data.pendingIdeaRequests > 0 ? [{ icon: 'bulb' as IconName, href: '/ideas/inbox', text: t('{n} requests about your ideas', { n: data.pendingIdeaRequests }), strong: true }] : []),
    ...(data.pendingFeedback > 0 ? [{ icon: 'star' as IconName, href: '/feedback', text: t('Give feedback on {n} recent events or meetings', { n: data.pendingFeedback }) }] : []),
    ...(me?.unread?.messages ? [{ icon: 'chat' as IconName, href: '/messages', text: t('{n} unread messages', { n: me.unread.messages }) }] : []),
  ];
  const stats: { icon: IconName; n: number; label: string; href: string }[] = [
    { icon: 'ticket', n: data.stats?.upcomingEvents ?? data.attending.length, label: t('Upcoming events'), href: '/events/mine' },
    { icon: 'calendar', n: data.stats?.meetingsThisWeek ?? 0, label: t('Meetings this week'), href: '/calendar' },
    { icon: 'users', n: data.stats?.connections ?? 0, label: t('Connections'), href: '/network' },
    { icon: 'chat', n: me?.unread?.messages ?? 0, label: t('Unread messages'), href: '/messages' },
  ];
  const actions: { icon: IconName; label: string; href: string; show: boolean }[] = [
    { icon: 'search', label: t('Find events'), href: '/events', show: true },
    { icon: 'plus', label: t('Add an event'), href: '/events/new', show: true },
    { icon: 'users', label: can('people.search') ? t('Find people') : t('Connections'), href: can('people.search') ? '/people' : '/network', show: true },
    { icon: 'bulb', label: t('Post an idea'), href: '/ideas/new', show: can('ideas.create') },
    { icon: 'briefcase', label: t('Idea Panel'), href: '/ideas', show: can('ideas.browse') },
    { icon: 'globe', label: t('Go Vilnius visits'), href: '/govilnius', show: !!me?.gov },
  ];
  const nextMeeting = data.meetings.find((m) => m.status === 'ACCEPTED');

  return (
    <div className="dash">
      {app?.status === 'PENDING' && <div className="notice">{t('Your application to be {role} is waiting for an admin. Meanwhile you can attend events and meet people there.', { role: t(ROLE_NAMES[app.requestedType] ?? app.requestedType) })}</div>}
      {app?.status === 'REJECTED' && me?.user?.accountType === 'GENERAL' && <div className="notice warn">{t('Your {role} application was not approved.', { role: t(ROLE_NAMES[app.requestedType] ?? app.requestedType) })}{app.decisionNote ? ` ${app.decisionNote}` : ''} <Link href="/account">{t('You can apply again from your account.')}</Link></div>}

      <nav className="dash-actions" aria-label={t('Quick actions')}>{actions.filter((a) => a.show).map((a) => (
        <Link key={a.href} href={a.href}><Icon name={a.icon} size={18} />{a.label}</Link>))}</nav>

      <div className="dash-stats">{stats.map((s) => (
        <Link key={s.label} href={s.href} className="dash-stat"><Icon name={s.icon} size={18} /><b>{s.n}</b><span>{s.label}</span></Link>))}</div>

      <div className="dash-main">
        <section className="dash-card dash-timeline">
          <div className="dash-card-head"><h2>{t('Next up')}</h2><Link className="textbtn" href="/calendar">{t('Open calendar')}</Link></div>
          {!agenda ? <Loading /> : <NextUp items={agenda.filter((i) => i.status !== 'DECLINED')} />}
          {nextMeeting && <div className="dash-nextmeeting">
            <span>{t('Next meeting with {name}', { name: nextMeeting.with.displayName })}: {f.date(nextMeeting.startsAt)}, {f.time(nextMeeting.startsAt)}</span>
            <AddToCalendar icsPath={`/meetings/${nextMeeting.id}/ics`} item={{ title: t('Meeting with {name}', { name: nextMeeting.with.displayName }), startsAt: nextMeeting.startsAt, endsAt: nextMeeting.endsAt, location: nextMeeting.mode === 'ONLINE' ? null : nextMeeting.location }} />
          </div>}
        </section>

        <div className="dash-side">
          <section className="dash-card">
            <div className="dash-card-head"><h2>{t('Waiting for you')}</h2>{waiting.length > 0 && <span className="count">{waiting.length}</span>}</div>
            {waiting.length ? <ul className="dash-waiting">{waiting.map((w) => (
              <li key={w.text}><Link href={w.href} className={w.strong ? 'strong' : ''}><Icon name={w.icon} size={16} /><span>{w.text}</span></Link></li>))}</ul>
              : <p className="small muted" style={{ margin: 0 }}>{t('You are all caught up.')}</p>}
          </section>

          {gov && <section className="dash-card dash-gov">
            <div className="dash-card-head"><h2>{t('Go Vilnius visits')}</h2><Link className="textbtn" href="/govilnius/visits">{t('Open')}</Link></div>
            <ul className="dash-govstats">
              <li><b>{gov.counts.inProgress}</b>{t('in progress')}</li>
              <li><b>{gov.counts.upcoming}</b>{t('upcoming')}</li>
              <li className={gov.counts.pendingProposals ? 'attn' : ''}><b>{gov.counts.pendingProposals}</b>{t('proposals to review')}</li>
              <li className={gov.counts.unconfirmedInstitutions ? 'attn' : ''}><b>{gov.counts.unconfirmedInstitutions}</b>{t('confirmations missing')}</li>
            </ul>
          </section>}

          {visits.length > 0 && <section className="dash-card">
            <div className="dash-card-head"><h2>{t('Your visit agendas')}</h2></div>
            <ul className="dash-waiting">{visits.map((v) => (
              <li key={v.id}><Link href={`/visits/${v.id}`} className="strong"><Icon name="globe" size={16} /><span>{v.company}<br /><small>{f.date(v.startDate, { day: 'numeric', month: 'short' })} – {f.date(v.endDate, { day: 'numeric', month: 'short', year: 'numeric' })}</small></span></Link></li>))}</ul>
          </section>}

          <Checklist d={data.checklist} />
        </div>
      </div>

      <div className="dash-lower">
        <section className="dash-card">
          <div className="dash-card-head"><h2>{t('People to meet')}</h2>{can('people.search') && <Link className="textbtn" href="/people">{t('Find people')}</Link>}</div>
          {people?.some((s) => s.person) ? <ul className="dash-people">{people.filter((s) => s.person).slice(0, 6).map((s) => (
            <li key={s.person!.id}>
              <span className="avatar" aria-hidden="true">{s.person!.displayName.slice(0, 1).toUpperCase()}</span>
              <span className="dash-person">
                <Link href={`/people/${s.person!.id}`}><b>{s.person!.displayName}</b></Link>
                <span className="small muted">{t(ROLE_NAMES[s.person!.accountType] ?? s.person!.accountType)}{s.person!.profile?.headline ? ` · ${s.person!.profile.headline}` : ''}</span>
                <span className="small">{s.reasons[0] ? `${s.reasons[0]} · ` : ''}<Link href={`/events/${s.event.id}`}>{s.event.title}</Link></span>
              </span>
              <span className="match" title={t('{n}% match', { n: Math.round(s.score * 100) })}><span style={{ width: `${Math.round(s.score * 100)}%` }} /><em>{Math.round(s.score * 100)}%</em></span>
            </li>))}</ul> : <p className="small muted" style={{ margin: 0 }}>{t('Register for events to see who you should meet there.')}</p>}
        </section>

        <section className="dash-card">
          <div className="dash-card-head"><h2>{t('Events you might like')}</h2><Link className="textbtn" href="/events">{t('All events')}</Link></div>
          {data.suggestedEvents.length ? <ul className="dash-events">{data.suggestedEvents.map((e) => (
            <li key={e.id}><Link href={`/events/${e.id}`}>
              <span className="datechip"><b>{f.date(e.startsAt, { day: 'numeric' })}</b><span>{f.month(e.startsAt)}</span></span>
              <span><b>{e.title}</b><br /><span className="small muted">{f.date(e.startsAt, { weekday: 'short' })}, {f.time(e.startsAt)}{e.venueName ? ` · ${e.venueName}` : ''}</span></span>
            </Link></li>))}</ul>
            : <p className="small muted" style={{ margin: 0 }}>{t('Add interests on your profile to get suggestions.')} <Link href="/onboarding?next=/dashboard">{t('Edit profile')}</Link></p>}
        </section>
      </div>
    </div>
  );
}

const GOV_LEVEL: Record<string, string> = { IT_ADMIN: 'IT admin', LEAD: 'Lead', MEMBER: 'Member', PARTNER: 'Partner', REGIONAL: 'Regional' };

function Greeting() {
  const t = useT();
  const f = useFormat();
  const { me } = useSession();
  const [now] = useState(() => new Date());
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vilnius', hour: 'numeric', hourCycle: 'h23' }).format(now));
  const name = me?.user?.displayName.split(' ')[0] ?? '';
  const hello = hour < 12 ? t('Good morning, {name}', { name }) : hour < 18 ? t('Good afternoon, {name}', { name }) : t('Good evening, {name}', { name });
  const role = me?.user ? (me.user.platformRole === 'ADMIN' ? t('Admin') : t(ROLE_NAMES[me.user.accountType] ?? me.user.accountType)) : '';
  return (
    <header className="dash-hello">
      <p className="dash-date">{f.date(now, { weekday: 'long', day: 'numeric', month: 'long' })}, {t('Lithuania')}</p>
      <h1>{me?.user ? hello : t('Dashboard')}</h1>
      {me?.user && <p className="dash-role"><span className="chip-role">{role}</span>{me.gov && <span className="chip-role gov">{t('Go Vilnius')}: {t(GOV_LEVEL[me.gov.level] ?? me.gov.level)}</span>}</p>}
    </header>
  );
}

export default function Page() {
  return <><Greeting /><SignedIn what="your dashboard"><Dashboard /></SignedIn></>;
}
