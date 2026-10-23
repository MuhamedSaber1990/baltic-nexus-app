'use client';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { label } from '@/lib/format';
import { useFormat, useT } from '@/lib/i18n';
import { AdminOnly } from '@/components/admin-only';
import { useToast } from '@/components/providers';
import { Empty, ErrorBox, Loading, PageHead, Status } from '@/components/ui';

interface Application {
  id: string; requestedType: string; status: string; organization: string | null; website: string | null; linkedinUrl: string | null; note: string | null;
  decisionNote: string | null; decidedAt: string | null; createdAt: string;
  user: { id: string; email: string; displayName: string; accountType: string; createdAt: string; profile: { headline: string | null; linkedinUrl: string | null; city: string | null } | null };
}

const TABS = ['PENDING', 'APPROVED', 'REJECTED'] as const;

function Row({ a, onDone }: { a: Application; onDone: () => void }) {
  const toast = useToast();
  const t = useT();
  const f = useFormat();
  const dt = (d: string) => `${f.date(d)} · ${f.time(d)}`;
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function decide(d: 'approve' | 'reject') {
    setBusy(true);
    try { await api(`/admin/applications/${a.id}/${d}`, { method: 'POST', json: { note: note || undefined } }); toast(d === 'approve' ? t('Approved. {name} was emailed.', { name: a.user.displayName }) : t('Rejected. The applicant was emailed.')); onDone(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  const links = [a.website && { href: a.website, text: t('Website') }, a.linkedinUrl && { href: a.linkedinUrl, text: t('Company LinkedIn') }, a.user.profile?.linkedinUrl && { href: a.user.profile.linkedinUrl, text: t('Personal LinkedIn') }]
    .filter(Boolean) as { href: string; text: string }[];
  return (
    <div className="listrow" style={{ display: 'block' }}>
      <div className="between">
        <div><b>{a.user.displayName}</b> <span className="small muted">· {a.user.email}</span></div>
        <span className="row"><span className="badge info">{t(label(a.requestedType))}</span><Status value={a.status} /></span>
      </div>
      <p className="small" style={{ margin: '6px 0' }}>
        {a.organization && <><b>{a.organization}</b> · </>}{a.user.profile?.headline ?? t('No headline')}{a.user.profile?.city ? ` · ${a.user.profile.city}` : ''}
      </p>
      {a.note && <p className="small" style={{ borderLeft: '2px solid var(--line)', paddingLeft: 10, margin: '6px 0' }}>“{a.note}”</p>}
      <p className="small muted" style={{ margin: '4px 0' }}>
        {t('Applied {date}', { date: dt(a.createdAt) })} · {t('account since {date}', { date: dt(a.user.createdAt) })}
        {links.map((l) => <span key={l.href}> · <a href={l.href} target="_blank" rel="noopener noreferrer">{l.text} ↗</a></span>)}
      </p>
      {a.status === 'PENDING' ? (
        <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
          <input id={`note-${a.id}`} className="field" style={{ flex: 1, minWidth: 200 }} placeholder={t('Note to the applicant (optional; sent by email)')} aria-label={t('Note to the applicant (optional; sent by email)')} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn small" disabled={busy} onClick={() => decide('approve')}>{t('Approve')}</button>
          <button className="btn small danger" disabled={busy} onClick={() => decide('reject')}>{t('Reject')}</button>
        </div>
      ) : a.decisionNote && <p className="small muted" style={{ margin: 0 }}>{t('Note:')} {a.decisionNote}</p>}
    </div>
  );
}

function Approvals() {
  const t = useT();
  const [tab, setTab] = useState<(typeof TABS)[number]>('PENDING');
  const { data, error, reload } = useApi<Application[]>(`/admin/applications?status=${tab}`);
  return (
    <div className="stack">
      <div className="row" role="tablist">
        {TABS.map((k) => <button key={k} role="tab" aria-selected={tab === k} className={`btn small ${tab === k ? '' : 'secondary'}`} onClick={() => setTab(k)}>{t(label(k))}</button>)}
      </div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : data.length ? <div className="panel list">{data.map((a) => <Row key={a.id} a={a} onDone={reload} />)}</div>
        : <Empty>{tab === 'PENDING' ? t('No applications are waiting.') : tab === 'APPROVED' ? t('No approved applications.') : t('No rejected applications.')}</Empty>}
      <p className="small muted">{t('Check the website and LinkedIn before approving. Approved Investors and Businesses can search and contact everyone; Startups and Entrepreneurs can post ideas and create events that you review.')}</p>
    </div>
  );
}

export default function Page() {
  const t = useT();
  return <><PageHead eyebrow={t('Admin')} title={t('Role approvals')} sub={t('People asking to be Investors, Businesses, Startups or Entrepreneurs.')} /><AdminOnly><Approvals /></AdminOnly></>;
}
