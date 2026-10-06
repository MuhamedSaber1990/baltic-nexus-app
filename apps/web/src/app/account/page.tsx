'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, apiUrl } from '@/lib/api';
import { ErrorBox, Field, PageHead, SignedIn } from '@/components/ui';
import { useSession, useToast } from '@/components/providers';

function Account() {
  const { me, refresh } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [confirmText, setConfirmText] = useState('');
  const [err, setErr] = useState<Error>();
  const u = me!.user!;
  const ws = me!.workspaces!;

  async function remove() {
    setErr(undefined);
    try {
      await api('/me/delete', { method: 'POST', json: { confirm: confirmText } });
      await refresh(); toast('Your account was deleted.'); router.push('/');
    } catch (e) { setErr(e as Error); }
  }

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div className="panel">
        <p className="sectiontitle">Your account</p>
        <div className="list">
          <div className="listrow"><span>Name</span><b>{u.displayName}</b></div>
          <div className="listrow"><span>Email</span><span>{u.email}{u.emailVerified ? '' : ' (not verified)'}</span></div>
          <div className="listrow"><span>Role</span><span>{ws.admin ? 'Admin' : 'Member'}{ws.hosts.length ? ` · coordinator for ${ws.hosts.map((h) => h.name).join(', ')}` : ''}{ws.investorFirm ? ` · ${ws.investorFirm.name}` : ''}</span></div>
          <div className="listrow"><span>Startup profiles</span><span>{ws.startups.length ? ws.startups.map((s) => s.companyName).join(', ') : 'None'}</span></div>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Your name and email come from Google or Microsoft and update when you sign in.</p>
      </div>

      <div className="panel">
        <p className="sectiontitle">Download your data</p>
        <p className="small">A JSON file with everything stored about your account: profile, interests, saved events, submissions, startup profiles, memberships, requests and recent actions.</p>
        <a className="btn secondary" href={apiUrl('/me/export')}>Download my data</a>
      </div>

      <div className="panel">
        <p className="sectiontitle">Delete your account</p>
        <p className="small">Deleting removes your name and email, your sessions, interests and saved events. Records other people rely on, such as introductions you sent or visits you coordinated, stay with an anonymous user. This cannot be undone.</p>
        {ws.startups.length > 0 && <p className="notice warn">You own {ws.startups.length} startup profile{ws.startups.length > 1 ? 's' : ''}. Transfer or remove {ws.startups.length > 1 ? 'them' : 'it'} in <Link href="/deals/startups">My startups</Link> first.</p>}
        <Field label="Type DELETE to confirm"><input className="field" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <div className="btnrow"><button className="btn danger" disabled={confirmText !== 'DELETE'} onClick={remove}>Delete my account</button></div>
      </div>
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Account" title="Your account and data" /><SignedIn what="your account"><Account /></SignedIn></>; }
