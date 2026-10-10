'use client';
import { useEffect, useState } from 'react';
import { useApi } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { SECTOR_LABEL, type VisitDetail, type VisitMeta } from '@/lib/visits';
import { useGovCan } from './providers';
import { VisitAgenda } from './visit-agenda';
import { VisitApprovals, VisitCosts, VisitDocuments, VisitEmails, VisitPeople, VisitStatusTab, VisitTasks } from './visit-tabs';
import { DateRange, VisitStatus } from './visit-ui';
import { ErrorBox, Loading } from './ui';

type Tab = 'agenda' | 'people' | 'approvals' | 'emails' | 'tasks' | 'documents' | 'status' | 'costs';

/** A visit in a panel that slides over the list, with one tab per part of the work. */
export function VisitPanel({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const t = useT();
  const govCan = useGovCan();
  const { data: v, error, reload } = useApi<VisitDetail>(`/govilnius/visits/${id}`);
  const { data: meta } = useApi<VisitMeta>('/govilnius/meta');
  const [tab, setTab] = useState<Tab>('agenda');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const refresh = () => { reload(); onChanged(); };
  const tabs: { key: Tab; label: string; show: boolean }[] = [
    { key: 'agenda', label: t('Agenda'), show: true },
    { key: 'people', label: t('People'), show: true },
    { key: 'approvals', label: t('Approvals'), show: true },
    { key: 'emails', label: t('Emails'), show: !!v?.viewer.internal && govCan('emails.send') },
    { key: 'tasks', label: t('Tasks'), show: !!v?.viewer.internal },
    { key: 'documents', label: t('Documents'), show: !!v?.viewer.documents },
    { key: 'status', label: t('Status'), show: true },
    { key: 'costs', label: t('Costs'), show: !!v?.viewer.internal },
  ];
  const visible = tabs.filter((x) => x.show);
  const active = visible.some((x) => x.key === tab) ? tab : 'agenda';
  const pendingProposals = v?.proposals.filter((p) => p.status === 'PENDING').length ?? 0;
  return (
    <div className="visit-overlay" role="dialog" aria-modal="true" aria-label={v?.company ?? t('Visit')}>
      <button type="button" className="visit-scrim" aria-label={t('Close')} onClick={onClose} />
      <aside className="visit-panel">
        <header className="visit-panelhead">
          <div className="between">
            <div className="eyebrow">{v ? `${t(SECTOR_LABEL[v.sector] ?? v.sector)} · ${v.refNo}${v.rfi ? ` · ${v.rfi.refNo}` : ''}` : ' '}</div>
            <button type="button" className="visit-close" onClick={onClose} aria-label={t('Close')}>×</button>
          </div>
          <h2>{v?.company ?? '…'}</h2>
          {v && <div className="row small"><VisitStatus status={v.status} /><DateRange start={v.startDate} end={v.endDate} />{v.location && <span className="muted">· {v.location}</span>}
            {v.shared && <span className="badge ok">{t('Shared')}</span>}</div>}
          <nav className="visit-tabs" role="tablist">
            {visible.map((x) => (
              <button key={x.key} type="button" role="tab" aria-selected={active === x.key} className={`tab ${active === x.key ? 'active' : ''}`} onClick={() => setTab(x.key)}>
                {x.label}{x.key === 'agenda' && pendingProposals > 0 && <span className="hdr-badge">{pendingProposals}</span>}
              </button>
            ))}
          </nav>
        </header>
        <div className="visit-panelbody">
          <ErrorBox error={error} />
          {!v ? (!error && <Loading />) : (
            <>
              {active === 'agenda' && <VisitAgenda v={v} reload={refresh} />}
              {active === 'people' && <VisitPeople v={v} meta={meta} reload={refresh} />}
              {active === 'approvals' && <VisitApprovals v={v} meta={meta} reload={refresh} />}
              {active === 'emails' && <VisitEmails v={v} meta={meta} reload={refresh} />}
              {active === 'tasks' && <VisitTasks v={v} meta={meta} reload={refresh} />}
              {active === 'documents' && <VisitDocuments v={v} meta={meta} reload={refresh} />}
              {active === 'status' && <VisitStatusTab v={v} meta={meta} reload={refresh} />}
              {active === 'costs' && <VisitCosts v={v} meta={meta} reload={refresh} />}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
