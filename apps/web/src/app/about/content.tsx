'use client';
import Link from 'next/link';
import { site } from '@/lib/site';
import { useT } from '@/lib/i18n';

export function AboutContent() {
  const t = useT();
  const mail = <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>;
  return (
    <article className="prose">
      <div className="eyebrow">{t('About')}</div>
      <h1>{t('About Baltic Nexus')}</h1>
      <p>{t('Baltic Nexus is a pilot built for the Lithuanian startup community. It brings together things that are usually scattered across websites and inboxes: ecosystem events, the people and companies behind them, and anonymous ideas that investors and businesses can ask to hear more about.')}</p>

      <h2>{t('Events')}</h2>
      <p>{t('Events across Lithuania, and online events, are collected from public ecosystem calendars and from organizers who submit them. When the same event appears in several places, we show it once and keep a link to every source. Each listing says where it came from and when it was last checked.')}</p>
      <p>{t('If you run one of these calendars and want your events removed or attributed differently, write to')} {mail}. {t('We act on removal requests immediately.')}</p>

      <h2>{t('Deal flow')}</h2>
      <p>{t('Startups incorporated or headquartered in Estonia, Latvia or Lithuania can list an anonymous profile. Investors request introductions; each startup decides who to accept and what to share. The core service is free, and we never take fees on introductions or investments.')}</p>

      <h2>{t('Who runs it')}</h2>
      <p>{t('Baltic Nexus is run by {controller}.', { controller: t(site.controller) })} {t('Contact:')} {mail}. {t('See the')} <Link href="/privacy">{t('privacy notice')}</Link> {t('and')} <Link href="/terms">{t('terms of use')}</Link>.</p>
    </article>
  );
}
