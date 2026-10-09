'use client';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { IdeaForm } from '@/components/idea-form';
import { useCan, useToast } from '@/components/providers';
import { Empty, PageHead, SignedIn } from '@/components/ui';

function NewIdea() {
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  if (!can('ideas.create')) return <Empty>Posting ideas is part of approved Startup and Entrepreneur accounts.</Empty>;
  return <div className="panel" style={{ maxWidth: 860 }}><IdeaForm submitLabel="Save draft" onSubmit={async (v) => {
    const i = await api<{ id: string }>('/ideas', { method: 'POST', json: v }); toast('Draft saved. Check the preview, then publish.'); router.push(`/ideas/${i.id}/manage`);
  }} /></div>;
}

export default function Page() { return <><PageHead eyebrow="Idea Panel" title="New idea" sub="Saved as a private draft. You choose who can see it when you publish." /><SignedIn what="this form"><NewIdea /></SignedIn></>; }
