'use client';
import { useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { Stars } from './ui';

interface Summary { feedbackRequestedAt: string | null; requested: number; answered: number; enough: boolean; minAnswers: number; averageRating: number | null; ratings: number[] | null; averageUsefulContacts: number | null; comments: string[] }

/** What attendees said, for the organizers: totals and unsigned comments once enough people answered. */
export function EventFeedback({ id }: { id: string }) {
  const { data } = useApi<Summary>(`/events/${id}/feedback`);
  const t = useT();
  const f = useFormat();
  if (!data) return null;
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Attendee feedback')}</p>
      {!data.feedbackRequestedAt ? <p className="small muted">{t('We email attendees a short feedback request one hour after the event ends.')}</p> : <>
        <p className="small muted">{t('Asked {date}', { date: `${f.date(data.feedbackRequestedAt)} · ${f.time(data.feedbackRequestedAt)}` })} · {t('{n} of {total} answered', { n: data.answered, total: data.requested })}</p>
        {!data.enough ? <p className="small muted">{t('Totals appear once {n} people have answered, so no single answer can be traced.', { n: data.minAnswers })}</p> : <div className="stack">
          <div className="row"><Stars value={Math.round(data.averageRating ?? 0)} /><b>{data.averageRating != null ? f.number(data.averageRating) : ''} / 5</b></div>
          {data.averageUsefulContacts != null && <p className="small muted" style={{ margin: 0 }}>{t('{n} useful contacts per person on average', { n: f.number(data.averageUsefulContacts) })}</p>}
          <div className="small">{data.ratings!.map((c, i) => <div key={i} className="between" style={{ maxWidth: 260 }}><span>{i + 1} ★</span><span>{c}</span></div>).reverse()}</div>
          {data.comments.length > 0 && <div className="stack" style={{ gap: 6 }}>{data.comments.map((c, i) => <p key={i} className="small" style={{ margin: 0, borderLeft: '2px solid var(--line)', paddingLeft: 10 }}>“{c}”</p>)}</div>}
        </div>}
      </>}
    </div>
  );
}
