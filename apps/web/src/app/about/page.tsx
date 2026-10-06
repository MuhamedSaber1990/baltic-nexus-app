import Link from 'next/link';
import { site } from '@/lib/site';

export const metadata = { title: 'About · Baltic Nexus' };

export default function About() {
  return (
    <article className="prose">
      <div className="eyebrow">About</div>
      <h1>About Baltic Nexus</h1>
      <p>Baltic Nexus is a pilot built for the Vilnius startup community. It brings together three things that are usually scattered across websites, spreadsheets and inboxes: ecosystem events, investor and consultant visits, and introductions between investors and startups.</p>

      <h2>Events</h2>
      <p>Events are collected from ecosystem calendars and from organizers who submit them. When the same event appears in several places, we show it once and keep a link to every source. Each listing says where it came from and when it was last checked.</p>
      <p>If you run one of these calendars and want your events removed or attributed differently, write to <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>. We act on removal requests immediately.</p>

      <h2 id="visits">Visits</h2>
      <p>Host organizations such as Go Vilnius plan visits by foreign investors and business consultants. Partners confirm their meetings through personal links without creating an account, and guests receive a read-only programme. To get access as a coordinator, ask your organization’s host admin or write to us.</p>

      <h2>Deal flow</h2>
      <p>Startups incorporated or headquartered in Estonia, Latvia or Lithuania can list an anonymous profile. Investors request introductions; each startup decides who to accept and what to share. The core service is free, and we never take fees on introductions or investments.</p>

      <h2>Who runs it</h2>
      <p>Baltic Nexus is run by {site.controller}. Contact: <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>. See the <Link href="/privacy">privacy notice</Link> and <Link href="/terms">terms of use</Link>.</p>
    </article>
  );
}
