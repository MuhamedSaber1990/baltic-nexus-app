'use client';
import Link from 'next/link';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, apiUrl, useApi } from '@/lib/api';
import { useSession, useToast } from '@/components/providers';

function Login() {
  const params = useSearchParams();
  const returnTo = params.get('returnTo') || '/events';
  const error = params.get('error');
  const { data: opts } = useApi<{ google: boolean; microsoft: boolean; demo: boolean }>('/auth/options');
  const { data: personas } = useApi<{ key: string; name: string; email: string }[]>(opts?.demo ? '/auth/demo/personas' : null);
  const { refresh } = useSession();
  const toast = useToast();
  const router = useRouter();

  async function demo(persona: string) {
    try { await api('/auth/demo', { method: 'POST', json: { persona } }); await refresh(); router.push(returnTo); }
    catch (e) { toast((e as Error).message, 'error'); }
  }

  return (
    <div style={{ maxWidth: 460, margin: '40px auto' }} className="panel">
      <div className="eyebrow">Baltic Nexus</div>
      <h1 style={{ fontSize: 26, margin: '6px 0 4px' }}>Sign in</h1>
      <p className="sub">Use your work account. Your email is verified by the provider and never shown to other users without your consent.</p>
      {error && <div className="notice bad" style={{ marginTop: 14 }}>{error === 'cancelled' ? 'Sign-in was cancelled.' : 'Sign-in failed. Please try again.'}</div>}
      <div className="stack" style={{ marginTop: 18 }}>
        <a className={`btn ${opts?.google ? '' : 'secondary'}`} aria-disabled={!opts?.google} href={opts?.google ? apiUrl(`/auth/google/start?returnTo=${encodeURIComponent(returnTo)}`) : undefined}>Continue with Google</a>
        <a className={`btn ${opts?.microsoft ? '' : 'secondary'}`} aria-disabled={!opts?.microsoft} href={opts?.microsoft ? apiUrl(`/auth/microsoft/start?returnTo=${encodeURIComponent(returnTo)}`) : undefined}>Continue with Microsoft</a>
        {opts && !opts.google && !opts.microsoft && !opts.demo && <p className="small muted">Sign-in is not configured yet.</p>}
        <p className="small muted" style={{ margin: 0 }}>By signing in you agree to the <Link href="/terms">terms of use</Link> and confirm you have read the <Link href="/privacy">privacy notice</Link>.</p>
      </div>
      {opts?.demo && (
        <div style={{ marginTop: 24 }}>
          <div className="label" style={{ marginBottom: 8 }}>Demo mode · sign in as</div>
          <div className="list">
            {(personas ?? []).map((p) => (
              <div key={p.key} className="listrow"><span>{p.name}</span><button className="btn small secondary" onClick={() => demo(p.key)}>Use</button></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function LoginPage() { return <Suspense><Login /></Suspense>; }
