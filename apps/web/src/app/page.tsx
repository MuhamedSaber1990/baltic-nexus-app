'use client';
import Link from 'next/link';
import { useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { useSession } from '@/components/providers';
import { Icon, type IconName } from '@/components/icon';

interface UpcomingEvent { id: string; title: string; startsAt: string; allDay?: boolean; venueName: string | null; city: string; format: string }
interface Stats { events: number; organizations: number; members: number; ideas: number }

/** The week ahead in Lithuania, straight from the event listings: the hero's proof that the network is alive. */
function ComingUp() {
  const t = useT();
  const f = useFormat();
  const { data } = useApi<UpcomingEvent[]>('/events');
  const events = (data ?? []).slice(0, 5);
  return (
    <aside className="home-agenda" aria-label={t('Coming up in Lithuania')}>
      <div className="home-agenda-head">
        <span className="live-dot" aria-hidden="true" />
        <b>{t('Coming up in Lithuania')}</b>
      </div>
      {!data ? <div className="home-agenda-empty">{t('Loading events…')}</div>
        : events.length === 0 ? <div className="home-agenda-empty">{t('New events are added as organizers publish them.')}</div>
          : <ol className="home-agenda-list">{events.map((e) => (
            <li key={e.id}>
              <Link href={`/events/${e.id}`}>
                <span className="datechip"><b>{f.date(e.startsAt, { day: 'numeric' })}</b><span>{f.month(e.startsAt)}</span></span>
                <span className="home-agenda-body">
                  <span className="home-agenda-title">{e.title}</span>
                  <span className="home-agenda-meta">{f.date(e.startsAt, { weekday: 'long' })}, {e.allDay ? t('All day') : f.time(e.startsAt)} · {e.venueName ?? e.city}{e.format === 'ONLINE' ? ` · ${t('Online')}` : ''}</span>
                </span>
              </Link>
            </li>))}</ol>}
      <Link className="home-agenda-all" href="/events">{t('All events')} <Icon name="arrow" size={15} /></Link>
    </aside>
  );
}

const AUDIENCES: { icon: IconName; title: string; points: string[]; href: string; cta: string }[] = [
  { icon: 'briefcase', title: 'Investors', points: ['See who is raising before you meet them', 'Ask for details on anonymous ideas', 'Search people and verified companies'], href: '/login', cta: 'Join as an investor' },
  { icon: 'bulb', title: 'Startups and entrepreneurs', points: ['Post your idea without revealing who you are', 'Decide, per investor, what to unlock', 'Find the events where your investors go'], href: '/login', cta: 'Join as a startup' },
  { icon: 'building', title: 'Companies', points: ['A company page with a verified trust score', 'Run your own events with registration and check-in', 'Meet startups for pilots and partnerships'], href: '/login', cta: 'Add your company' },
  { icon: 'globe', title: 'Visit teams and partners', points: ['Plan investor visits day by day', 'Coordinate agendas with partner institutions', 'Send the visitor one clear agenda and PDF'], href: '/govilnius', cta: 'Open the visit manager' },
];

const STEPS: { title: string; text: string }[] = [
  { title: 'Sign in with your email', text: 'We send a one-time code; you then choose a password. No social logins, no tracking.' },
  { title: 'Say who you are and what you want', text: 'Pick your role, interests and goals. An admin approves investor, business and startup roles.' },
  { title: 'Go to events and see who is there', text: 'Register in one click, check the guest list and the people we suggest you meet.' },
  { title: 'Connect, chat and meet', text: 'Send a connection request, talk in private messages and book a meeting into both calendars.' },
];

export default function Home() {
  const t = useT();
  const { me } = useSession();
  const { data: stats } = useApi<Stats>('/meta/stats');
  const signedIn = !!me?.user;
  const figures = stats ? [
    { n: stats.events, label: stats.events === 1 ? t('upcoming event') : t('upcoming events') },
    { n: stats.organizations, label: stats.organizations === 1 ? t('organization') : t('organizations') },
    { n: stats.members, label: stats.members === 1 ? t('member') : t('members') },
    { n: stats.ideas, label: t('ideas looking for investors') },
  ].filter((x) => x.n > 0) : [];

  return (
    <div className="home">
      <section className="home-hero">
        <div className="home-hero-copy">
          <h1>{t('Where Lithuanian startups, investors and companies meet')}</h1>
          <p className="home-lead">{t('Find the events worth your time, see who is going, and meet the right people — with verified company profiles and ideas that stay anonymous until their authors say yes.')}</p>
          <div className="home-cta">
            {signedIn ? <Link className="btn big" href="/dashboard">{t('Open your dashboard')}</Link> : <Link className="btn big" href="/login">{t('Join with your email')}</Link>}
            <Link className="btn big secondary" href="/events">{t('Browse events')}</Link>
          </div>
          {!signedIn && <p className="home-note">{t('Free to join. You sign in with a one-time code sent to your email.')}</p>}
          {figures.length > 0 && <dl className="home-figures">{figures.map((x) => <div key={x.label}><dt>{x.label}</dt><dd>{x.n}</dd></div>)}</dl>}
        </div>
        <ComingUp />
      </section>

      <section className="home-section">
        <h2>{t('Built for everyone who makes deals happen in Lithuania')}</h2>
        <div className="home-audiences">{AUDIENCES.map((a) => (
          <div key={a.title} className="home-audience">
            <span className="home-audience-icon"><Icon name={a.icon} size={22} /></span>
            <h3>{t(a.title)}</h3>
            <ul>{a.points.map((p) => <li key={p}>{t(p)}</li>)}</ul>
            <Link href={signedIn && a.href === '/login' ? '/dashboard' : a.href}>{t(a.cta)} <Icon name="arrow" size={14} /></Link>
          </div>))}</div>
      </section>

      <section className="home-section">
        <h2>{t('How it works')}</h2>
        <ol className="home-steps">{STEPS.map((s) => <li key={s.title}><h3>{t(s.title)}</h3><p>{t(s.text)}</p></li>)}</ol>
      </section>

      <section className="home-section home-trust">
        <div>
          <h2>{t('Know who you are dealing with')}</h2>
          <p>{t('Every organization gets a trust score from 0 to 100, built from the Lithuanian company register, public company data and documents it provides. The page shows every point and where it came from.')}</p>
        </div>
        <ul className="home-tiers" aria-label={t('Trust tiers')}>
          <li className="tier-diamond"><b>{t('Diamond')}</b><span>90+</span></li>
          <li className="tier-gold"><b>{t('Gold')}</b><span>70+</span></li>
          <li className="tier-silver"><b>{t('Silver')}</b><span>60+</span></li>
          <li className="tier-bronze"><b>{t('Bronze')}</b><span>40+</span></li>
        </ul>
        <ul className="home-privacy">
          <li><Icon name="shield" size={18} /><span>{t('Ideas show only an anonymous card until the author accepts your request.')}</span></li>
          <li><Icon name="check" size={18} /><span>{t('Investors are verified by hand; startups are verified by their startup hub.')}</span></li>
          <li><Icon name="globe" size={18} /><span>{t('Data is stored in the EU. One sign-in cookie, no advertising or tracking.')} <Link href="/privacy">{t('Privacy notice')}</Link></span></li>
        </ul>
      </section>

      {!signedIn && <section className="home-final">
        <h2>{t('Your next meeting in Lithuania starts here')}</h2>
        <Link className="btn big light" href="/login">{t('Join with your email')}</Link>
      </section>}
    </div>
  );
}
