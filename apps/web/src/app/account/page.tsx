'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, apiUrl } from '@/lib/api';
import { ErrorBox, Field, PageHead, SignedIn, Status } from '@/components/ui';
import { PasswordForm } from '@/components/password-form';
import { label } from '@/lib/format';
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
          <div className="listrow"><span>Role</span><span>{label(u.accountType)}{ws.admin ? ' · Admin' : ''}{ws.investorFirm ? ` · ${ws.investorFirm.name}` : ''}</span></div>
          {me!.application && <div className="listrow"><span>Role application</span><span>{label(me!.application.requestedType)} <Status value={me!.application.status} />{me!.application.decisionNote ? <span className="small muted"> · {me!.application.decisionNote}</span> : null}</span></div>}
          <div className="listrow"><span>Startup profiles</span><span>{ws.startups.length ? ws.startups.map((s) => s.companyName).join(', ') : 'None'}</span></div>
        </div>
        <div className="btnrow" style={{ marginTop: 12 }}><Link className="btn secondary small" href="/onboarding?next=/account">Edit profile, interests and role</Link></div>
      </div>

      <div className="panel">
        <p className="sectiontitle">{u.hasPassword ? 'Change password' : 'Set a password'}</p>
        <p className="small">{u.hasPassword ? 'Changing it signs you out on other devices. Forgot it? Sign out and choose “Forgot password?” on the sign-in page.' : 'You sign in with email codes. Set a password to sign in faster.'}</p>
        <PasswordForm onDone={() => undefined} />
      </div>

      <div className="panel">
        <p className="sectiontitle">Download your data</p>
        <p className="small">A JSON file with everything stored about your account: profile, interests and goals, role applications, saved events, submissions, startup profiles, memberships, requests and recent actions.</p>
        <a className="btn secondary" href={apiUrl('/me/export')}>Download my data</a>
      </div>

      <div className="panel">
        <p className="sectiontitle">Delete your account</p>
        <p className="small">Deleting removes your name, email, password, profile, sessions, interests and saved events. Records other people rely on, such as introductions you sent, stay with an anonymous user. This cannot be undone.</p>
        {ws.startups.length > 0 && <p className="notice warn">You own {ws.startups.length} startup profile{ws.startups.length > 1 ? 's' : ''}. Transfer or remove {ws.startups.length > 1 ? 'them' : 'it'} in <Link href="/deals/startups">My startups</Link> first.</p>}
        <Field label="Type DELETE to confirm"><input className="field" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <div className="btnrow"><button className="btn danger" disabled={confirmText !== 'DELETE'} onClick={remove}>Delete my account</button></div>
      </div>
    </div>
  );
}

export default function Page() { return <><PageHead eyebrow="Account" title="Your account and data" /><SignedIn what="your account"><Account /></SignedIn></>; }
