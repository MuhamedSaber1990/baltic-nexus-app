'use client';
import { useParams } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { ErrorBox, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { AnonCard } from '@/components/anon-card';
import { useToast } from '@/components/providers';
import { FOLLOW_UP, type Card } from '@/lib/deals';

interface View { id: string; status: string; note: string | null; requestedBy: string; card: Card;
  disclosed: { companyName?: string; website?: string; contactEmail?: string; contactPhone?: string; linkedinCompanyUrl?: string; preferredFollowUp: string; deck: { filename: string; version: number } | null } | null }

function Intro() {
  const { id } = useParams<{ id: string }>();
  const { data: v, error } = useApi<View>(`/firm/requests/${id}`);
  const toast = useToast();
  if (error) return <ErrorBox error={error} />;
  if (!v) return <Loading />;
  async function deck() { try { const r = await api<{ url: string }>(`/firm/requests/${id}/deck`); window.location.assign(r.url); } catch (e) { toast((e as Error).message, 'error'); } }
  const d = v.disclosed;
  return (
    <>
      <PageHead eyebrow="Introduction" title={d?.companyName ?? 'Anonymous startup'} sub={`Requested by ${v.requestedBy}`} actions={<Status value={v.status} />} />
      <div className="grid2">
        <div className="panel">
          {d ? <>
            <p className="sectiontitle">Shared with your firm</p>
            <div className="list">
              {d.companyName && <div className="listrow"><span>Company</span><b>{d.companyName}</b></div>}
              {d.website && <div className="listrow"><span>Website</span><a href={d.website} target="_blank" rel="noopener noreferrer">{d.website}</a></div>}
              {d.contactEmail && <div className="listrow"><span>Email</span><a href={`mailto:${d.contactEmail}`}>{d.contactEmail}</a></div>}
              {d.contactPhone && <div className="listrow"><span>Phone</span><span>{d.contactPhone}</span></div>}
              {d.linkedinCompanyUrl && <div className="listrow"><span>LinkedIn</span><a href={d.linkedinCompanyUrl} target="_blank" rel="noopener noreferrer">Company page</a></div>}
              {d.deck && <div className="listrow"><span>Pitch deck</span><button className="btn small" onClick={deck}>Download {d.deck.filename} (v{d.deck.version})</button></div>}
              <div className="listrow"><span>Preferred next step</span><b>{FOLLOW_UP[d.preferredFollowUp]}</b></div>
            </div>
            <p className="notice" style={{ marginTop: 14 }}>Continue the conversation outside Baltic Nexus. You always see the latest values of the details the startup shares.</p>
          </> : <p className="muted">{v.status === 'PENDING' ? 'Waiting for the startup to decide. Its identity stays hidden until it accepts.' : 'The startup’s identity stays private.'}</p>}
          {v.note && <p className="small muted" style={{ marginTop: 14 }}>Your note: “{v.note}”</p>}
        </div>
        <div><AnonCard c={v.card} /></div>
      </div>
    </>
  );
}
export default function Page() { return <SignedIn what="this introduction"><Intro /></SignedIn>; }
