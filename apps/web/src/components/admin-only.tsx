'use client';
import type { ReactNode } from 'react';
import { useSession } from './providers';
import { Empty, SignedIn } from './ui';
import { useT } from '@/lib/i18n';

export function AdminOnly({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const t = useT();
  return <SignedIn what="the admin area">{me?.workspaces?.admin ? children : <Empty>{t('This area is for Baltic Nexus admins.')}</Empty>}</SignedIn>;
}
