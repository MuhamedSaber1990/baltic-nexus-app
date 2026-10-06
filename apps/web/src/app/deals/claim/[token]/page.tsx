'use client';
import { useParams, useRouter } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { Empty, Loading, Status } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';
import { COUNTRIES } from '@/lib/deals';
import { fmtDate } from '@/lib/format';

interface Claim { status: string; expiresAt: string; company: { name: string; country: string; website: string | null; description: string | null; source: string } }

export default function ClaimPage() {
  const { token } = useParams<{ token: string }>();
  const { data, error, reload } = useApi<Claim>(`/claim/${token}`);
  const { me, refresh } = useSession();
  const toast = useToast();
  const router = useRouter();
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  async function claim() {
    if (!me?.user) return router.push(`/login?returnTo=/deals/claim/${token}`);
    try { const r = await api<{ startupId: string; needsReview: boolean }>(`/claim/${token}/claim`, { method: 'POST' }); await refresh();
      toast(r.needsReview ? 'Claimed. An admin will confirm your claim; meanwhile you can edit the draft.' : 'Claimed and verified by your company email.'); router.push(`/deals/startups/${r.startupId}`); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function decline() { await api(`/claim/${token}/decline`, { method: 'POST' }); toast('Understood. We will not contact you again.'); reload(); }
  async function renew() { try { await api(`/claim/${token}/renew`, { method: 'POST' }); toast('A new link was sent to the same email address.'); } catch (e) { toast((e as Error).message, 'error'); } }
  return (
    <div className="panel" style={{ maxWidth: 640, margin: '20px auto' }}>
      <div className="eyebrow">Private draft profile · not visible to investors</div>
      <h1 style={{ fontSize: 22, margin: '6px 0' }}>{data.company.name}</h1>
      <p className="sub">{COUNTRIES[data.company.country]}{data.company.website ? ` · ${data.company.website}` : ''}</p>
      {data.company.description && <p>{data.company.description}</p>}
      <p className="small muted">We found your company in a public source: <a href={data.company.source} target="_blank" rel="noopener noreferrer">{data.company.source}</a>. We hold only this basic business information.</p>
      <p><Status value={data.status} /> {data.status === 'PENDING' && <span className="small muted">Link valid until {fmtDate(data.expiresAt)}.</span>}</p>
      {data.status === 'PENDING' && <div className="btnrow"><button className="btn" onClick={claim}>Claim and review this profile</button><button className="btn danger" onClick={decline}>Do not contact us again</button></div>}
      {data.status === 'EXPIRED' && <div className="btnrow"><button className="btn" onClick={renew}>Send me a new link</button><button className="btn danger" onClick={decline}>Do not contact us again</button></div>}
      <p className="small muted" style={{ marginTop: 14 }}>Claiming creates a draft you control. Nothing is shown to investors until you confirm the details and opt in. Use an email at your company’s domain for instant verification; otherwise an admin checks your claim.</p>
    </div>
  );
}
