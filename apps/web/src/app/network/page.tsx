'use client';
import Link from 'next/link';
import { useCallback } from 'react';
import { api, useApi } from '@/lib/api';
import { ROLE_NAMES } from '@/lib/directory';
import { useLive, useToast } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';
import { useFormat, useT } from '@/lib/i18n';

interface Conn { id: string; status: 'PENDING' | 'ACCEPTED'; direction: 'IN' | 'OUT'; origin: string; note: string | null; createdAt: string; person: { id: string; displayName: string; accountType: string; profile: { headline: string | null } | null } }
const ORIGIN: Record<string, string> = { EVENT: 'met at an event', SEARCH: 'from search', PAGE: 'via a Business Page', IDEA: 'via the Idea Panel' };

function Network() {
  const toast = useToast();
  const t = useT();
  const f = useFormat();
  const { data, reload } = useApi<Conn[]>('/connections');
  useLive(['connection', 'notification'], useCallback(() => reload(), [reload]));
  if (!data) return <Loading />;
  async function act(c: Conn, what: 'accept' | 'decline' | 'withdraw') {
    try { await api(`/connections/${c.id}/${what}`, { method: 'POST' }); toast(what === 'accept' ? t('Connected.') : t('Done.')); reload(); } catch (e) { toast((e as Error).message, 'error'); }
  }
  const incoming = data.filter((c) => c.status === 'PENDING' && c.direction === 'IN');
  const outgoing = data.filter((c) => c.status === 'PENDING' && c.direction === 'OUT');
  const connected = data.filter((c) => c.status === 'ACCEPTED');
  const who = (c: Conn) => <Link href={`/people/${c.person.id}`} style={{ color: 'inherit' }}><b>{c.person.displayName}</b></Link>;
  const sub = (c: Conn) => <span className="small muted"> · {t(ROLE_NAMES[c.person.accountType] ?? '')}{c.person.profile?.headline ? ` · ${c.person.profile.headline}` : ''}</span>;
  return (
    <div className="grid2">
      <div className="stack">
        <div className="panel"><p className="sectiontitle">{t('Requests for you ({n})', { n: incoming.length })}</p>
          {incoming.length ? <div className="list">{incoming.map((c) => (
            <div key={c.id} className="listrow" style={{ display: 'block' }}>
              <div>{who(c)}{sub(c)}</div>
              <p className="small muted" style={{ margin: '4px 0' }}>{ORIGIN[c.origin] ? t(ORIGIN[c.origin]!) : ''} · {f.date(c.createdAt)} · {f.time(c.createdAt)}</p>
              {c.note && <p className="small" style={{ margin: '4px 0' }}>“{c.note}”</p>}
              <div className="btnrow"><button className="btn small" onClick={() => act(c, 'accept')}>{t('Accept')}</button><button className="btn small secondary" onClick={() => act(c, 'decline')}>{t('Decline')}</button></div>
            </div>))}</div> : <p className="small muted">{t('No requests waiting.')}</p>}
        </div>
        <div className="panel"><p className="sectiontitle">{t('Sent ({n})', { n: outgoing.length })}</p>
          {outgoing.length ? <div className="list">{outgoing.map((c) => (
            <div key={c.id} className="listrow"><span>{who(c)}{sub(c)}</span><button className="textbtn" onClick={() => act(c, 'withdraw')}>{t('Withdraw')}</button></div>))}</div>
            : <p className="small muted">{t('Requests you send appear here until they are answered.')}</p>}
        </div>
      </div>
      <div className="panel"><p className="sectiontitle">{t('Connections ({n})', { n: connected.length })}</p>
        {connected.length ? <div className="list">{connected.map((c) => (
          <div key={c.id} className="listrow"><span>{who(c)}{sub(c)}</span><Link className="btn small secondary" href={`/messages?with=${c.person.id}`}>{t('Message')}</Link></div>))}</div>
          : <Empty>{t('Connect with people on the guest lists of events you attend.')}</Empty>}
      </div>
    </div>
  );
}

export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Network')} title={t('Connections')} sub={t('Accepted connections can message each other and schedule meetings.')} /><SignedIn what="your connections"><Network /></SignedIn></>; }
