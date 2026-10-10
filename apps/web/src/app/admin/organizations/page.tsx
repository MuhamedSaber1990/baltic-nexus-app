'use client';
import Link from 'next/link';
import { Fragment, useState, type FormEvent } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { FACT_FIELDS, FACT_NAMES, FLAG_NAMES, ORG_CATEGORIES, STATUS_NAMES, TIERS, TIER_NAMES, type Tier } from '@/lib/directory';
import { AdminOnly } from '@/components/admin-only';
import { useToast } from '@/components/providers';
import { ErrorBox, Field, Loading, PageHead } from '@/components/ui';
import { TrustBadge } from '@/components/trust-badge';
import { VerifiedBadge } from '@/components/verified-badge';

interface Row { id: string; slug: string; name: string; kind: string; status: string; companyCode: string | null; legalName: string | null; trustScore: number | null; trustTier: Tier; trustComputedAt: string | null; verifiedAt: string | null; verifiedBy: string | null; lastRefreshAt: string | null }
interface RefreshResult { results: { source: string; ok: boolean; facts?: number; financials?: number; error?: string }[]; score: number; tier: Tier }
interface Investor { id: string; displayName: string; email: string; accountType: string; verifiedInvestorAt: string }

function FactsEntry({ org, done }: { org: Row; done: () => void }) {
  const t = useT();
  const toast = useToast();
  const [v, setV] = useState<Record<string, string>>({});
  const [status, setStatus] = useState('');
  const [flags, setFlags] = useState<string[] | null>(null);
  const [fin, setFin] = useState({ year: '', revenueEur: '', profitEur: '', employees: '' });
  const [note, setNote] = useState('');
  const [err, setErr] = useState<Error>();
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(undefined);
    try {
      const facts = Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim()));
      if (Object.keys(facts).length || status || flags) await api(`/admin/organizations/${org.id}/facts`, { method: 'POST', json: { facts, ...(status ? { status } : {}), ...(flags ? { flags } : {}), ...(note ? { note } : {}) } });
      if (fin.year) await api(`/admin/organizations/${org.id}/financials`, { method: 'POST', json: { year: Number(fin.year), revenueEur: num(fin.revenueEur), profitEur: num(fin.profitEur), employees: num(fin.employees) } });
      toast(t('Saved. The trust score was updated.')); done();
    } catch (x) { setErr(x as Error); }
  }
  return (
    <form className="stack" onSubmit={save} style={{ paddingTop: 8 }}>
      <p className="small muted" style={{ margin: 0 }}>{t('Values you enter are recorded with “Baltic Nexus admin” as the source. To attach proof, upload a document on the organization’s manage page.')}</p>
      <div className="formgrid">{FACT_FIELDS.map((k) => (
        <Field key={k} label={t(FACT_NAMES[k])}><input className="field" type={k === 'foundedAt' ? 'date' : k === 'employees' ? 'number' : 'text'} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>))}
        <Field label={t('Registry status')}><select className="field" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">{t('Unchanged')}</option>
          {Object.entries(STATUS_NAMES).map(([k, n]) => <option key={k} value={k}>{t(n)}</option>)}</select></Field>
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <span className="small">{t('Negative flags')}:</span>
        {Object.entries(FLAG_NAMES).map(([k, n]) => (
          <label key={k} className="row small"><input type="checkbox" checked={!!flags?.includes(k)} onChange={(e) => setFlags(e.target.checked ? [...(flags ?? []), k] : (flags ?? []).filter((x) => x !== k))} /> {t(n)}</label>))}
        <button type="button" className="textbtn" onClick={() => setFlags([])}>{t('Record “no flags”')}</button>
      </div>
      <div className="formgrid">
        <Field label={t('Year')}><input className="field" type="number" min={1990} max={2100} value={fin.year} onChange={(e) => setFin({ ...fin, year: e.target.value })} /></Field>
        <Field label={t('Revenue (EUR)')}><input className="field" type="number" value={fin.revenueEur} onChange={(e) => setFin({ ...fin, revenueEur: e.target.value })} /></Field>
        <Field label={t('Net profit (EUR)')}><input className="field" type="number" value={fin.profitEur} onChange={(e) => setFin({ ...fin, profitEur: e.target.value })} /></Field>
        <Field label={t('Employees')}><input className="field" type="number" min={0} value={fin.employees} onChange={(e) => setFin({ ...fin, employees: e.target.value })} /></Field>
      </div>
      <Field label={t('Note for the audit log (optional)')}><input className="field" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn small">{t('Save')}</button></div>
    </form>
  );
}

function Orgs() {
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [tier, setTier] = useState('');
  const [busy, setBusy] = useState<string>();
  const [open, setOpen] = useState<string>();
  const [last, setLast] = useState<Record<string, RefreshResult>>({});
  const { data, reload } = useApi<Row[]>(`/admin/organizations?${new URLSearchParams({ ...(q ? { q } : {}), ...(tier ? { tier } : {}) })}`);
  const when = (d: string | null) => (d ? `${f.date(d, { day: 'numeric', month: 'short', year: 'numeric' })} ${f.time(d)}` : t('Never'));
  async function refresh(o: Row, source: string) {
    setBusy(o.id);
    try { const r = await api<RefreshResult>(`/admin/organizations/${o.id}/refresh?source=${source}`, { method: 'POST' }); setLast({ ...last, [o.id]: r }); reload(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(undefined); }
  }
  async function verify(o: Row, on: boolean) {
    try { await api(`/admin/organizations/${o.id}/${on ? 'verify' : 'unverify'}`, { method: 'POST' }); toast(on ? t('Verified.') : t('Verification removed.')); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function rescore() {
    try { const r = await api<{ rescored: number }>('/admin/organizations/rescore', { method: 'POST' }); toast(t('Rescored {n} organizations.', { n: r.rescored })); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="stack">
      <div className="toolbar">
        <input className="field search" placeholder={t('Search by name or company code')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search organizations')} />
        <select className="field" value={tier} onChange={(e) => setTier(e.target.value)} aria-label={t('Trust tier')}><option value="">{t('Any trust tier')}</option>{TIERS.map((k) => <option key={k} value={k}>{t(TIER_NAMES[k])}</option>)}</select>
        <button className="btn small secondary" onClick={rescore}>{t('Rescore all')}</button>
      </div>
      <p className="small muted" style={{ margin: 0 }}>{t('Refresh fetches the company by its code from the Registry Centre open data and from Rekvizitai. Rekvizitai is fetched slowly (one request every 10 seconds), so a refresh can take half a minute.')}</p>
      {!data ? <Loading /> : <div className="tablewrap"><table className="table"><thead><tr><th>{t('Organization')}</th><th>{t('Trust')}</th><th>{t('Last refresh')}</th><th></th></tr></thead><tbody>
        {data.map((o) => (<Fragment key={o.id}>
          <tr key={o.id}>
            <td><Link href={`/organizations/${o.slug}`}><b>{o.name}</b></Link> {o.verifiedAt && <VerifiedBadge kind="organization" compact />}
              <div className="small muted">{t(ORG_CATEGORIES[o.kind] ?? o.kind)}{o.companyCode ? ` · ${o.companyCode}` : ` · ${t('no company code')}`}{o.status !== 'ACTIVE' ? ` · ${t('Suspended')}` : ''}</div></td>
            <td><TrustBadge tier={o.trustTier} score={o.trustScore} /></td>
            <td className="small">{when(o.lastRefreshAt)}
              {last[o.id]?.results.map((r) => <div key={r.source} className={r.ok ? 'muted' : ''} style={r.ok ? undefined : { color: 'var(--bad-fg)' }}>{r.source}: {r.ok ? t('{f} facts, {y} years', { f: r.facts ?? 0, y: r.financials ?? 0 }) : r.error}</div>)}</td>
            <td><div className="stack" style={{ gap: 6 }}>
              <button className="textbtn" disabled={busy === o.id || !o.companyCode} onClick={() => refresh(o, 'all')}>{busy === o.id ? t('Fetching…') : t('Refresh from all sources')}</button>
              <span className="row small"><button className="textbtn" disabled={busy === o.id || !o.companyCode} onClick={() => refresh(o, 'registry')}>{t('Registry')}</button>
                <button className="textbtn" disabled={busy === o.id || !o.companyCode} onClick={() => refresh(o, 'rekvizitai')}>Rekvizitai</button></span>
              {o.verifiedAt ? <button className="textbtn danger" onClick={() => verify(o, false)}>{t('Remove verification')}</button> : <button className="textbtn" onClick={() => verify(o, true)}>{t('Verify')}</button>}
              <button className="textbtn" onClick={() => setOpen(open === o.id ? undefined : o.id)}>{open === o.id ? t('Close') : t('Enter facts')}</button>
            </div></td>
          </tr>
          {open === o.id && <tr key={`${o.id}-facts`}><td colSpan={4}><FactsEntry org={o} done={() => { setOpen(undefined); reload(); }} /></td></tr>}
        </Fragment>))}
      </tbody></table></div>}
    </div>
  );
}

function Investors() {
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const { data, reload } = useApi<Investor[]>('/admin/verified-investors');
  const [email, setEmail] = useState('');
  async function set(body: { email?: string; grant: boolean }, id?: string) {
    try { await api(id ? `/admin/users/${id}/verified-investor` : '/admin/verified-investors', { method: 'POST', json: body }); toast(body.grant ? t('Badge granted.') : t('Badge revoked.')); setEmail(''); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="panel stack">
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Verified investors')}</p>
      <p className="small muted" style={{ margin: 0 }}>{t('Grant the badge only after checking the person’s investor credentials. It shows next to their name everywhere.')}</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (email) void set({ email, grant: true }); }}>
        <input className="field" type="email" placeholder={t('Email address')} value={email} onChange={(e) => setEmail(e.target.value)} aria-label={t('Email address')} />
        <button className="btn small">{t('Grant badge')}</button>
      </form>
      {!data ? <Loading /> : data.length ? <div className="list">{data.map((u) => (
        <div key={u.id} className="listrow"><span><Link href={`/people/${u.id}`}><b>{u.displayName}</b></Link> <VerifiedBadge compact /><span className="small muted"> · {u.email} · {f.date(u.verifiedInvestorAt, { day: 'numeric', month: 'short', year: 'numeric' })}</span></span>
          <button className="textbtn danger" onClick={() => set({ grant: false }, u.id)}>{t('Revoke')}</button></div>))}</div>
        : <p className="small muted" style={{ margin: 0 }}>{t('Nobody holds the badge yet.')}</p>}
    </div>
  );
}

interface Claim { id: string; title: string | null; message: string | null; requestedAt: string; organization: { id: string; slug: string; name: string; website: string | null }; user: { id: string; displayName: string; email: string; profile: { headline: string | null } | null } }

/** Claims on pages nobody manages yet, such as organizers created from imported events. */
function Claims() {
  const t = useT();
  const toast = useToast();
  const { data, reload } = useApi<Claim[]>('/admin/organizations/claims');
  if (!data?.length) return null;
  async function decide(id: string, d: 'approve' | 'decline') {
    try { await api(`/admin/organizations/claims/${id}/${d}`, { method: 'POST' }); toast(d === 'approve' ? t('Approved. They now manage the page.') : t('Declined.')); reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Claims on unclaimed pages')}</p>
      <div className="list">{data.map((c) => (
        <div key={c.id} className="listrow stackrow">
          <div className="between"><span><Link href={`/organizations/${c.organization.slug}`}><b>{c.organization.name}</b></Link>{c.organization.website && <span className="small muted"> · {c.organization.website}</span>}</span>
            <span className="row"><button className="btn small" onClick={() => decide(c.id, 'approve')}>{t('Approve')}</button><button className="btn small secondary" onClick={() => decide(c.id, 'decline')}>{t('Decline')}</button></span></div>
          <p className="small" style={{ margin: '4px 0 0' }}><Link href={`/people/${c.user.id}`}>{c.user.displayName}</Link> · {c.user.email}{c.title ? ` · ${c.title}` : ''}{c.user.profile?.headline ? ` · ${c.user.profile.headline}` : ''}</p>
          {c.message && <p className="small muted" style={{ margin: '4px 0 0' }}>“{c.message}”</p>}
          <p className="small muted" style={{ margin: '4px 0 0' }}>{t('Check that the email or role matches the organization before approving.')}</p>
        </div>))}</div>
    </div>
  );
}

export default function Page() {
  const t = useT();
  return (
    <AdminOnly>
      <PageHead eyebrow={t('Admin')} title={t('Organizations and trust')} sub={t('Refresh facts from public sources, enter checked facts, verify organizations and investors.')} />
      <div className="stack"><Claims /><Orgs /><Investors /></div>
    </AdminOnly>
  );
}
