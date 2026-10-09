import Link from 'next/link';

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="eyebrow">Vilnius</div>
        <h1>The Vilnius startup ecosystem, in one place</h1>
        <p>Find the startup, tech and investor events worth your time and meet Baltic startups on their terms.</p>
        <div className="btnrow"><Link className="btn" href="/events">Browse events</Link><Link className="btn secondary" href="/deals">Discover startups</Link></div>
      </section>

      <section className="cols2" style={{ marginTop: 36 }}>
        <div className="panel pillar" style={{ margin: 0 }}>
          <div className="eyebrow">Events Hub</div>
          <h3>Every relevant event, listed once</h3>
          <p>Events from ecosystem calendars and organizers, merged when the same event appears in several places, with a link back to every source. Save your interests to get a weekly digest.</p>
          <Link className="textbtn" href="/events/submit">Organizing an event? Submit it →</Link>
        </div>
        <div className="panel pillar" style={{ margin: 0 }}>
          <div className="eyebrow">Deal flow</div>
          <h3>Startups stay anonymous until they say yes</h3>
          <p>Investors browse anonymous profiles and request introductions. Each startup decides who to meet and exactly what to share. No fees on introductions or investments.</p>
          <Link className="textbtn" href="/deals/startups">List your startup →</Link>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 24 }}>
        <p className="sectiontitle">How your information is handled</p>
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          <li>Sign in with Google or Microsoft. We never see your password.</li>
          <li>Startup names, contacts and decks are shared only with the investors a startup accepts.</li>
          <li>One essential sign-in cookie, no advertising or tracking cookies.</li>
        </ul>
        <p className="small muted" style={{ marginBottom: 0 }}>Details are in the <Link href="/privacy">privacy notice</Link>.</p>
      </section>
    </>
  );
}
