'use client';
import { useParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import type { IdeaCard } from '@/lib/ideas';
import { IdeaCardView } from '@/components/idea-card';
import { IdeaRequest } from '@/components/idea-request';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';

type View = IdeaCard & { myRequest: { id: string; status: string } | null; canRequest: boolean };

function Unlisted() {
  const { token } = useParams<{ token: string }>();
  const { data, error, reload } = useApi<View>(`/ideas/u/${token}`);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  return <div className="grid2"><IdeaCardView c={data} /><div className="panel"><IdeaRequest ideaId={data.id} myRequest={data.myRequest} canRequest={data.canRequest} token={token} onDone={reload} /></div></div>;
}

export default function Page() { return <><PageHead eyebrow="Idea Panel" title="Shared idea" sub="Someone shared this anonymous idea with you by link." /><SignedIn what="this idea"><Unlisted /></SignedIn></>; }
