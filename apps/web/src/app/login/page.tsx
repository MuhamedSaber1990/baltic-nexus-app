'use client';
import Link from 'next/link';
import { Suspense, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { nextStep, safeNext } from '@/lib/auth';
import { useSession, useToast } from '@/components/providers';
import { Field } from '@/components/ui';
import { useT } from '@/lib/i18n';

type Step = 'email' | 'password' | 'code';

function Login() {
  const params = useSearchParams();
  const returnTo = safeNext(params.get('returnTo'));
  const { refresh } = useSession();
  const toast = useToast();
  const router = useRouter();
  const t = useT();
  const [step, setStep] = useState<Step>('email');
  const [purpose, setPurpose] = useState<'SIGN_IN' | 'RESET'>('SIGN_IN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const { data: devUsers } = useApi<{ email: string; displayName: string; accountType: string }[]>('/auth/dev/users');

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(undefined);
    try { await fn(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const sendCode = (why: 'SIGN_IN' | 'RESET') => run(async () => {
    await api('/auth/code/request', { method: 'POST', json: { email, purpose: why } });
    setPurpose(why); setCode(''); setStep('code');
  });

  const submitEmail = (e: FormEvent) => { e.preventDefault(); void sendCode('SIGN_IN'); };

  const submitPassword = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const r = await api<{ needsOnboarding: boolean }>('/auth/login', { method: 'POST', json: { email, password } });
    await refresh(); router.push(nextStep(r, returnTo));
  }); };

  const submitCode = (e: FormEvent) => { e.preventDefault(); void run(async () => {
    const r = await api<{ needsOnboarding: boolean; needsPassword: boolean }>('/auth/code/verify', { method: 'POST', json: { email, code, purpose } });
    await refresh(); router.push(nextStep(r, returnTo));
  }); };

  async function devLogin(address: string) {
    try { await api('/auth/dev/login', { method: 'POST', json: { email: address } }); await refresh(); router.push(returnTo); }
    catch (e) { toast((e as Error).message, 'error'); }
  }

  return (
    <div style={{ maxWidth: 440, margin: '40px auto' }} className="panel">
      <div className="eyebrow">Baltic Nexus</div>
      <h1 style={{ fontSize: 26, margin: '6px 0 4px' }}>{step === 'code' ? t('Check your email') : t('Sign in or create an account')}</h1>

      {step === 'email' && (
        <form onSubmit={submitEmail} className="stack" style={{ marginTop: 16 }}>
          <p className="sub" style={{ margin: 0 }}>{t('Enter your email. We will send a 6-digit code; first-time users choose a password afterwards.')}</p>
          <Field label={t('Email')}><input id="login-email" className="field" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {error && <div className="notice bad">{error}</div>}
          <div className="btnrow">
            <button className="btn" disabled={busy || !email}>{t('Email me a code')}</button>
            <button type="button" className="btn secondary" disabled={busy || !email} onClick={() => { setError(undefined); setStep('password'); }}>{t('Use my password')}</button>
          </div>
        </form>
      )}

      {step === 'password' && (
        <form onSubmit={submitPassword} className="stack" style={{ marginTop: 16 }}>
          <p className="sub" style={{ margin: 0 }}>{email} · <button type="button" className="textbtn" onClick={() => setStep('email')}>{t('change')}</button></p>
          <Field label={t('Password')}><input id="login-password" className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} autoFocus /></Field>
          {error && <div className="notice bad">{error}</div>}
          <div className="btnrow">
            <button className="btn" disabled={busy || !password}>{t('Sign in')}</button>
            <button type="button" className="textbtn" disabled={busy} onClick={() => sendCode('RESET')}>{t('Forgot password?')}</button>
            <button type="button" className="textbtn" disabled={busy} onClick={() => sendCode('SIGN_IN')}>{t('Email me a code instead')}</button>
          </div>
        </form>
      )}

      {step === 'code' && (
        <form onSubmit={submitCode} className="stack" style={{ marginTop: 16 }}>
          <p className="sub" style={{ margin: 0 }}>{t('If {email} can sign in, a code is on its way. It expires in 10 minutes.', { email })}{purpose === 'RESET' ? ` ${t('After the code you choose a new password.')}` : ''}</p>
          <Field label={t('6-digit code')}><input id="login-code" className="field" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus style={{ letterSpacing: '0.3em', fontSize: 20 }} /></Field>
          {error && <div className="notice bad">{error}</div>}
          <div className="btnrow">
            <button className="btn" disabled={busy || code.length !== 6}>{t('Continue')}</button>
            <button type="button" className="textbtn" disabled={busy} onClick={() => sendCode(purpose)}>{t('Send a new code')}</button>
            <button type="button" className="textbtn" onClick={() => setStep('email')}>{t('Use another email')}</button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>{t('No email after a minute? Check your spam folder, then ask for a new code.')}</p>
        </form>
      )}

      <p className="small muted" style={{ margin: '16px 0 0' }}>{t('By signing in you agree to the')} <Link href="/terms">{t('terms of use')}</Link> {t('and confirm you have read the')} <Link href="/privacy">{t('privacy notice')}</Link>.</p>

      {!!devUsers?.length && (
        <div style={{ marginTop: 24 }}>
          <div className="label" style={{ marginBottom: 8 }}>{t('Demo mode · sign in as')}</div>
          <div className="list">
            {devUsers.map((p) => (
              <div key={p.email} className="listrow"><span>{p.displayName} <span className="small muted">· {p.accountType.toLowerCase()}</span></span><button className="btn small secondary" onClick={() => devLogin(p.email)}>{t('Use')}</button></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LoginPage() { return <Suspense><Login /></Suspense>; }
