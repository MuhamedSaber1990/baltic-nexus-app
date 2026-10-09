'use client';
import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import { MessagesShell, type ConversationRow } from '@/components/messages';
import { PageHead, SignedIn } from '@/components/ui';

function Inbox() {
  const params = useSearchParams();
  const router = useRouter();
  const withId = params.get('with');
  const { data } = useApi<ConversationRow[]>(withId ? '/conversations' : null);
  const target = data?.find((c) => c.person?.id === withId)?.id;
  useEffect(() => { if (target) router.replace(`/messages/${target}`); }, [target, router]);
  return <MessagesShell />;
}

export default function Page() { return <><PageHead eyebrow="Network" title="Messages" /><SignedIn what="your messages"><Suspense><Inbox /></Suspense></SignedIn></>; }
