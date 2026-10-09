import Link from 'next/link';
import { site } from '@/lib/site';

export const metadata = { title: 'About · Baltic Nexus' };

export default function About() {
  return (
    <article className="prose">
      <div className="eyebrow">About</div>
      <h1>About Baltic Nexus</h1>
      <p>Baltic Nexus is a pilot built for the Vilnius startup community. It brings together things that are usually scattered across websites and inboxes: ecosystem events, the people and companies behind them, and anonymous ideas that investors and businesses can ask to hear more about.</p>

      <h2>Events</h2>
      <p>Events in Vilnius are collected from ecosystem calendars and from organizers who submit them. When the same event appears in several places, we show it once and keep a link to every source. Each listing says where it came from and when it was last checked.</p>
      <p>If you run one of these calendars and want your events removed or attributed differently, write to <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>. We act on removal requests immediately.</p>

      <h2>Deal flow</h2>
      <p>Startups incorporated or headquartered in Estonia, Latvia or Lithuania can list an anonymous profile. Investors request introductions; each startup decides who to accept and what to share. The core service is free, and we never take fees on introductions or investments.</p>

      <h2>Who runs it</h2>
      <p>Baltic Nexus is run by {site.controller}. Contact: <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>. See the <Link href="/privacy">privacy notice</Link> and <Link href="/terms">terms of use</Link>.</p>
    </article>
  );
}
