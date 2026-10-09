'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import type { IdeaCard } from '@/lib/ideas';
import { IdeaCardView } from '@/components/idea-card';
import { IdeaRequest } from '@/components/idea-request';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';

type View = IdeaCard & { isAuthor: boolean; myRequest: { id: string; status: string } | null; canRequest: boolean };

function Idea() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi<View>(`/ideas/${id}`);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  return (
    <div className="grid2">
      <IdeaCardView c={data} />
      <div className="panel">{data.isAuthor ? <><p className="small">This is your idea. Others see only the card on the left.</p><Link className="btn" href={`/ideas/${id}/manage`}>Manage idea</Link></>
        : <IdeaRequest ideaId={id} myRequest={data.myRequest} canRequest={data.canRequest} onDone={reload} />}</div>
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Idea Panel" title="Anonymous idea" /><SignedIn what="this idea"><Idea /></SignedIn></>; }
