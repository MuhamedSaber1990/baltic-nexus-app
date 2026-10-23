'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { eur, FACT_FIELDS, FACT_NAMES, FLAG_NAMES, ORG_CATEGORIES, REVENUE_BUCKETS, ROLE_NAMES, SOURCE_NAMES, STATUS_NAMES, type FactValue, type OrgView } from '@/lib/directory';
import { useCan, useSession, useToast } from '@/components/providers';
import { Empty, Field, Loading, PageHead, SignedIn, Status } from '@/components/ui';
import { TrustBadge } from '@/components/trust-badge';
import { TrustBreakdown } from '@/components/trust-breakdown';
import { VerifiedBadge } from '@/components/verified-badge';
import { OrgRevenueChart } from '@/components/org-revenue-chart';
import { useOrgDownload } from '@/components/org-download';

function Join({ org, onDone }: { org: OrgView; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const { me } = useSession();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  if (!me?.user?.onboarded) return <p className="small muted">{t('Finish setting up your account to link your profile to this organization.')}</p>;
  const claim = !!org.unclaimed;
  if (!open) return claim ? (
    <div className="stack" style={{ gap: 8 }}>
      <p className="small" style={{ margin: 0 }}>{t('Nobody manages this page yet. If you represent {name}, claim it: a Baltic Nexus admin checks and confirms it.', { name: org.name })}</p>
      <div><button className="btn small" onClick={() => setOpen(true)}>{t('Claim this page')}</button></div>
    </div>) : <button className="btn small" onClick={() => setOpen(true)}>{t('I work here')}</button>;
  async function send() {
    try {
      await api(`/organizations/${org.id}/${claim ? 'claim' : 'join'}`, { method: 'POST', json: { title: title || undefined, message: message || undefined } });
      toast(claim ? t('Claim sent. A Baltic Nexus admin will confirm it.') : t('Request sent to the organization’s admins.')); onDone();
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="stack">
      <Field label={t('Your job title')}><input id="join-title" className="field" maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label={t('Message to the admins (optional)')}><textarea id="join-message" className="field" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} /></Field>
      <div className="btnrow"><button className="btn small" onClick={send}>{t('Send request')}</button><button className="textbtn" onClick={() => setOpen(false)}>{t('Cancel')}</button></div>
    </div>
  );
}

function Contact({ org }: { org: OrgView }) {
  const t = useT();
  const can = useCan();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  if (org.myMembership?.status === 'ACTIVE' || !(can('connect.viaPage') || can('connect.anyone'))) return null;
  if (sent) return <div className="panel"><p className="small" style={{ margin: 0 }}>{t('Request sent to the organization’s admin.')}</p></div>;
  async function send() {
    try { await api('/connections', { method: 'POST', json: { pageId: org.id, note: note || undefined } }); setSent(true); toast(t('Request sent.')); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="panel stack">
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Contact {name}', { name: org.name })}</p>
      <textarea id="org-contact-note" className="field" maxLength={500} placeholder={t('What would you like to discuss?')} aria-label={t('What would you like to discuss?')} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn small" style={{ justifySelf: 'start' }} onClick={send}>{t('Send a connection request')}</button>
    </div>
  );
}

function factText(field: string, v: FactValue, t: (s: string) => string, date: (d: string) => string) {
  if (field === 'foundedAt') return date(v.value);
  if (field === 'status') return t(STATUS_NAMES[v.value] ?? v.value);
  if (field === 'flags') return v.value ? v.value.split(',').map((f) => t(FLAG_NAMES[f] ?? f)).join(', ') : t('None');
  return v.value;
}

function Facts({ org }: { org: OrgView }) {
  const t = useT();
  const f = useFormat();
  const download = useOrgDownload(org.id);
  const day = (d: string) => f.date(d, { day: 'numeric', month: 'short', year: 'numeric' });
  const rows = [...FACT_FIELDS, 'status', 'flags'].filter((k) => org.facts[k]);
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Registry facts')}</p>
      {rows.length ? <div className="tablewrap"><table className="table"><thead><tr><th>{t('Fact')}</th><th>{t('Value')}</th><th>{t('Source')}</th></tr></thead><tbody>
        {rows.map((k) => { const v = org.facts[k]; return (
          <tr key={k}><td>{t(FACT_NAMES[k] ?? k)}</td><td><b>{factText(k, v, t, day)}</b></td>
            <td className="factsrc">{v.sourceUrl ? <a href={v.sourceUrl} target="_blank" rel="noopener noreferrer">{t(SOURCE_NAMES[v.source] ?? v.source)} ↗</a> : t(SOURCE_NAMES[v.source] ?? v.source)}
              {v.proofDocumentId && <> · <button className="textbtn" onClick={() => download(v.proofDocumentId!)}>{t('proof')}</button></>}<br />{day(v.observedAt)}</td></tr>); })}
      </tbody></table></div> : <p className="small muted" style={{ margin: 0 }}>{t('No registry facts yet. Admins check them against the Registry Centre and Rekvizitai.')}</p>}
    </div>
  );
}

function Revenue({ org }: { org: OrgView }) {
  const t = useT();
  const f = useFormat();
  const download = useOrgDownload(org.id);
  if (!org.financials.length) return null;
  const money = (n: number | null) => (n == null ? '—' : eur(n, f.number));
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Revenue history')}</p>
      <OrgRevenueChart rows={org.financials} />
      <p className="small muted">{t('Bars: revenue. Dots: net profit.')}</p>
      <div className="tablewrap"><table className="table"><thead><tr><th>{t('Year')}</th><th>{t('Revenue')}</th><th>{t('Net profit')}</th><th>{t('Employees')}</th><th>{t('Source')}</th></tr></thead><tbody>
        {[...org.financials].reverse().map((r) => (
          <tr key={r.year}><td>{r.year}</td><td>{money(r.revenueEur)}</td><td>{money(r.profitEur)}</td><td>{r.employees ?? '—'}</td>
            <td className="factsrc">{r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer">{t(SOURCE_NAMES[r.source] ?? r.source)} ↗</a> : t(SOURCE_NAMES[r.source] ?? r.source)}
              {r.proofDocumentId && <> · <button className="textbtn" onClick={() => download(r.proofDocumentId!)}>{t('proof')}</button></>}</td></tr>))}
      </tbody></table></div>
    </div>
  );
}

function Research({ org }: { org: OrgView }) {
  const t = useT();
  const parts = [[t('Market'), org.marketResearch], [t('Competitors'), org.competitors], [t('Traction'), org.traction]].filter(([, v]) => v) as [string, string][];
  if (!parts.length) return null;
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Market research')}</p>
      <div className="stack">{parts.map(([h, v]) => <div key={h}><b>{h}</b><p className="cvtext">{v}</p></div>)}</div>
    </div>
  );
}

function Documents({ org }: { org: OrgView }) {
  const t = useT();
  const f = useFormat();
  const download = useOrgDownload(org.id);
  if (!org.documents.length) return null;
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Documents')}</p>
      <div className="list">{org.documents.map((d) => (
        <div key={d.id} className="listrow">
          <span><button className="textbtn" onClick={() => download(d.id)}>{d.title}</button><span className="small muted"> · {f.number(Math.max(1, Math.round(d.sizeBytes / 1024)))} KB</span></span>
          {!d.isPublic && <span className="badge">{t('Members only')}</span>}
        </div>))}</div>
    </div>
  );
}

function Events({ org }: { org: OrgView }) {
  const t = useT();
  const f = useFormat();
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Events')}</p>
      {!org.events.visible ? <p className="small muted" style={{ margin: 0 }}>{t('This organization shares which events its people attend only with some roles.')}</p>
        : org.events.items.length ? <div className="list">{org.events.items.map((e) => (
          <Link key={e.id} href={`/events/${e.id}`} className="listrow stackrow" style={{ display: 'block', color: 'inherit', textDecoration: 'none' }}>
            <div className="between"><b>{e.title}</b><span className="small muted">{f.date(e.startsAt)}</span></div>
            <span className="small muted">{[e.city, e.organizer && t('Organizer'), e.people.length && t('{n} of its people attend', { n: e.people.length })].filter(Boolean).join(' · ')}</span>
          </Link>))}</div> : <p className="small muted" style={{ margin: 0 }}>{t('No upcoming events.')}</p>}
    </div>
  );
}

function View() {
  const t = useT();
  const { slug } = useParams<{ slug: string }>();
  const { data: p, error, reload } = useApi<OrgView>(`/organizations/${slug}`);
  const toast = useToast();
  const { refresh } = useSession();
  if (error) return <Empty>{error.message}</Empty>;
  if (!p) return <Loading />;
  const members = p.members.filter((m) => m.status === 'ACTIVE');
  const hubs = p.kind === 'STARTUP_HUB' ? p.hubStartups.filter((h) => h.confirmedAt) : p.hubs.filter((h) => h.confirmedAt);
  async function leave() {
    try { await api(`/organizations/${p!.id}/leave`, { method: 'POST' }); toast(t('Done.')); await refresh(); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <>
      <PageHead eyebrow={t(ORG_CATEGORIES[p.kind] ?? p.kind)} title={p.name} sub={[p.legalName && p.legalName !== p.name ? p.legalName : null, p.industry, p.city, p.country].filter(Boolean).join(' · ')}
        actions={<>{p.unclaimed && <span className="badge unclaimed" title={t('Created from an event listing. The organization can claim it.')}>{t('Not claimed yet')}</span>}{p.verifiedAt && <VerifiedBadge kind="organization" />}<TrustBadge tier={p.trustTier} score={p.trustScore} />{p.status !== 'ACTIVE' && <Status value="PAUSED" text={t('Suspended')} />}
          {p.canManage && <Link className="btn small secondary" href={`/organizations/${p.slug}/manage`}>{t('Manage')}</Link>}</>} />
      <div className="grid2">
        <div className="stack">
          <div className="panel">
            <p className="sectiontitle">{t('About')}</p>
            {p.description ? <p className="cvtext">{p.description}</p> : <p className="small muted" style={{ margin: 0 }}>{t('No description yet.')}</p>}
            <div className="list" style={{ marginTop: 12 }}>
              {p.website && <div className="listrow"><span>{t('Website')}</span><a href={p.website} target="_blank" rel="noopener noreferrer">{p.website.replace(/^https?:\/\//, '')} ↗</a></div>}
              {p.sizeBucket && !p.employees && <div className="listrow"><span>{t('Employees')}</span><span>{p.sizeBucket}</span></div>}
              {p.revenueBucket && !p.financials.length && <div className="listrow"><span>{t('Yearly revenue')}</span><span>{t(REVENUE_BUCKETS[p.revenueBucket] ?? p.revenueBucket)}</span></div>}
            </div>
          </div>
          <Facts org={p} />
          <Revenue org={p} />
          <Research org={p} />
          <Documents org={p} />
        </div>
        <div className="stack">
          <TrustBreakdown slug={p.slug} />
          <div className="panel">
            <p className="sectiontitle">{t('People on Baltic Nexus ({n})', { n: members.length })}</p>
            <div className="list">{members.map((m) => (
              <Link key={m.id} href={`/people/${m.userId}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}>
                <span><b>{m.name}</b> {m.verifiedInvestor && <VerifiedBadge compact />}<span className="small muted">{m.title ? ` · ${m.title}` : ''}{m.headline && !m.title ? ` · ${m.headline}` : ''}</span></span>
                <span className="small muted">{m.role === 'ADMIN' ? t('Admin') : t(ROLE_NAMES[m.accountType] ?? m.accountType)}</span>
              </Link>))}</div>
          </div>
          {!!hubs.length && <div className="panel">
            <p className="sectiontitle">{p.kind === 'STARTUP_HUB' ? t('Member startups') : t('Startup hubs')}</p>
            <div className="list">{hubs.map((h) => <Link key={h.id} href={`/organizations/${h.slug}`} className="listrow" style={{ color: 'inherit', textDecoration: 'none' }}><span>{h.name}</span>{h.trustTier && <TrustBadge tier={h.trustTier} showScore={false} />}</Link>)}</div>
          </div>}
          <Events org={p} />
          <Contact org={p} />
          <div className="panel">
            {p.myMembership?.status === 'ACTIVE' ? <div className="between"><span className="small">{t('Your profile is linked to this organization.')}</span><button className="textbtn danger" onClick={leave}>{t('Leave')}</button></div>
              : p.myMembership?.status === 'REQUESTED' ? <div className="between"><span className="small">{p.unclaimed ? t('Your claim is waiting for a Baltic Nexus admin.') : t('Your request is waiting for the organization’s admins.')}</span><button className="textbtn" onClick={leave}>{t('Withdraw')}</button></div>
              : <Join org={p} onDone={reload} />}
          </div>
        </div>
      </div>
    </>
  );
}

export default function Page() { const t = useT(); return <SignedIn what={t('this organization')}><View /></SignedIn>; }
