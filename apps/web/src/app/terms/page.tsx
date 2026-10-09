import Link from 'next/link';
import { site } from '@/lib/site';

export const metadata = { title: 'Terms of use · Baltic Nexus' };

export default function Terms() {
  return (
    <article className="prose">
      <div className="eyebrow">Last updated {site.updated}</div>
      <h1>Terms of use</h1>
      <p>These terms apply when you use Baltic Nexus, a pilot service run by {site.controller} (“we”). By using the service you accept them. Contact: <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>.</p>

      <h2>The service</h2>
      <p>Baltic Nexus lists Vilnius ecosystem events and helps people meet: event registration, connections, messages, meetings and an anonymous Idea Panel. It is a pilot: features may change, and we may pause or end the service. The core service is free.</p>

      <h2>Your account</h2>
      <ul>
        <li>Use your own email address, keep your password and sign-in codes to yourself, and tell us if you think someone else used your account.</li>
        <li>Apply only for a role that is true for you. Admins may ask for evidence, reject an application, or change a role later.</li>
        <li>Give accurate information. Startup traction and fundraising figures are reported by the startup and are not checked by us unless marked so.</li>
      </ul>

      <h2>What you must not do</h2>
      <ul>
        <li>Post false, misleading, unlawful or infringing content, including events you have no right to submit.</li>
        <li>Use contact details or materials a startup shares with you for anything other than discussing that opportunity.</li>
        <li>Scrape, overload or try to break into the service, or get around its limits and access rules.</li>
        <li>Send spam or unsolicited marketing through the service.</li>
      </ul>
      <p>We may remove content or suspend accounts that break these rules.</p>

      <h2>Events from other sources</h2>
      <p>Event listings come from public calendars and organizers. Details can change or be wrong; always check the organizer’s page linked from each listing. Organizers who want a listing corrected or removed can use “Report a problem” or write to us, and we act promptly.</p>

      <h2>Introductions and investments</h2>
      <p>We only help people meet. We do not give investment advice, take part in negotiations, or check the parties. Any agreement is between them. We take no fees on introductions or investments.</p>

      <h2>Your content</h2>
      <p>You keep the rights to what you upload. You allow us to store it and show it to the people you choose to share it with, as needed to run the service.</p>

      <h2>Liability</h2>
      <p>The service is provided as it is, without guarantees of availability or accuracy. To the extent the law allows, we are not liable for indirect losses or for decisions you make based on information in the service. Nothing in these terms limits liability that cannot be limited by law.</p>

      <h2>Ending use</h2>
      <p>You can stop using the service and delete your account at any time from <Link href="/account">your account page</Link>.</p>

      <h2>Law</h2>
      <p>These terms are governed by the laws of {site.country}. Mandatory consumer protections of your own country still apply.</p>
      <p>See also the <Link href="/privacy">privacy notice</Link>.</p>
    </article>
  );
}
