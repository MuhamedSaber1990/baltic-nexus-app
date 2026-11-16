'use client';
import Link from 'next/link';
import { useFormat, useLocale } from '@/lib/i18n';
import { asDate, DETAIL_KEYS, DETAIL_LABEL, KIND_ICON, KIND_LABEL, ORG_KIND_LABEL, TIER_LABEL, VISITOR_LABEL, type VisitorAgenda, type VisitorItem } from '@/lib/visits';

/** One agenda item as the visitor sees it: time, what, where, and who they meet. */
function Item({ item }: { item: VisitorItem }) {
  const { t } = useLocale();
  const f = useFormat();
  const keys = DETAIL_KEYS[item.kind] ?? [];
  const facts = keys.filter((k) => item.details?.[k]).map((k) => `${t(DETAIL_LABEL[k] ?? k)}: ${item.details![k]}`);
  return (
    <div className="slot agenda-item">
      <div className="time">{item.startTime ?? '—'}{item.endTime && <><br />{item.endTime}</>}</div>
      <div>
        <div className="agenda-title"><span aria-hidden="true">{KIND_ICON[item.kind]}</span> {item.title}</div>
        <div className="small muted">{[t(KIND_LABEL[item.kind] ?? item.kind), item.location].filter(Boolean).join(' · ')}</div>
        {facts.length > 0 && <div className="small agenda-facts">{facts.join(' · ')}</div>}
        {item.person && (
          <div className="agenda-link">
            <span className="label">{t('You meet')}</span>
            <b>{item.person.name}</b>{[item.person.role, item.person.organization].filter(Boolean).length > 0 && <> · {[item.person.role, item.person.organization].filter(Boolean).join(', ')}</>}
            {item.person.headline && <div className="small muted">{item.person.headline}</div>}
          </div>
        )}
        {item.org && (
          <div className="agenda-link">
            <span className="label">{t(ORG_KIND_LABEL[item.org.category] ?? 'Organization')}</span>
            <b>{item.org.name}</b> <span className="badge">{t(TIER_LABEL[item.org.trustTier] ?? item.org.trustTier)}</span>
            {(item.org.address || item.org.city) && <div className="small muted">{item.org.address ?? item.org.city}</div>}
            {item.org.website && <div className="small"><a href={item.org.website} target="_blank" rel="noreferrer">{item.org.website.replace(/^https?:\/\//, '')}</a></div>}
          </div>
        )}
        {item.event && (
          <div className="agenda-link">
            <span className="label">{t('Event')}</span>
            <b>{item.event.title}</b>
            <div className="small muted">{f.date(item.event.startsAt)} · {f.time(item.event.startsAt)}{item.event.venue ? ` · ${item.event.venue}` : ''}</div>
          </div>
        )}
        {item.note && <p className="small agenda-note">{item.note}</p>}
      </div>
    </div>
  );
}

/** The visitor's agenda: used on the secret link page and for signed-in delegates. */
export function AgendaView({ agenda, pdfHref, calendarHref, signIn }: { agenda: VisitorAgenda; pdfHref: (lang: string) => string; calendarHref?: string; signIn?: boolean }) {
  const { t, locale } = useLocale();
  const f = useFormat();
  const long = (d: string) => f.date(asDate(d), { weekday: 'long', day: 'numeric', month: 'long' });
  // Calendar apps subscribe to the address, so it has to be absolute; webcal: opens the calendar app of the device.
  const webcal = calendarHref && typeof window !== 'undefined' ? new URL(calendarHref, window.location.origin).toString().replace(/^https?:/, 'webcal:') : null;
  return (
    <div className="agenda-doc">
      <div className="panel agenda-head">
        <div className="between">
          <div>
            <div className="eyebrow">{agenda.host.name} · {agenda.refNo}</div>
            <h1 className="agenda-company">{agenda.company}</h1>
            <p className="sub">{t(VISITOR_LABEL[agenda.visitorType] ?? agenda.visitorType)}</p>
          </div>
          <div className="row noprint">
            <a className="btn" href={pdfHref(locale)}>{t('Download as PDF')}</a>
            <button type="button" className="btn secondary" onClick={() => window.print()}>{t('Print')}</button>
            {signIn && <Link className="btn secondary" href="/login">{t('Sign in')}</Link>}
          </div>
        </div>
        {webcal && (
          <div className="row noprint agenda-calendar">
            <span className="small muted">{t('Add the agenda to your calendar:')}</span>
            <a className="btn small secondary" href={webcal}>{t('Apple or Outlook')}</a>
            <a className="btn small secondary" href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">{t('Google Calendar')}</a>
            <a className="btn small secondary" href={calendarHref}>{t('Download file')}</a>
            <span className="small muted">{t('Later changes of the agenda appear in your calendar by themselves.')}</span>
          </div>
        )}
        <div className="metrics facts agenda-meta">
          <div className="metric"><span>{t('Dates')}</span><strong>{f.date(asDate(agenda.startDate), { day: 'numeric', month: 'short' })} – {f.date(asDate(agenda.endDate), { day: 'numeric', month: 'short', year: 'numeric' })}</strong></div>
          {agenda.location && <div className="metric"><span>{t('Place')}</span><strong>{agenda.location}</strong></div>}
          {agenda.delegates.length > 0 && <div className="metric"><span>{t('Delegation')}</span><strong>{agenda.delegates.map((d) => d.name).join(', ')}</strong></div>}
        </div>
      </div>
      {agenda.days.length === 0 ? <div className="empty">{t('The agenda has no items yet.')}</div> : agenda.days.map((d) => (
        <section key={d.date} className="agenda-day">
          <h2 className="sectiontitle">{long(d.date)}</h2>
          {d.items.map((i) => <Item key={i.id} item={i} />)}
        </section>
      ))}
      {agenda.delegates.length > 0 && (
        <div className="panel">
          <h2 className="sectiontitle">{t('Delegation')}</h2>
          <div className="list">
            {agenda.delegates.map((d, i) => <div key={i} className="listrow"><b>{d.name}</b><span className="small muted">{[d.title, d.organization].filter(Boolean).join(', ')}</span></div>)}
          </div>
        </div>
      )}
      <p className="small muted agenda-foot">{t('Prepared by {host} on Baltic Nexus. Questions about the programme? Reply to the email with this link.', { host: agenda.host.name })}</p>
    </div>
  );
}
