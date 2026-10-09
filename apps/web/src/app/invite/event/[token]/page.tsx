'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/components/providers';
import { Empty, ErrorBox, Loading } from '@/components/ui';

interface Info { event: { id: string; title: string; startsAt: string; organizerName: string | null }; email: string; status: string; hasAccount: boolean }

/** Landing page for an emailed invitation. New addresses create their account here; existing ones sign in. */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { data, error } = useApi<Info>(`/invites/event/${token}`);
  const { me, refresh } = useSession();
  const router = useRouter();
  const [err, setErr] = useState<Error>();
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  const eventPath = `/events/${data.event.id}`;
  async function start() {
    try { await api(`/invites/event/${token}/start`, { method: 'POST' }); await refresh(); router.push(`/onboarding?next=${encodeURIComponent(eventPath)}`); }
    catch (e) { setErr(e as Error); }
  }
  return (
    <div className="panel" style={{ maxWidth: 520, margin: '40px auto' }}>
      <div className="eyebrow">Invitation{data.event.organizerName ? ` · ${data.event.organizerName}` : ''}</div>
      <h1 style={{ fontSize: 24, margin: '6px 0' }}>{data.event.title}</h1>
      <p className="sub">{fmtDateTime(data.event.startsAt)} · for {data.email}</p>
      {data.status !== 'PENDING' ? <p className="notice">{data.status === 'EXPIRED' ? 'This invitation has expired. Ask the organizer for a new one.' : 'This invitation was already answered.'} <Link href={eventPath}>Open the event</Link></p>
        : me?.user ? (me.user.email === data.email ? <Link className="btn" href={eventPath}>Open the event and accept</Link>
          : <p className="notice">You are signed in as {me.user.email}, but this invitation is for {data.email}. Sign out and sign in with that address.</p>)
        : data.hasAccount ? <Link className="btn" href={`/login?returnTo=${encodeURIComponent(eventPath)}`}>Sign in as {data.email} to accept</Link>
        : <div className="stack"><p className="small" style={{ margin: 0 }}>Create your free Baltic Nexus account to accept. It takes a minute: your name, interests, goals and a password.</p>
            <button className="btn" onClick={start}>Create my account</button><ErrorBox error={err} /></div>}
    </div>
  );
}
