'use client';
import { useParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import type { IdeaCard, IdeaSection } from '@/lib/ideas';
import { useT } from '@/lib/i18n';
import { IdeaSectionsView } from '@/components/idea-sections';
import { IdeaCardView } from '@/components/idea-card';
import { IdeaRequest } from '@/components/idea-request';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';

type View = IdeaCard & { myRequest: { id: string; status: string } | null; canRequest: boolean; sections: IdeaSection[] };

function Unlisted() {
  const { token } = useParams<{ token: string }>();
  const { data, error, reload } = useApi<View>(`/ideas/u/${token}`);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  return <div className="grid2"><div className="stack" style={{ minWidth: 0 }}><IdeaCardView c={data} /><IdeaSectionsView ideaId={data.id} sections={data.sections} token={token} /></div><div className="panel"><IdeaRequest ideaId={data.id} myRequest={data.myRequest} canRequest={data.canRequest} token={token} onDone={reload} /></div></div>;
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Idea Panel')} title={t('Shared idea')} sub={t('Someone shared this anonymous idea with you by link.')} /><SignedIn what="this idea"><Unlisted /></SignedIn></>;
}
