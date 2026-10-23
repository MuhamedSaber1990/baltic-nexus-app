'use client';
import Link from 'next/link';
import { DateBox } from './ui';
import { fmtDate, fmtTime, label } from '@/lib/format';
import { useT } from '@/lib/i18n';

export interface EventItem {
  id: string; title: string; summary?: string | null; startsAt: string; endsAt?: string | null; city: string; country: string; venueName?: string | null;
  format: string; priceType: string; language: string; audienceTags: string[]; topicTags: string[]; organizerName?: string | null;
  canonicalUrl?: string | null; sourceCount?: number; saved?: boolean; matched?: string[];
  /** The source gives a date but no time. */
  allDay?: boolean;
}

export function EventCard({ e, onSave }: { e: EventItem; onSave?: (e: EventItem) => void }) {
  const t = useT();
  return (
    <article className="card">
      <DateBox date={e.startsAt} />
      <div>
        <h3><Link href={`/events/${e.id}`}>{e.title}</Link></h3>
        <p className="desc">{[e.organizerName, e.venueName].filter(Boolean).join(' · ')}</p>
        <div className="tags">
          <span className="tag place">{e.city}</span>
          {e.audienceTags.slice(0, 2).map((a) => <span key={a} className="tag">{a}</span>)}
          {e.topicTags.slice(0, 1).map((t) => <span key={t} className="tag">{t}</span>)}
          <span className="tag">{label(e.format)}</span>
          {e.priceType !== 'UNKNOWN' && <span className="tag">{label(e.priceType)}</span>}
          <span className="tag">{e.language.toUpperCase()}</span>
        </div>
        {e.matched?.length ? <p className="small" style={{ color: 'var(--olive)', margin: '8px 0 0' }}>{t('Matches: {list}', { list: e.matched.join(' · ') })}</p> : null}
      </div>
      <div className="cardright">
        {e.sourceCount && e.sourceCount > 1 ? <span className="badge info">{t('Merged · {n} sources', { n: e.sourceCount })}</span> : null}
        <span className="mono">{fmtDate(e.startsAt, { weekday: 'short' }).toUpperCase()} · {e.allDay ? t('All day') : fmtTime(e.startsAt)}</span>
        <div className="row">
          {onSave && <button className="textbtn" onClick={() => onSave(e)}>{e.saved ? `★ ${t('Saved')}` : `☆ ${t('Save')}`}</button>}
          <Link className="textbtn" href={`/events/${e.id}`}>{t('Details')} ↗</Link>
        </div>
      </div>
    </article>
  );
}
