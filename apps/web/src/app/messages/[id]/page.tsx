'use client';
import { useParams } from 'next/navigation';
import { MessagesShell } from '@/components/messages';
import { PageHead, SignedIn } from '@/components/ui';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <><PageHead eyebrow="Network" title="Messages" /><SignedIn what="your messages"><MessagesShell activeId={id} /></SignedIn></>;
}
