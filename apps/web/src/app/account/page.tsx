'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, apiUrl, useApi } from '@/lib/api';
import { ErrorBox, Field, PageHead, SignedIn, Status } from '@/components/ui';
import { PasswordForm } from '@/components/password-form';
import { label } from '@/lib/format';
import { useSession, useToast } from '@/components/providers';
import { useFormat, useT } from '@/lib/i18n';

interface AssistantChat { id: string; status: string; startedAt: string; lastMessageAt: string; messages: { content: string }[] }

/** Conversations with the help assistant; they expire after 90 days and can be deleted earlier. */
function AssistantChats() {
  const { data, setData } = useApi<AssistantChat[]>('/chat/conversations');
  const t = useT();
  const f = useFormat();
  async function remove(id: string) {
    await api(`/chat/conversations/${id}`, { method: 'DELETE' });
    setData(data?.filter((c) => c.id !== id));
  }
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Assistant conversations')}</p>
      <p className="small">{t('Questions you asked the help assistant. They are deleted automatically after 90 days.')}</p>
      {!data ? null : data.length ? <div className="list">{data.map((c) => (
        <div key={c.id} className="listrow"><span>{f.date(c.lastMessageAt)}{c.status === 'ESCALATED' ? ` · ${t('sent to the team')}` : ''}</span>
          <span className="row" style={{ justifyContent: 'flex-end' }}><span className="small muted">{(c.messages[0]?.content ?? '').slice(0, 60)}</span><button className="btn small danger" onClick={() => remove(c.id)}>{t('Delete')}</button></span></div>))}</div>
        : <p className="small muted">{t('No conversations.')}</p>}
    </div>
  );
}

function Account() {
  const { me, refresh } = useSession();
  const toast = useToast();
  const router = useRouter();
  const t = useT();
  const [confirmText, setConfirmText] = useState('');
  const [err, setErr] = useState<Error>();
  const u = me!.user!;
  const ws = me!.workspaces!;

  async function remove() {
    setErr(undefined);
    try {
      await api('/me/delete', { method: 'POST', json: { confirm: confirmText } });
      await refresh(); toast(t('Your account was deleted.')); router.push('/');
    } catch (e) { setErr(e as Error); }
  }

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div className="panel">
        <p className="sectiontitle">{t('Your account')}</p>
        <div className="list">
          <div className="listrow"><span>{t('Name')}</span><b>{u.displayName}</b></div>
          <div className="listrow"><span>{t('Email')}</span><span>{u.email}{u.emailVerified ? '' : ` (${t('not verified')})`}</span></div>
          <div className="listrow"><span>{t('Role')}</span><span>{t(label(u.accountType))}{ws.admin ? ` · ${t('Administrator')}` : ''}</span></div>
          {me!.application && <div className="listrow"><span>{t('Role application')}</span><span>{t(label(me!.application.requestedType))} <Status value={me!.application.status} />{me!.application.decisionNote ? <span className="small muted"> · {me!.application.decisionNote}</span> : null}</span></div>}
        </div>
        <div className="btnrow" style={{ marginTop: 12 }}><Link className="btn secondary small" href="/onboarding?next=/account">{t('Edit profile, interests and role')}</Link></div>
      </div>

      <div className="panel">
        <p className="sectiontitle">{u.hasPassword ? t('Change password') : t('Set a password')}</p>
        <p className="small">{u.hasPassword ? t('Changing it signs you out on other devices. Forgot it? Sign out and choose “Forgot password?” on the sign-in page.') : t('You sign in with email codes. Set a password to sign in faster.')}</p>
        <PasswordForm onDone={() => undefined} />
      </div>

      <AssistantChats />

      <div className="panel">
        <p className="sectiontitle">{t('Download your data')}</p>
        <p className="small">{t('A JSON file with everything stored about your account: profile, interests and goals, role applications, saved events, submissions, pages, attendance, ideas, contact requests, connections, messages, meetings, notifications and recent actions.')}</p>
        <a className="btn secondary" href={apiUrl('/me/export')}>{t('Download my data')}</a>
      </div>

      <div className="panel">
        <p className="sectiontitle">{t('Delete your account')}</p>
        <p className="small">{t('Deleting removes your name, email, password, profile, sessions, interests and saved events. Your ideas are removed and their private details erased. Records other people rely on, such as connections and contact requests you sent, stay with an anonymous user. This cannot be undone.')}</p>
        <Field label={t('Type DELETE to confirm')}><input className="field" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></Field>
        <ErrorBox error={err} />
        <div className="btnrow"><button className="btn danger" disabled={confirmText !== 'DELETE'} onClick={remove}>{t('Delete my account')}</button></div>
      </div>
    </div>
  );
}

export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Account')} title={t('Your account and data')} /><SignedIn what="your account"><Account /></SignedIn></>; }
