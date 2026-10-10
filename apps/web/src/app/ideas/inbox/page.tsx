'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { FOLLOW_UP, SECTION_LABELS, SHARE_LABELS, type Disclosure } from '@/lib/ideas';
import { DisclosurePicker, NOTHING } from '@/components/disclosure-picker';
import { useToast } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { useT } from '@/lib/i18n';

interface Req {
  id: string; status: string; note: string | null; withConnection: boolean; sections: string[]; createdAt: string; expiresAt: string; documentShared: boolean; documentRevoked: boolean;
  idea: { id: string; title: string; summary: string; lockedSections: string[]; has: Record<string, boolean> };
  requester: { id: string; displayName: string; accountType: string; profile: { headline: string | null } | null; pageMemberships: { page: { name: string; slug: string } }[] };
  disclosure: (Omit<Disclosure, 'document'>) | null;
}

function Row({ r, reload }: { r: Req; reload: () => void }) {
  const toast = useToast();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<Disclosure>(r.disclosure ? { ...r.disclosure, document: r.documentShared, sections: r.sections } : NOTHING);
  const send = async (path: string, method: string, ok: string) => { try { await api(`/ideas/requests/${r.id}/${path}`, { method, json: d }); toast(ok); setOpen(false); reload(); } catch (e) { toast((e as Error).message, 'error'); } };
  const shared = r.disclosure ? (Object.keys(SHARE_LABELS) as (keyof typeof SHARE_LABELS)[]).filter((k) => k === 'document' ? r.documentShared : r.disclosure![k as keyof typeof r.disclosure]) : [];
  return (
    <div className="listrow stackrow">
      <div className="between"><span><Link href={`/people/${r.requester.id}`}><b>{r.requester.displayName}</b></Link> <span className="small muted">· {r.requester.accountType.toLowerCase()}{r.requester.pageMemberships[0] ? ` at ${r.requester.pageMemberships[0].page.name}` : ''}</span></span><Status value={r.status === 'ACCEPTED' ? 'CONFIRMED' : r.status} text={r.status.toLowerCase().replace(/_/g, ' ')} /></div>
      <p className="small muted" style={{ margin: '4px 0' }}>About <Link href={`/ideas/${r.idea.id}/manage`}>{r.idea.title}</Link> · {fmtDate(r.createdAt)}{r.status === 'PENDING' ? ` · answer by ${fmtDate(r.expiresAt)}` : ''}</p>
      {r.requester.profile?.headline && <p className="small" style={{ margin: '4px 0' }}>{r.requester.profile.headline}</p>}
      {r.note && <p className="small" style={{ margin: '4px 0' }}>“{r.note}”</p>}
      {r.withConnection && r.status === 'PENDING' && <p className="small muted" style={{ margin: '4px 0' }}>{t('Request for details: accepting also connects you, so you can message and meet.')}</p>}
      {r.status === 'ACCEPTED' && !open && r.idea.lockedSections.length > 0 && <p className="small muted" style={{ margin: '4px 0' }}>{t('Unlocked sections: {list}', { list: r.sections.map((k) => t(SECTION_LABELS[k] ?? k)).join(', ') || t('none') })}</p>}
      {r.status === 'ACCEPTED' && !open && <p className="small muted">Sharing: {shared.map((k) => SHARE_LABELS[k].split(' (')[0]).join(', ') || 'nothing'} · follow-up by {FOLLOW_UP[r.disclosure!.preferredFollowUp]?.toLowerCase()}</p>}
      {open && <div className="panel" style={{ margin: '8px 0' }}><DisclosurePicker value={d} onChange={setD} has={r.idea.has} documentRevoked={r.documentRevoked && !r.documentShared} lockedSections={r.idea.lockedSections} /></div>}
      <div className="btnrow">
        {r.status === 'PENDING' && (open ? <><button className="btn small" onClick={() => send('accept', 'POST', t('Accepted. They now see only what you chose.'))}>{t('Accept and share')}</button><button className="btn small secondary" onClick={() => setOpen(false)}>{t('Cancel')}</button></>
          : <><button className="btn small" onClick={() => setOpen(true)}>{t('Accept…')}</button><button className="btn small secondary" onClick={async () => { await api(`/ideas/requests/${r.id}/decline`, { method: 'POST' }); toast(t('Declined. You stay anonymous.')); reload(); }}>{t('Decline')}</button></>)}
        {r.status === 'ACCEPTED' && (open ? <><button className="btn small" onClick={() => send('disclosure', 'PATCH', t('Updated.'))}>{t('Save sharing')}</button><button className="btn small secondary" onClick={() => setOpen(false)}>{t('Cancel')}</button></>
          : <button className="btn small secondary" onClick={() => setOpen(true)}>{t('Change what they see')}</button>)}
      </div>
    </div>
  );
}

function Inbox() {
  const { data, reload } = useApi<Req[]>('/ideas/inbox');
  if (!data) return <Loading />;
  return data.length ? <div className="panel list">{data.map((r) => <Row key={r.id} r={r} reload={reload} />)}</div> : <Empty>No contact requests yet. They appear here when Investors or Businesses ask about your ideas.</Empty>;
}

export default function Page() { return <><PageHead eyebrow="Idea Panel" title="Contact requests" sub="You stay anonymous until you accept. You choose, per person, what they see, and can change it later." /><SignedIn what="your requests"><Inbox /></SignedIn></>; }
