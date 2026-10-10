'use client';
import Link from 'next/link';
import { useCallback, useEffect } from 'react';
import { api, useApi } from '@/lib/api';
import { useLive, useSession } from '@/components/providers';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';
import { useFormat, useT } from '@/lib/i18n';

interface Note { id: string; type: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string }

function Notes() {
  const { refresh } = useSession();
  const t = useT();
  const f = useFormat();
  const { data, reload } = useApi<Note[]>('/notifications');
  useLive(['notification'], useCallback(() => reload(), [reload]));
  const unread = data?.some((n) => !n.readAt);
  useEffect(() => { if (unread) void api('/notifications/read-all', { method: 'POST' }).then(() => refresh()); }, [unread, refresh]);
  if (!data) return <Loading />;
  if (!data.length) return <Empty>{t('Nothing yet. Connection requests, accepted requests and event updates show up here.')}</Empty>;
  return (
    <div className="panel list">{data.map((n) => (
      <div key={n.id} className="listrow" style={{ display: 'block', fontWeight: n.readAt ? 400 : 600 }}>
        <div className="between">{n.link ? <Link href={n.link} style={{ color: 'inherit' }}>{n.title}</Link> : <span>{n.title}</span>}<span className="small muted">{f.date(n.createdAt)} · {f.time(n.createdAt)}</span></div>
        {n.body && <p className="small muted" style={{ margin: '4px 0 0' }}>“{n.body}”</p>}
      </div>))}</div>
  );
}

export default function Page() { const t = useT(); return <><PageHead eyebrow={t('Account')} title={t('Notifications')} /><SignedIn what="your notifications"><Notes /></SignedIn></>; }
