'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { EventForm } from '@/components/event-form';
import { useCan, useToast } from '@/components/providers';
import { Empty, PageHead, SignedIn } from '@/components/ui';

function NewEvent() {
  const can = useCan();
  const router = useRouter();
  const toast = useToast();
  if (!can('events.create')) return <Empty>Creating events is part of approved Investor, Business, Startup and Entrepreneur accounts. Organizers of public events can also <Link href="/events/submit">submit an event</Link> for listing.</Empty>;
  const direct = can('events.createDirect');
  return (
    <div className="panel" style={{ maxWidth: 820 }}>
      {!direct && <p className="notice">An admin approves your event before it is listed. You can already share codes and invitations meanwhile.</p>}
      <EventForm submitLabel={direct ? 'Publish event' : 'Send for approval'} onSubmit={async (v) => {
        const e = await api<{ id: string }>('/events/native', { method: 'POST', json: v });
        toast(direct ? 'Published.' : 'Sent for approval.'); router.push(`/events/${e.id}/manage`);
      }} />
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Events" title="Create an event" sub="Free registration with a guest list, waitlist and QR check-in, in Vilnius." /><SignedIn what="this form"><NewEvent /></SignedIn></>; }
