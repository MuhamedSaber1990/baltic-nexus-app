'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { ACCOUNT_TYPES, eur, FACT_FIELDS, FACT_NAMES, ROLE_NAMES, type Org, type OrgMember, type OrgView } from '@/lib/directory';
import { OrgForm } from '@/components/org-form';
import { useCan, useSession, useToast } from '@/components/providers';
import { Empty, ErrorBox, Field, Loading, PageHead, SignedIn } from '@/components/ui';
import { useOrgDownload } from '@/components/org-download';

type Reload = () => void;

function ProofSelect({ org, value, onChange }: { org: OrgView; value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <Field label={t('Proof document (optional)')} hint={t('Upload it under Documents first.')}>
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('None')}</option>{org.documents.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}</select>
    </Field>
  );
}

function FactsForm({ org, reload }: { org: OrgView; reload: Reload }) {
  const t = useT();
  const toast = useToast();
  const [v, setV] = useState<Record<string, string>>({});
  const [proof, setProof] = useState('');
  const [err, setErr] = useState<Error>();
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(undefined);
    const facts = Object.fromEntries(Object.entries(v).filter(([, x]) => x.trim()));
    if (!Object.keys(facts).length) return;
    try { await api(`/organizations/${org.id}`, { method: 'PATCH', json: { facts, ...(proof ? { proofDocumentId: proof } : {}) } }); setV({}); setProof(''); toast(t('Facts saved. The trust score was updated.')); reload(); }
    catch (x) { setErr(x as Error); }
  }
  return (
    <form className="panel stack" onSubmit={save}>
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Registry facts')}</p>
      <p className="small muted" style={{ margin: 0 }}>{t('What you enter is shown with your organization as the source. The newest value from any source is shown; admins also check the Registry Centre and Rekvizitai.')}</p>
      <div className="formgrid">{FACT_FIELDS.map((k) => (
        <Field key={k} label={t(FACT_NAMES[k])} hint={org.facts[k] ? t('Now: {v}', { v: org.facts[k].value }) : undefined}>
          <input className="field" type={k === 'foundedAt' ? 'date' : k === 'employees' ? 'number' : 'text'} min={k === 'employees' ? 0 : undefined} value={v[k] ?? ''} onChange={(e) => setV({ ...v, [k]: e.target.value })} />
        </Field>))}</div>
      <ProofSelect org={org} value={proof} onChange={setProof} />
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn small">{t('Save facts')}</button></div>
    </form>
  );
}

function Financials({ org, reload }: { org: OrgView; reload: Reload }) {
  const t = useT();
  const f = useFormat();
  const toast = useToast();
  const [v, setV] = useState({ year: String(new Date().getFullYear() - 1), revenueEur: '', profitEur: '', employees: '' });
  const [proof, setProof] = useState('');
  const [err, setErr] = useState<Error>();
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  async function add(e: FormEvent) {
    e.preventDefault(); setErr(undefined);
    try {
      await api(`/organizations/${org.id}/financials`, { method: 'POST', json: { year: Number(v.year), revenueEur: num(v.revenueEur), profitEur: num(v.profitEur), employees: num(v.employees), ...(proof ? { proofDocumentId: proof } : {}) } });
      toast(t('Year saved. The trust score was updated.')); setV({ ...v, revenueEur: '', profitEur: '', employees: '' }); reload();
    } catch (x) { setErr(x as Error); }
  }
  return (
    <form className="panel stack" onSubmit={add}>
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Revenue history')}</p>
      {!!org.financials.length && <div className="list">{[...org.financials].reverse().map((r) => (
        <div key={r.year} className="listrow"><span><b>{r.year}</b> · {r.revenueEur != null ? eur(r.revenueEur, f.number) : '—'} · {t('Net profit')} {r.profitEur != null ? eur(r.profitEur, f.number) : '—'}</span><span className="small muted">{r.source}</span></div>))}</div>}
      <div className="formgrid">
        <Field label={t('Year')}><input className="field" type="number" min={1990} max={2100} required value={v.year} onChange={(e) => setV({ ...v, year: e.target.value })} /></Field>
        <Field label={t('Revenue (EUR)')}><input className="field" type="number" value={v.revenueEur} onChange={(e) => setV({ ...v, revenueEur: e.target.value })} /></Field>
        <Field label={t('Net profit (EUR)')}><input className="field" type="number" value={v.profitEur} onChange={(e) => setV({ ...v, profitEur: e.target.value })} /></Field>
        <Field label={t('Employees')}><input className="field" type="number" min={0} value={v.employees} onChange={(e) => setV({ ...v, employees: e.target.value })} /></Field>
      </div>
      <ProofSelect org={org} value={proof} onChange={setProof} />
      <ErrorBox error={err} />
      <div className="btnrow"><button className="btn small">{t('Add year')}</button></div>
    </form>
  );
}

function Research({ org, reload }: { org: OrgView; reload: Reload }) {
  const t = useT();
  const toast = useToast();
  const [v, setV] = useState({ marketResearch: org.marketResearch ?? '', competitors: org.competitors ?? '', traction: org.traction ?? '' });
  const [vis, setVis] = useState<string[]>(org.eventsVisibleTo ?? []);
  async function save(e: FormEvent) {
    e.preventDefault();
    try { await api(`/organizations/${org.id}`, { method: 'PATCH', json: { marketResearch: v.marketResearch || null, competitors: v.competitors || null, traction: v.traction || null, eventsVisibleTo: vis } }); toast(t('Saved.')); reload(); }
    catch (x) { toast((x as Error).message, 'error'); }
  }
  return (
    <form className="panel stack" onSubmit={save}>
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Market research')}</p>
      <Field label={t('Market')}><textarea className="field" maxLength={8000} value={v.marketResearch} onChange={(e) => setV({ ...v, marketResearch: e.target.value })} /></Field>
      <Field label={t('Competitors')}><textarea className="field" maxLength={8000} value={v.competitors} onChange={(e) => setV({ ...v, competitors: e.target.value })} /></Field>
      <Field label={t('Traction')}><textarea className="field" maxLength={8000} value={v.traction} onChange={(e) => setV({ ...v, traction: e.target.value })} /></Field>
      <p className="sectiontitle" style={{ margin: '8px 0 0' }}>{t('Who sees the events your people attend')}</p>
      <p className="small muted" style={{ margin: 0 }}>{t('Members and Baltic Nexus admins always see them.')}</p>
      <div className="stack" style={{ gap: 6 }}>{ACCOUNT_TYPES.map((r) => (
        <label key={r} className="check"><input type="checkbox" checked={vis.includes(r)} onChange={(e) => setVis(e.target.checked ? [...vis, r] : vis.filter((x) => x !== r))} /><span>{t(ROLE_NAMES[r])}</span></label>))}</div>
      <div className="btnrow"><button className="btn small">{t('Save')}</button></div>
    </form>
  );
}

function Documents({ org, reload }: { org: OrgView; reload: Reload }) {
  const t = useT();
  const toast = useToast();
  const download = useOrgDownload(org.id);
  const [title, setTitle] = useState('');
  const [isPublic, setPublic] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  async function upload(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    const fd = new FormData(); fd.append('title', title || file.name); fd.append('isPublic', String(isPublic)); fd.append('file', file);
    setBusy(true);
    try { await api(`/organizations/${org.id}/documents`, { method: 'POST', body: fd }); setTitle(''); setFile(null); toast(t('Uploaded.')); reload(); }
    catch (x) { toast((x as Error).message, 'error'); } finally { setBusy(false); }
  }
  async function act(id: string, how: 'public' | 'private' | 'delete') {
    if (how === 'delete' && !confirm(t('Delete this document?'))) return;
    try { await api(`/organizations/${org.id}/documents/${id}`, how === 'delete' ? { method: 'DELETE' } : { method: 'PATCH', json: { isPublic: how === 'public' } }); reload(); }
    catch (x) { toast((x as Error).message, 'error'); }
  }
  return (
    <div className="panel stack">
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Documents')}</p>
      {!!org.documents.length && <div className="list">{org.documents.map((d) => (
        <div key={d.id} className="listrow">
          <button className="textbtn" onClick={() => download(d.id)}>{d.title}</button>
          <span className="row">{d.isPublic ? <button className="textbtn" onClick={() => act(d.id, 'private')}>{t('Make members only')}</button> : <button className="textbtn" onClick={() => act(d.id, 'public')}>{t('Make public')}</button>}
            <button className="textbtn danger" onClick={() => act(d.id, 'delete')}>{t('Delete')}</button></span>
        </div>))}</div>}
      <form className="stack" onSubmit={upload}>
        <div className="formgrid">
          <Field label={t('Title')}><input className="field" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={t('File')} hint={t('PDF, PNG, JPEG or WebP, up to 25 MB.')}><input className="field" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} /><span>{t('Show on the public organization page')}<small>{t('Otherwise only members and admins can open it.')}</small></span></label>
        <div className="btnrow"><button className="btn small" disabled={!file || busy}>{busy ? t('Uploading…') : t('Upload')}</button></div>
      </form>
    </div>
  );
}

function Hubs({ org, reload }: { org: OrgView; reload: Reload }) {
  const t = useT();
  const can = useCan();
  const toast = useToast();
  const [hubId, setHubId] = useState('');
  const { data: hubs } = useApi<Org[]>(org.kind === 'STARTUP' && can('pages.search') ? '/organizations?category=STARTUP_HUB' : null);
  async function run(fn: () => Promise<unknown>, done: string) { try { await fn(); toast(done); reload(); } catch (x) { toast((x as Error).message, 'error'); } }
  if (org.kind === 'STARTUP_HUB') return (
    <div className="panel">
      <p className="sectiontitle">{t('Member startups')}</p>
      {org.hubStartups.length ? <div className="list">{org.hubStartups.map((s) => (
        <div key={s.id} className="listrow"><Link href={`/organizations/${s.slug}`}>{s.name}</Link><span className="row">
          {!s.confirmedAt && <button className="btn small" onClick={() => run(() => api(`/organizations/${org.id}/hub-startups/${s.id}/confirm`, { method: 'POST' }), t('Confirmed. The startup is now verified.'))}>{t('Confirm')}</button>}
          <button className="textbtn danger" onClick={() => run(() => api(`/organizations/${org.id}/hubs/${s.id}`, { method: 'DELETE' }), t('Removed.'))}>{s.confirmedAt ? t('Remove') : t('Decline')}</button></span></div>))}</div>
        : <p className="small muted" style={{ margin: 0 }}>{t('No startups have asked yet.')}</p>}
    </div>
  );
  if (org.kind !== 'STARTUP') return null;
  return (
    <div className="panel stack">
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Startup hubs')}</p>
      <p className="small muted" style={{ margin: 0 }}>{t('A partner hub confirming your startup verifies it and adds 10 points to its trust score.')}</p>
      {!!org.hubs.length && <div className="list">{org.hubs.map((h) => (
        <div key={h.id} className="listrow"><span>{h.name} <span className="small muted">· {h.confirmedAt ? t('Confirmed') : t('Waiting for the hub')}</span></span>
          <button className="textbtn danger" onClick={() => run(() => api(`/organizations/${org.id}/hubs/${h.id}`, { method: 'DELETE' }), t('Removed.'))}>{t('Remove')}</button></div>))}</div>}
      {!!hubs?.length && <div className="row">
        <select className="field" value={hubId} onChange={(e) => setHubId(e.target.value)} aria-label={t('Startup hub')}><option value="">{t('Choose a hub')}</option>
          {hubs.filter((h) => !org.hubs.some((x) => x.id === h.id)).map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
        <button className="btn small" disabled={!hubId} onClick={() => run(() => api(`/organizations/${org.id}/hubs`, { method: 'POST', json: { hubId } }), t('Request sent to the hub.'))}>{t('Ask to confirm')}</button>
      </div>}
    </div>
  );
}

function Members({ org, reload }: { org: OrgView; reload: Reload }) {
  const t = useT();
  const toast = useToast();
  const f = useFormat();
  const { me, refresh } = useSession();
  const requests = org.members.filter((m) => m.status === 'REQUESTED');
  const members = org.members.filter((m) => m.status === 'ACTIVE');
  async function act(m: OrgMember, action: string, done: string) {
    try { await api(`/organizations/${org.id}/members/${m.id}/${action}`, { method: 'POST' }); toast(done); await refresh(); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <>
      <div className="panel">
        <p className="sectiontitle">{t('Requests to join ({n})', { n: requests.length })}</p>
        {requests.length ? <div className="list">{requests.map((m) => (
          <div key={m.id} className="listrow stackrow" style={{ display: 'block' }}>
            <div className="between"><Link href={`/people/${m.userId}`}><b>{m.name}</b></Link><span className="small muted">{m.requestedAt ? `${f.date(m.requestedAt)} ${f.time(m.requestedAt)}` : ''}</span></div>
            <p className="small" style={{ margin: '4px 0' }}>{m.title ?? m.headline ?? ''}</p>
            {m.message && <p className="small muted" style={{ margin: '4px 0' }}>“{m.message}”</p>}
            <div className="btnrow"><button className="btn small" onClick={() => act(m, 'approve', t('{name} is now a member.', { name: m.name }))}>{t('Approve')}</button>
              <button className="btn small secondary" onClick={() => act(m, 'decline', t('Declined.'))}>{t('Decline')}</button></div>
          </div>))}</div> : <p className="small muted">{t('No requests waiting.')}</p>}
      </div>
      <div className="panel">
        <p className="sectiontitle">{t('Members ({n})', { n: members.length })}</p>
        <div className="list">{members.map((m) => (
          <div key={m.id} className="listrow">
            <span><b>{m.name}</b><span className="small muted">{m.title ? ` · ${m.title}` : ''}{m.role === 'ADMIN' ? ` · ${t('Admin')}` : ''}</span></span>
            {m.userId !== me?.user?.id && <span className="row">
              {m.role === 'MEMBER' ? <button className="textbtn" onClick={() => act(m, 'make-admin', t('{name} is now an admin.', { name: m.name }))}>{t('Make admin')}</button>
                : <button className="textbtn" onClick={() => act(m, 'make-member', t('{name} is no longer an admin.', { name: m.name }))}>{t('Remove admin')}</button>}
              <button className="textbtn danger" onClick={() => act(m, 'remove', t('{name} was removed.', { name: m.name }))}>{t('Remove')}</button>
            </span>}
          </div>))}</div>
        <p className="small muted" style={{ marginBottom: 0 }}>{t('An organization always keeps at least one admin.')}</p>
      </div>
    </>
  );
}

function Manage() {
  const t = useT();
  const { slug } = useParams<{ slug: string }>();
  const { data: p, error, reload } = useApi<OrgView>(`/organizations/${slug}`);
  const toast = useToast();
  if (error) return <Empty>{error.message}</Empty>;
  if (!p) return <Loading />;
  if (!p.canManage) return <Empty>{t('Only this organization’s admins can manage it.')}</Empty>;
  return (
    <>
      <PageHead eyebrow={t('Manage organization')} title={p.name} actions={<Link className="btn small secondary" href={`/organizations/${p.slug}`}>{t('View page')}</Link>} />
      <div className="grid2">
        <div className="stack">
          <div className="panel">
            <p className="sectiontitle">{t('Profile')}</p>
            <OrgForm initial={p} submitLabel={t('Save changes')} onSubmit={async (v) => { await api(`/organizations/${p.id}`, { method: 'PATCH', json: v }); toast(t('Saved.')); reload(); }} />
          </div>
          <FactsForm org={p} reload={reload} />
          <Financials org={p} reload={reload} />
          <Research key={`r-${p.id}`} org={p} reload={reload} />
        </div>
        <div className="stack">
          <Documents org={p} reload={reload} />
          <Hubs org={p} reload={reload} />
          <Members org={p} reload={reload} />
        </div>
      </div>
    </>
  );
}

export default function Page() { const t = useT(); return <SignedIn what={t('this organization')}><Manage /></SignedIn>; }
