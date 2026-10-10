'use client';
import Link from 'next/link';
import { useT } from '@/lib/i18n';

export default function Home() {
  const t = useT();
  return (
    <>
      <section className="hero">
        <div className="eyebrow">Vilnius</div>
        <h1>{t('The Vilnius startup ecosystem, in one place')}</h1>
        <p>{t('Find the startup, tech and investor events worth your time and meet Baltic startups on their terms.')}</p>
        <div className="btnrow"><Link className="btn" href="/events">{t('Browse events')}</Link><Link className="btn secondary" href="/login">{t('Join the network')}</Link></div>
      </section>

      <section className="cols2" style={{ marginTop: 36 }}>
        <div className="panel pillar" style={{ margin: 0 }}>
          <div className="eyebrow">{t('Events Hub')}</div>
          <h3>{t('Every relevant event, listed once')}</h3>
          <p>{t('Events from ecosystem calendars and organizers, merged when the same event appears in several places, with a link back to every source. Save your interests to get a weekly digest.')}</p>
          <Link className="textbtn" href="/events/submit">{t('Organizing an event? Submit it →')}</Link>
        </div>
        <div className="panel pillar" style={{ margin: 0 }}>
          <div className="eyebrow">{t('Idea Panel')}</div>
          <h3>{t('Ideas stay anonymous until their authors say yes')}</h3>
          <p>{t('Startups and entrepreneurs post pitches, patents and concepts. Investors and businesses see an anonymous card and request contact; each author decides who to talk to and exactly what to share. No fees.')}</p>
          <Link className="textbtn" href="/ideas/mine">{t('Post an idea →')}</Link>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 24 }}>
        <p className="sectiontitle">{t('How your information is handled')}</p>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          <li>{t('Sign in with Google or Microsoft. We never see your password.')}</li>
          <li>{t('Startup names, contacts and decks are shared only with the investors a startup accepts.')}</li>
          <li>{t('One essential sign-in cookie, no advertising or tracking cookies.')}</li>
        </ul>
        <p className="small muted" style={{ marginBottom: 0 }}>{t('Details are in the')} <Link href="/privacy">{t('privacy notice')}</Link>.</p>
      </section>
    </>
  );
}
