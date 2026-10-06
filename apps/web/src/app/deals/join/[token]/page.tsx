'use client';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { PageHead, SignedIn } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';

export default function Join() {
  const { token } = useParams<{ token: string }>();
  const { refresh } = useSession();
  const toast = useToast();
  const router = useRouter();
  async function join() { try { await api(`/firm/join/${token}`, { method: 'POST' }); await refresh(); toast('Welcome to the firm.'); router.push('/deals/firm'); } catch (e) { toast((e as Error).message, 'error'); } }
  return <><PageHead eyebrow="Investor firm" title="Join your firm on Baltic Nexus" /><SignedIn what="this invitation"><div className="panel" style={{ maxWidth: 560 }}><p>You were invited to join an investor firm. Members share the firm’s requests and the details startups share with it.</p><div className="btnrow"><button className="btn" onClick={join}>Accept invitation</button></div></div></SignedIn></>;
}
