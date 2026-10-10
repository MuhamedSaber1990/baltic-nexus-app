'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { VISIBILITY, type IdeaCard, type IdeaSection } from '@/lib/ideas';
import { IdeaSectionsEditor } from '@/components/idea-sections';
import { IdeaCardView } from '@/components/idea-card';
import { IdeaForm, type IdeaInput } from '@/components/idea-form';
import { useToast } from '@/components/providers';
import { Empty, Field, Loading, PageHead, SignedIn, Status } from '@/components/ui';

type Manage = IdeaInput & { id: string; status: string; visibility: string; hasUnlistedLink: boolean; pendingRequests: number; preview: IdeaCard; identifyingWarnings: string[];
  document: { filename: string; version: number; uploadedAt: string } | null; invited: { id: string; displayName: string; accountType: string }[]; sections: IdeaSection[] };

function Manage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { data, error, reload } = useApi<Manage>(`/ideas/${id}/manage`);
  const [visibility, setVisibility] = useState<string>();
  const [link, setLink] = useState<string>();
  const [emails, setEmails] = useState('');
  const [editing, setEditing] = useState(false);
  if (error) return <Empty>{error.message}</Empty>;
  if (!data) return <Loading />;
  const vis = visibility ?? data.visibility;
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok); reload(); } catch (e) { toast((e as Error).message, 'error'); } };

  async function publish() {
    try { const r = await api<{ unlistedLink?: string }>(`/ideas/${id}/publish`, { method: 'POST', json: { visibility: vis, confirmed: true } }); if (r.unlistedLink) setLink(r.unlistedLink); toast('Published.'); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  async function upload(file?: File) {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    await run(() => api(`/ideas/${id}/document`, { method: 'POST', body: fd }), 'Document uploaded. People you already share it with see the new version.');
  }

  return (
    <div className="grid2 wide">
      <div className="stack" style={{ minWidth: 0 }}>
        <div className="panel">
          <div className="between"><b>{data.title}</b><Status value={data.status} /></div>
          <p className="small muted">This preview is exactly what Investors and Businesses see.</p>
          <IdeaCardView c={data.preview} />
          {data.identifyingWarnings.map((w) => <p key={w} className="notice warn">{w}</p>)}
        </div>
        <div className="panel">
          {editing ? <IdeaForm editing initial={data} submitLabel="Save changes" onSubmit={async (v) => { await api(`/ideas/${id}`, { method: 'PATCH', json: v }); toast('Saved.'); setEditing(false); reload(); }} />
            : <button className="btn secondary" onClick={() => setEditing(true)}>Edit idea</button>}
        </div>
        <IdeaSectionsEditor ideaId={id} sections={data.sections} onChange={reload} />
      </div>
      <div className="stack" style={{ minWidth: 0 }}>
        <div className="panel stack">
          <p className="sectiontitle" style={{ margin: 0 }}>Who can see it</p>
          {Object.entries(VISIBILITY).map(([k, l]) => <label key={k} className="check"><input type="radio" name="vis" checked={vis === k} onChange={() => setVisibility(k)} /><span>{l}</span></label>)}
          <div className="btnrow">
            <button className="btn" disabled={data.identifyingWarnings.length > 0} onClick={publish}>{data.status === 'ACTIVE' ? 'Update visibility' : 'Publish anonymously'}</button>
            {data.status === 'ACTIVE' && <button className="btn secondary" onClick={() => run(() => api(`/ideas/${id}/pause`, { method: 'POST' }), 'Paused. Waiting requests were closed.')}>Pause</button>}
            <button className="btn danger" onClick={async () => { if (!confirm('Remove this idea? Waiting requests will be closed.')) return; await api(`/ideas/${id}/remove`, { method: 'POST' }); router.push('/ideas/mine'); }}>Remove</button>
          </div>
          {vis === 'UNLISTED' && data.status === 'ACTIVE' && <div className="stack">
            {link ? <p className="notice good small">Share this link: <code style={{ wordBreak: 'break-all' }}>{link}</code><br />It is shown only now.</p>
              : <p className="small muted">{data.hasUnlistedLink ? 'Your link is active. Lost it? Make a new one; the old one stops working.' : ''}</p>}
            <button className="btn small secondary" onClick={async () => setLink((await api<{ unlistedLink: string }>(`/ideas/${id}/unlisted-link`, { method: 'POST' })).unlistedLink)}>New link</button>
          </div>}
        </div>
        {vis === 'PRIVATE' && <div className="panel stack">
          <p className="sectiontitle" style={{ margin: 0 }}>Invited</p>
          {data.invited.map((p) => <div key={p.id} className="between small"><span>{p.displayName} · {p.accountType.toLowerCase()}</span>
            <button className="textbtn" onClick={() => run(() => api(`/ideas/${id}/invites/${p.id}`, { method: 'DELETE' }), 'Invite removed.')}>Remove</button></div>)}
          <Field label="Invite Investors or Businesses by email" hint="One per line or separated by commas. They must have an approved account."><textarea id="invite-emails" className="field" value={emails} onChange={(e) => setEmails(e.target.value)} /></Field>
          <button className="btn small" onClick={async () => {
            try { const r = await api<{ invited: number; notFound: number }>(`/ideas/${id}/invites`, { method: 'POST', json: { emails: emails.split(/[\s,;]+/).filter(Boolean) } });
              toast(`${r.invited} invited${r.notFound ? `, ${r.notFound} without an approved Investor or Business account` : ''}.`); setEmails(''); reload(); } catch (e) { toast((e as Error).message, 'error'); }
          }}>Invite</button>
        </div>}
        <div className="panel stack">
          <p className="sectiontitle" style={{ margin: 0 }}>Document</p>
          <p className="small muted" style={{ margin: 0 }}>{data.document ? `${data.document.filename}, version ${data.document.version}` : 'No document yet.'} Shared only with people you choose, as two-minute download links.</p>
          <input id="idea-doc" type="file" style={{ maxWidth: '100%' }} accept="application/pdf" onChange={(e) => upload(e.target.files?.[0])} />
        </div>
        <div className="panel"><Link href="/ideas/inbox">{data.pendingRequests ? `${data.pendingRequests} contact request${data.pendingRequests > 1 ? 's' : ''} waiting →` : 'Contact requests →'}</Link></div>
      </div>
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Idea Panel" title="Manage idea" /><SignedIn what="this idea"><Manage /></SignedIn></>; }
