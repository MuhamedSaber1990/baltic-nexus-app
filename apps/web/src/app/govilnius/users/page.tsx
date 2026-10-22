'use client';
import { useState, type FormEvent } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useT } from '@/lib/i18n';
import { GOV_LEVELS, auditText, levelLabel, type AuditRow, type GovLevel, type Institution, type RoleRow, type StaffRow } from '@/lib/govdata';
import { useSession, useToast } from '@/components/providers';
import { Empty, ErrorBox, Field, Loading, PageHead } from '@/components/ui';
import { GovOnly, GovSample } from '@/components/gov-ui';

function Matrix({ mine }: { mine?: string }) {
  const t = useT();
  const { data } = useApi<{ levels: RoleRow[] }>('/govilnius/roles');
  const cell = (v: string) => v === 'yes' ? <span className="badge ok">✓</span> : v === 'partial' ? <span className="badge warn">{t('Partly')}</span> : <span className="muted">—</span>;
  return (
    <div className="panel">
      <p className="sectiontitle">{t('What each level can do')}</p>
      {!data ? <Loading /> : (
        <div className="tablewrap"><table className="table">
          <thead><tr><th>{t('Level')}</th><th>{t('View')}</th><th>{t('Edit')}</th><th>{t('Approve')}</th><th>{t('Administer')}</th></tr></thead>
          <tbody>{data.levels.map((r) => (
            <tr key={r.level}>
              <td><b>{levelLabel(t, r.level)}</b>{r.level === mine && <> <span className="badge info">{t('You')}</span></>}</td>
              <td>{cell(r.view)}</td><td>{cell(r.edit)}</td><td>{cell(r.approve)}</td><td>{cell(r.admin)}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      <p className="small muted" style={{ marginBottom: 0 }}>{t('Partner institutions and regional agencies see only visits their institution takes part in.')}</p>
    </div>
  );
}

function Staff({ institutions, canGrantLead }: { institutions: Institution[]; canGrantLead: boolean }) {
  const t = useT();
  const toast = useToast();
  const { me } = useSession();
  const { data, error, reload } = useApi<StaffRow[]>('/govilnius/users');
  const [f, setF] = useState({ email: '', level: 'MEMBER' as GovLevel, orgId: '' });
  const levels = GOV_LEVELS.filter((l) => canGrantLead || l !== 'LEAD');
  async function call(fn: () => Promise<unknown>, done: string) {
    try { await fn(); toast(done); reload(); return true; } catch (x) { toast((x as Error).message, 'error'); return false; }
  }
  async function grant(e: FormEvent) {
    e.preventDefault();
    if (await call(() => api('/govilnius/users', { method: 'POST', json: f }), t('Access granted.'))) setF({ email: '', level: 'MEMBER', orgId: '' });
  }
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Staff and partners')}</p>
      <ErrorBox error={error} />
      {!data ? <Loading /> : !data.length ? <Empty>{t('Nobody has a level yet.')}</Empty> : (
        <div className="list">{data.map((s) => {
          const self = s.userId === me?.user?.id;
          const locked = self || (s.level === 'LEAD' && !canGrantLead);
          return (
            <div key={s.userId} className="listrow">
              <span><b>{s.name}</b>{self && <> <span className="badge info">{t('You')}</span></>}<div className="small muted">{s.email} · {s.institution.name}</div></span>
              <span className="row">
                <select className="field" style={{ width: 'auto' }} aria-label={t('Level')} value={s.level} disabled={locked}
                  onChange={(e) => call(() => api(`/govilnius/users/${s.userId}`, { method: 'PATCH', json: { level: e.target.value } }), t('Level changed.'))}>
                  {(locked ? GOV_LEVELS : levels).map((l) => <option key={l} value={l}>{levelLabel(t, l)}</option>)}
                </select>
                <select className="field" style={{ width: 'auto' }} aria-label={t('Institution')} value={s.institution.id} disabled={locked}
                  onChange={(e) => call(() => api(`/govilnius/users/${s.userId}`, { method: 'PATCH', json: { orgId: e.target.value } }), t('Institution changed.'))}>
                  {institutions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
                {!locked && <button type="button" className="textbtn danger" onClick={() => { if (confirm(t('Remove access for {name}?', { name: s.name }))) void call(() => api(`/govilnius/users/${s.userId}`, { method: 'DELETE' }), t('Access removed.')); }}>{t('Remove')}</button>}
              </span>
            </div>
          );
        })}</div>
      )}
      <form className="govsub" onSubmit={grant}>
        <p className="sectiontitle">{t('Give someone access')}</p>
        <div className="formgrid">
          <Field label={t('Email of their Baltic Nexus account')}><input className="field" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label={t('Level')}><select className="field" value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as GovLevel })}>{levels.map((l) => <option key={l} value={l}>{levelLabel(t, l)}</option>)}</select></Field>
        </div>
        <Field label={t('Institution')}><select className="field" required value={f.orgId} onChange={(e) => setF({ ...f, orgId: e.target.value })}>
          <option value="">{t('Choose…')}</option>{institutions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <div className="btnrow"><button className="btn small">{t('Grant access')}</button></div>
      </form>
    </div>
  );
}

function Institutions({ list, reload }: { list: Institution[]; reload: () => void }) {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({ name: '', city: '' });
  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/govilnius/institutions', { method: 'POST', json: { name: f.name, ...(f.city ? { city: f.city } : {}) } });
      toast(t('Institution added.')); setF({ name: '', city: '' }); reload();
    } catch (x) { toast((x as Error).message, 'error'); }
  }
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Institutions')}</p>
      {list.length ? <div className="list">{list.map((o) => (
        <div key={o.id} className="listrow"><span>{o.name} <GovSample show={o.isSample} />{o.city && <span className="small muted"> · {o.city}</span>}</span>
          <span className="small muted">{t('{n} people', { n: o._count.govStaff })}</span></div>))}</div> : <Empty>{t('No institutions yet.')}</Empty>}
      <form className="govinline" onSubmit={add}>
        <input className="field" required minLength={2} maxLength={160} placeholder={t('Institution name')} aria-label={t('Institution name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className="field" maxLength={80} placeholder={t('City')} aria-label={t('City')} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
        <button className="btn small">{t('Add institution')}</button>
      </form>
    </div>
  );
}

function Audit() {
  const t = useT();
  const f = useFormat();
  const { data } = useApi<AuditRow[]>('/govilnius/audit');
  return (
    <div className="panel">
      <p className="sectiontitle">{t('Audit log')}</p>
      {!data ? <Loading /> : !data.length ? <Empty>{t('Nothing recorded yet.')}</Empty> : (
        <div className="list">{data.map((a) => (
          <div key={a.id} className="listrow">
            <span><b>{a.actor ?? t('Someone')}</b> {auditText(t, a)}</span>
            <span className="small muted">{f.date(a.createdAt, { day: 'numeric', month: 'short' })} {f.time(a.createdAt)}</span>
          </div>))}</div>
      )}
    </div>
  );
}

function Users() {
  const { me } = useSession();
  const { data: institutions, error, reload } = useApi<Institution[]>('/govilnius/institutions');
  const canGrantLead = me?.user?.platformRole === 'ADMIN' || me?.gov?.level === 'LEAD';
  if (error && !institutions) return <ErrorBox error={error} />;
  if (!institutions) return <Loading />;
  return (
    <div className="stack">
      <Matrix mine={me?.gov?.level} />
      <Staff institutions={institutions} canGrantLead={canGrantLead} />
      <div className="grid2 wide">
        <Audit />
        <Institutions list={institutions} reload={reload} />
      </div>
    </div>
  );
}

export default function Page() {
  const t = useT();
  return (
    <>
      <PageHead eyebrow={t('Visit team')} title={t('Users and access')} sub={t('Who can see and change visits, for which institution, and what they did.')} />
      <GovOnly need="users.manage"><Users /></GovOnly>
    </>
  );
}
