'use client';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, useApi } from '@/lib/api';
import { safeNext } from '@/lib/auth';
import { useSession, useToast, type AccountType } from '@/components/providers';
import { Chips, ErrorBox, Field, Loading, SignedIn } from '@/components/ui';
import { PasswordForm } from '@/components/password-form';

interface Taxonomy { interests: string[]; goals: { key: string; label: string }[]; accountTypes: Record<AccountType, string> }
interface Profile { displayName: string; headline: string | null; city: string | null; linkedinUrl: string | null; industry: string | null; interests: string[]; goals: string[]; discoverable: boolean; listedInGuestLists: boolean }
type Applying = AccountType;

const STEPS = ['About you', 'Interests and goals', 'Your role', 'Privacy', 'Password'] as const;
const ORG_LABEL: Partial<Record<AccountType, string>> = { INVESTOR: 'Fund or firm', BUSINESS: 'Company', STARTUP: 'Startup' };

function Wizard({ tax, initial, next }: { tax: Taxonomy; initial: Profile; next: string }) {
  const { me, refresh } = useSession();
  const toast = useToast();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [p, setP] = useState(initial);
  const pending = me?.application?.status === 'PENDING' ? me.application : null;
  const [role, setRole] = useState<Applying>(pending?.requestedType ?? me?.user?.accountType ?? 'GENERAL');
  const [app, setApp] = useState({ organization: '', website: '', linkedinUrl: '', note: '' });
  const [err, setErr] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const steps = STEPS.filter((s) => s !== 'Password' || !me?.user?.hasPassword);
  const last = step === steps.length - 1;
  const set = (k: keyof Profile) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value || null });

  async function saveProfile() {
    await api('/me/profile', { method: 'PUT', json: { ...p, displayName: p.displayName.trim(), linkedinUrl: p.linkedinUrl || null } });
  }

  async function forward() {
    setErr(undefined); setBusy(true);
    try {
      const name = steps[step];
      if (name === 'About you' || name === 'Interests and goals' || name === 'Privacy') await saveProfile();
      if (name === 'Your role' && role !== 'GENERAL' && role !== me?.user?.accountType && !pending) {
        await api('/me/application', { method: 'POST', json: { requestedType: role, organization: app.organization || undefined, website: app.website || undefined,
          linkedinUrl: app.linkedinUrl || undefined, note: app.note || undefined } });
        toast('Application sent. An admin will review it; you can use the platform as a General user meanwhile.');
        await refresh();
      }
      if (last) await finish(); else setStep(step + 1);
    } catch (e) { setErr(e as Error); } finally { setBusy(false); }
  }

  async function finish() {
    await api('/me/onboarding/complete', { method: 'POST' });
    await refresh(); toast('Welcome to Baltic Nexus.'); router.push(next);
  }

  const name = steps[step];
  const canGo = name === 'About you' ? p.displayName.trim().length >= 2
    : name === 'Interests and goals' ? p.interests.length > 0 && p.goals.length > 0
    : name === 'Your role' ? role === 'GENERAL' || !!pending || role === me?.user?.accountType || role === 'ENTREPRENEUR' || app.organization.trim().length >= 2
    : true;

  return (
    <div className="panel" style={{ maxWidth: 680, margin: '24px auto' }}>
      <div className="eyebrow">Set up your account · step {step + 1} of {steps.length}</div>
      <h1 style={{ fontSize: 26, margin: '6px 0 14px' }}>{name}</h1>
      <ol className="steps-bar" aria-label="Progress">{steps.map((s, i) => <li key={s} className={i === step ? 'on' : i < step ? 'done' : ''}>{s}</li>)}</ol>

      {name === 'About you' && (
        <div className="formgrid">
          <Field label="Your name"><input id="ob-name" className="field" required value={p.displayName} onChange={(e) => setP({ ...p, displayName: e.target.value })} /></Field>
          <Field label="Headline" hint="For example: Partner at Amber Capital, or Founder of a fintech startup"><input id="ob-headline" className="field" maxLength={120} value={p.headline ?? ''} onChange={set('headline')} /></Field>
          <Field label="City"><input id="ob-city" className="field" value={p.city ?? ''} onChange={set('city')} /></Field>
          <Field label="Industry"><input id="ob-industry" className="field" value={p.industry ?? ''} onChange={set('industry')} /></Field>
          <Field label="LinkedIn profile (optional)"><input id="ob-linkedin" className="field" type="url" placeholder="https://www.linkedin.com/in/…" value={p.linkedinUrl ?? ''} onChange={set('linkedinUrl')} /></Field>
        </div>
      )}

      {name === 'Interests and goals' && (
        <div className="stack">
          <div><span className="formlabel">Interests (up to 8)</span><Chips options={tax.interests} value={p.interests} onChange={(v) => setP({ ...p, interests: v.slice(0, 8) })} /></div>
          <div><span className="formlabel">What are you looking for? (up to 6)</span>
            <Chips options={tax.goals.map((g) => g.key)} labels={Object.fromEntries(tax.goals.map((g) => [g.key, g.label]))} value={p.goals} onChange={(v) => setP({ ...p, goals: v.slice(0, 6) })} /></div>
          <p className="small muted" style={{ margin: 0 }}>We use these to suggest events and the people worth meeting at them.</p>
        </div>
      )}

      {name === 'Your role' && (
        <div className="stack">
          {pending && <div className="notice">Your application to be {pending.requestedType.toLowerCase()} is waiting for an admin. You can continue as a General user meanwhile.</div>}
          <div className="stack" role="radiogroup" aria-label="Role">
            {(Object.keys(tax.accountTypes) as AccountType[]).map((t) => (
              <label key={t} className={`choice ${role === t ? 'on' : ''}`}>
                <input type="radio" name="role" value={t} checked={role === t} disabled={!!pending} onChange={() => setRole(t)} />
                <span><b>{tax.accountTypes[t].split(':')[0]}</b><span className="small muted">{tax.accountTypes[t].split(':')[1]}</span></span>
              </label>
            ))}
          </div>
          {role !== 'GENERAL' && role !== me?.user?.accountType && !pending && (
            <div className="formgrid">
              {ORG_LABEL[role] && <Field label={ORG_LABEL[role]!}><input id="ob-org" className="field" value={app.organization} onChange={(e) => setApp({ ...app, organization: e.target.value })} /></Field>}
              {ORG_LABEL[role] && <Field label="Website"><input id="ob-site" className="field" type="url" placeholder="https://" value={app.website} onChange={(e) => setApp({ ...app, website: e.target.value })} /></Field>}
              <Field label={role === 'ENTREPRENEUR' ? 'Your concept or patent, in two sentences' : 'Anything that helps us check (optional)'}>
                <textarea id="ob-note" className="field" maxLength={1000} value={app.note} onChange={(e) => setApp({ ...app, note: e.target.value })} /></Field>
              <p className="small muted" style={{ margin: 0 }}>An admin checks every Investor, Business, Startup and Entrepreneur account. Until then your account works as a General account.</p>
            </div>
          )}
        </div>
      )}

      {name === 'Privacy' && (
        <div className="stack">
          <label className="check"><input type="checkbox" checked={p.discoverable} onChange={(e) => setP({ ...p, discoverable: e.target.checked })} />
            <span>Let investors and businesses find me in search and suggestions.</span></label>
          <label className="check"><input type="checkbox" checked={p.listedInGuestLists} onChange={(e) => setP({ ...p, listedInGuestLists: e.target.checked })} />
            <span>Show me on guest lists of events I attend, so other attendees can connect. You can change this for each event.</span></label>
          <p className="small muted" style={{ margin: 0 }}>Your email address is never shown to other users.</p>
        </div>
      )}

      {name === 'Password' && <PasswordForm onDone={() => void finish().catch((e) => setErr(e as Error))} />}

      <ErrorBox error={err} />
      {name !== 'Password' && (
        <div className="btnrow" style={{ marginTop: 18 }}>
          {step > 0 && <button className="btn secondary" disabled={busy} onClick={() => setStep(step - 1)}>Back</button>}
          <button className="btn" disabled={busy || !canGo} onClick={forward}>{last ? 'Finish' : 'Continue'}</button>
        </div>
      )}
    </div>
  );
}

function Onboarding() {
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { data: tax } = useApi<Taxonomy>('/meta/taxonomy');
  const { data: profile } = useApi<Profile>('/me/profile');
  if (!tax || !profile) return <Loading />;
  return <Wizard tax={tax} initial={profile} next={next} />;
}

export default function Page() { return <Suspense><SignedIn what="your account setup"><Onboarding /></SignedIn></Suspense>; }
