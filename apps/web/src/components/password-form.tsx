'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useSession, useToast } from '@/components/providers';
import { Field } from '@/components/ui';
import { useT } from '@/lib/i18n';

/** Choose a password right after signing in with a code, or change it later with the current one. */
export function PasswordForm({ onDone }: { onDone: () => void }) {
  const { me, refresh } = useSession();
  const toast = useToast();
  const t = useT();
  const needsCurrent = !!me?.user?.hasPassword && !me?.canSetPasswordWithoutCurrent;
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setError(undefined);
    if (pw !== again) { setError(t('The two passwords are different.')); return; }
    setBusy(true);
    try {
      await api('/auth/password', { method: 'POST', json: { password: pw, ...(needsCurrent ? { currentPassword: current } : {}) } });
      await refresh(); toast(t('Password saved. Other devices were signed out.')); onDone();
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="stack">
      {needsCurrent && <Field label={t('Current password')}><input id="pw-current" className="field" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>}
      <Field label={t('New password')} hint={t('At least 10 characters. A few unrelated words work well.')}><input id="pw-new" className="field" type="password" autoComplete="new-password" minLength={10} required value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <Field label={t('Repeat new password')}><input id="pw-again" className="field" type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} /></Field>
      {error && <div className="notice bad">{error}</div>}
      <div className="btnrow"><button className="btn" disabled={busy || pw.length < 10}>{t('Save password')}</button></div>
    </form>
  );
}
