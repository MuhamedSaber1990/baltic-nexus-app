'use client';
import { useParams } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { Empty, Loading, Status } from '@/components/ui';
import { useToast } from '@/components/providers';
import { fmtDate, fmtTime } from '@/lib/format';

interface Inv { id: string; status: string; expiresAt: string; note: string | null; company: string | null; startsAt: string; endsAt: string; location: string | null; visit: { title: string; guests: { name: string; organization: string; role: string | null }[] } }

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { data, error, setData } = useApi<Inv>(`/invite/${token}`);
  const toast = useToast();
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  async function answer(d: 'accept' | 'decline') {
    try { setData(await api(`/invite/${token}/${d}`, { method: 'POST' })); toast(d === 'accept' ? 'Accepted. The coordinator will be in touch.' : 'Declined. Thank you for letting us know.'); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  const g = data.visit.guests[0];
  return (
    <div className="panel" style={{ maxWidth: 640, margin: '20px auto' }}>
      <div className="eyebrow">Meeting request · Go Vilnius</div>
      <h1 style={{ fontSize: 22, margin: '6px 0' }}>{g ? `${g.name} would like to meet ${data.company ?? 'your company'}` : 'Meeting request'}</h1>
      <p className="sub">{g ? `${g.role ? g.role + ', ' : ''}${g.organization}` : ''}</p>
      <div className="metrics" style={{ margin: '16px 0' }}>
        <div className="metric"><span>When</span><strong>{fmtDate(data.startsAt)} · {fmtTime(data.startsAt)}–{fmtTime(data.endsAt)}</strong></div>
        <div className="metric"><span>Where</span><strong>{data.location ?? 'To be agreed'}</strong></div>
        <div className="metric"><span>Status</span><strong><Status value={data.status} /></strong></div>
      </div>
      {data.note && <p className="notice">{data.note}</p>}
      {data.status === 'PENDING' ? (
        <>
          <p className="small muted">Your company name is shared with the visitor and partners only if you accept. Accepting does not create a profile or list your company anywhere. Please answer by {fmtDate(data.expiresAt)}.</p>
          <div className="btnrow"><button className="btn" onClick={() => answer('accept')}>Accept meeting</button><button className="btn danger" onClick={() => answer('decline')}>Decline</button></div>
        </>
      ) : data.status === 'ACCEPTED' ? <p className="small">Thank you. We have also emailed you an optional, free Baltic Nexus profile offer.</p> : null}
    </div>
  );
}
