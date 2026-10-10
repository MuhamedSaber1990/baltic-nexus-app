'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useSession, useToast } from './providers';
import { ConnectButton } from './connect-button';
import { Field } from './ui';
import { useT } from '@/lib/i18n';

/** Connect, block and report, shown on someone else's profile. */
export function PersonActions({ userId }: { userId: string }) {
  const { me } = useSession();
  const toast = useToast();
  const t = useT();
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState('SPAM');
  const [note, setNote] = useState('');
  if (!me?.user || me.user.id === userId) return null;
  async function run(fn: () => Promise<unknown>, done: string) {
    try { await fn(); toast(done); setReport(false); } catch (x) { toast((x as Error).message, 'error'); }
  }
  return (
    <div className="panel stack">
      <ConnectButton userId={userId} />
      {!report ? <span className="row">
        <button className="textbtn" onClick={() => setReport(true)}>{t('Report')}</button>
        <button className="textbtn danger" onClick={() => run(() => api(`/people/${userId}/block`, { method: 'POST' }), t('Blocked. They can no longer contact you.'))}>{t('Block')}</button>
      </span> : (
        <div className="stack">
          <Field label={t('Why are you reporting this person?')}><select id="report-person-reason" className="field" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="SPAM">{t('Spam or unwanted selling')}</option><option value="HARASSMENT">{t('Harassment')}</option><option value="FAKE_PROFILE">{t('Fake profile')}</option><option value="OTHER">{t('Something else')}</option></select></Field>
          <Field label={t('Details for the admins (optional)')}><textarea id="report-person-note" className="field" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <span className="row"><button className="btn small danger" onClick={() => run(() => api(`/people/${userId}/report`, { method: 'POST', json: { reason, note: note || undefined } }), t('Thanks. An admin will look at it.'))}>{t('Send report')}</button>
            <button className="textbtn" onClick={() => setReport(false)}>{t('Cancel')}</button></span>
        </div>)}
    </div>
  );
}
