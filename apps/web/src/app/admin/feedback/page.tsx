'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { label } from '@/lib/format';
import { useFormat, useT } from '@/lib/i18n';
import { OUTCOMES, type FeedbackItem } from '@/lib/feedback';
import { AdminOnly } from '@/components/admin-only';
import { Empty, Loading, PageHead, Stars } from '@/components/ui';

interface Data {
  answers: (FeedbackItem & { user: { id: string; displayName: string; accountType: string } })[];
  events: { id: string; title: string; startsAt: string; origin: string; requested: number; answered: number; averageRating: number | null; averageUsefulContacts: number | null }[];
}

function Feedback() {
  const [kind, setKind] = useState('');
  const t = useT();
  const f = useFormat();
  const { data } = useApi<Data>(`/admin/feedback${kind ? `?kind=${kind}` : ''}`);
  if (!data) return <Loading />;
  return (
    <div className="stack">
      <div className="panel">
        <p className="sectiontitle">{t('Events (last 6 months)')}</p>
        {data.events.length ? <div className="list">{data.events.map((e) => (
          <div key={e.id} className="listrow"><span><Link href={e.origin === 'NATIVE' ? `/events/${e.id}/manage` : `/events/${e.id}`}>{e.title}</Link> <span className="small muted">· {f.date(e.startsAt)}</span></span>
            <span className="small">{t('{n}/{total} answered', { n: e.answered, total: e.requested })}{e.averageRating != null ? ` · ${f.number(e.averageRating)} ★` : ''}{e.averageUsefulContacts != null ? ` · ${t('{n} contacts', { n: f.number(e.averageUsefulContacts) })}` : ''}</span></div>))}</div>
          : <Empty>{t('No feedback requests yet. They go out an hour after each event ends.')}</Empty>}
      </div>
      <div className="panel">
        <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>{t('Latest answers')}</p>
          <select id="fb-kind" className="field" style={{ maxWidth: 180 }} value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t('Kind')}><option value="">{t('Events and meetings')}</option><option value="EVENT">{t('Events')}</option><option value="MEETING">{t('Meetings')}</option></select></div>
        {data.answers.length ? <div className="list">{data.answers.map((a) => (
          <div key={a.id} className="listrow stackrow">
            <div className="between"><span><Link href={`/people/${a.user.id}`}><b>{a.user.displayName}</b></Link> <span className="small muted">· {t(label(a.user.accountType))} · {a.kind === 'MEETING' && a.subject.title.startsWith('Meeting with ') ? t('Meeting with {name}', { name: a.subject.title.slice('Meeting with '.length) }) : a.subject.title}</span></span><Stars value={a.answer!.rating} /></div>
            <p className="small muted" style={{ margin: '4px 0' }}>{f.date(a.respondedAt!)} · {f.time(a.respondedAt!)}{a.answer!.usefulContacts != null ? ` · ${t('{n} useful contacts', { n: a.answer!.usefulContacts })}` : ''}{a.answer!.outcome ? ` · ${t(OUTCOMES[a.answer!.outcome] ?? a.answer!.outcome)}` : ''}{a.kind === 'EVENT' && !a.answer!.shareWithOrganizer ? ` · ${t('comment private to admins')}` : ''}</p>
            {a.answer!.comment && <p className="small" style={{ margin: 0 }}>“{a.answer!.comment}”</p>}
          </div>))}</div> : <Empty>{t('No answers yet.')}</Empty>}
      </div>
    </div>
  );
}

export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Admin')} title={t('Feedback')} sub={t('Answers from attendees and meeting participants. Organizers only see totals and unsigned comments.')} /><AdminOnly><Feedback /></AdminOnly></>; }
