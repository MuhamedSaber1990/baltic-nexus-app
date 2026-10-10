'use client';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { OrgForm } from '@/components/org-form';
import { useCan, useSession, useToast } from '@/components/providers';
import { Empty, PageHead, SignedIn } from '@/components/ui';

function NewOrg() {
  const t = useT();
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useSession();
  if (!can('pages.create')) return <Empty>{t('Creating organizations is part of approved Investor, Business and Startup accounts. Apply for a role from your account page.')}</Empty>;
  return (
    <div className="panel" style={{ maxWidth: 760 }}>
      <OrgForm askCode submitLabel={t('Create organization')} onSubmit={async ({ companyCode, ...p }) => {
        const org = await api<{ slug: string }>('/organizations', { method: 'POST', json: { ...p, ...(companyCode ? { facts: { companyCode } } : {}) } });
        await refresh(); toast(t('Organization created. You are its admin.')); router.push(`/organizations/${org.slug}`);
      }} />
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Organizations')} title={t('Create an organization')} sub={t('People who work there can then ask to link their profiles; you approve them.')} /><SignedIn what={t('this form')}><NewOrg /></SignedIn></>;
}
