'use client';
import type { ReactNode } from 'react';
import { useSession } from './providers';
import { Empty, SignedIn } from './ui';

export function AdminOnly({ children }: { children: ReactNode }) {
  const { me } = useSession();
  return <SignedIn what="the admin area">{me?.workspaces?.admin ? children : <Empty>This area is for Baltic Nexus admins.</Empty>}</SignedIn>;
}
