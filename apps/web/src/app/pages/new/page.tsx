'use client';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { PageForm } from '@/components/page-form';
import { useCan, useSession, useToast } from '@/components/providers';
import { Empty, PageHead, SignedIn } from '@/components/ui';

function NewPage() {
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useSession();
  if (!can('pages.create')) return <Empty>Creating pages is part of approved Investor, Business and Startup accounts. Apply for a role from your account page.</Empty>;
  return (
    <div className="panel" style={{ maxWidth: 760 }}>
      <PageForm submitLabel="Create page" onSubmit={async (p) => {
        const page = await api<{ slug: string }>('/pages', { method: 'POST', json: p });
        await refresh(); toast('Page created. You are its admin.'); router.push(`/pages/${page.slug}`);
      }} />
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Network" title="Create a Business Page" sub="People who work there can then ask to link their profiles; you approve them." /><SignedIn what="this form"><NewPage /></SignedIn></>; }
