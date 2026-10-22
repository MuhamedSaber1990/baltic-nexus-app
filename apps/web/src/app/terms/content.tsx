'use client';
import Link from 'next/link';
import { site } from '@/lib/site';
import { useLocale } from '@/lib/i18n';
import { updatedOn } from '../privacy/updated';

export function TermsContent() {
  const { t, locale } = useLocale();
  const law = site.country === 'Lithuania' ? t('the laws of the Republic of Lithuania') : t('the laws of {country}', { country: site.country });
  return (
    <article className="prose">
      <div className="eyebrow">{t('Last updated {date}', { date: updatedOn(locale) })}</div>
      <h1>{t('Terms of use')}</h1>
      <p>{t('These terms apply when you use Baltic Nexus, a pilot service run by {controller} (“we”). By using the service you accept them.', { controller: t(site.controller) })} {t('Contact:')} <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>.</p>

      <h2>{t('The service')}</h2>
      <p>{t('Baltic Nexus lists Lithuanian ecosystem events and helps people meet: event registration, connections, messages, meetings and an anonymous Idea Panel. It is a pilot: features may change, and we may pause or end the service. The core service is free.')}</p>

      <h2>{t('Your account')}</h2>
      <ul>
        <li>{t('Use your own email address, keep your password and sign-in codes to yourself, and tell us if you think someone else used your account.')}</li>
        <li>{t('Apply only for a role that is true for you. Admins may ask for evidence, reject an application, or change a role later.')}</li>
        <li>{t('Give accurate information. Startup traction and fundraising figures are reported by the startup and are not checked by us unless marked so.')}</li>
      </ul>

      <h2>{t('What you must not do')}</h2>
      <ul>
        <li>{t('Post false, misleading, unlawful or infringing content, including events you have no right to submit.')}</li>
        <li>{t('Use contact details or materials a startup shares with you for anything other than discussing that opportunity.')}</li>
        <li>{t('Scrape, overload or try to break into the service, or get around its limits and access rules.')}</li>
        <li>{t('Send spam or unsolicited marketing through the service.')}</li>
      </ul>
      <p>{t('We may remove content or suspend accounts that break these rules.')}</p>

      <h2>{t('Events from other sources')}</h2>
      <p>{t('Event listings come from public calendars and organizers. Details can change or be wrong; always check the organizer’s page linked from each listing. Organizers who want a listing corrected or removed can use “Report a problem” or write to us, and we act promptly.')}</p>

      <h2>{t('Introductions and investments')}</h2>
      <p>{t('We only help people meet. We do not give investment advice, take part in negotiations, or check the parties. Any agreement is between them. We take no fees on introductions or investments.')}</p>

      <h2>{t('Your content')}</h2>
      <p>{t('You keep the rights to what you upload. You allow us to store it and show it to the people you choose to share it with, as needed to run the service.')}</p>

      <h2>{t('Liability')}</h2>
      <p>{t('The service is provided as it is, without guarantees of availability or accuracy. To the extent the law allows, we are not liable for indirect losses or for decisions you make based on information in the service. Nothing in these terms limits liability that cannot be limited by law.')}</p>

      <h2>{t('Ending use')}</h2>
      <p>{t('You can stop using the service and delete your account at any time from')} <Link href="/account">{t('your account page')}</Link>.</p>

      <h2>{t('Law')}</h2>
      <p>{t('These terms are governed by {law}. Mandatory consumer protections of your own country still apply.', { law })}</p>
      <p>{t('See also the')} <Link href="/privacy">{t('privacy notice')}</Link>.</p>
    </article>
  );
}
