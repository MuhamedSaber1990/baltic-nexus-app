'use client';
import { useApi } from '@/lib/api';
import type { FeedbackItem } from '@/lib/feedback';
import { FeedbackForm } from '@/components/feedback-form';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';

function List() {
  const { data, reload } = useApi<FeedbackItem[]>('/me/feedback');
  if (!data) return <Loading />;
  if (!data.length) return <Empty>Nothing to rate. After events you attend and meetings you hold, we’ll ask how they went.</Empty>;
  const open = data.filter((f) => !f.respondedAt && !f.expired);
  const rest = data.filter((f) => f.respondedAt || f.expired);
  return (
    <div className="stack">
      {open.map((f) => <div key={f.id} className="panel"><FeedbackForm item={f} path={`/me/feedback/${f.id}`} onDone={reload} /></div>)}
      {rest.length > 0 && <><p className="sectiontitle" style={{ marginBottom: 0 }}>Answered or expired</p>
        {rest.map((f) => <div key={f.id} className="panel"><FeedbackForm item={f} path={`/me/feedback/${f.id}`} onDone={reload} /></div>)}</>}
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Dashboard" title="Feedback" sub="A minute after each event or meeting helps organizers and helps us suggest better matches." /><SignedIn what="your feedback"><List /></SignedIn></>; }
