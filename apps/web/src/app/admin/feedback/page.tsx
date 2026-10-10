'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { fmtDate, fmtDateTime, label } from '@/lib/format';
import { OUTCOMES, type FeedbackItem } from '@/lib/feedback';
import { AdminOnly } from '@/components/admin-only';
import { Empty, Loading, PageHead, Stars } from '@/components/ui';

interface Data {
  answers: (FeedbackItem & { user: { id: string; displayName: string; accountType: string } })[];
  events: { id: string; title: string; startsAt: string; origin: string; requested: number; answered: number; averageRating: number | null; averageUsefulContacts: number | null }[];
}

function Feedback() {
  const [kind, setKind] = useState('');
  const { data } = useApi<Data>(`/admin/feedback${kind ? `?kind=${kind}` : ''}`);
  if (!data) return <Loading />;
  return (
    <div className="stack">
      <div className="panel">
        <p className="sectiontitle">Events (last 6 months)</p>
        {data.events.length ? <div className="list">{data.events.map((e) => (
          <div key={e.id} className="listrow"><span><Link href={e.origin === 'NATIVE' ? `/events/${e.id}/manage` : `/events/${e.id}`}>{e.title}</Link> <span className="small muted">· {fmtDate(e.startsAt)}</span></span>
            <span className="small">{e.answered}/{e.requested} answered{e.averageRating != null ? ` · ${e.averageRating} ★` : ''}{e.averageUsefulContacts != null ? ` · ${e.averageUsefulContacts} contacts` : ''}</span></div>))}</div>
          : <Empty>No feedback requests yet. They go out an hour after each event ends.</Empty>}
      </div>
      <div className="panel">
        <div className="between"><p className="sectiontitle" style={{ margin: 0 }}>Latest answers</p>
          <select id="fb-kind" className="field" style={{ maxWidth: 180 }} value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="">Events and meetings</option><option value="EVENT">Events</option><option value="MEETING">Meetings</option></select></div>
        {data.answers.length ? <div className="list">{data.answers.map((a) => (
          <div key={a.id} className="listrow stackrow">
            <div className="between"><span><Link href={`/people/${a.user.id}`}><b>{a.user.displayName}</b></Link> <span className="small muted">· {label(a.user.accountType)} · {a.subject.title}</span></span><Stars value={a.answer!.rating} /></div>
            <p className="small muted" style={{ margin: '4px 0' }}>{fmtDateTime(a.respondedAt!)}{a.answer!.usefulContacts != null ? ` · ${a.answer!.usefulContacts} useful contacts` : ''}{a.answer!.outcome ? ` · ${OUTCOMES[a.answer!.outcome]}` : ''}{a.kind === 'EVENT' && !a.answer!.shareWithOrganizer ? ' · comment private to admins' : ''}</p>
            {a.answer!.comment && <p className="small" style={{ margin: 0 }}>“{a.answer!.comment}”</p>}
          </div>))}</div> : <Empty>No answers yet.</Empty>}
      </div>
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Admin" title="Feedback" sub="Answers from attendees and meeting participants. Organizers only see totals and unsigned comments." /><AdminOnly><Feedback /></AdminOnly></>; }
