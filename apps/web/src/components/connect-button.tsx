'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useSession, useToast } from './providers';
import { MeetingForm } from './meeting-form';
import { useT } from '@/lib/i18n';

export interface ConnectionState { status: 'PENDING' | 'ACCEPTED' | null; direction: 'IN' | 'OUT' | null; id: string | null; conversationId: string | null; blocked: boolean }

/** Connect, see a pending request, accept one, or open the conversation. `eventId` says where the two met. */
export function ConnectButton({ userId, eventId, small, initial }: { userId: string; eventId?: string; small?: boolean; initial?: ConnectionState }) {
  const { me } = useSession();
  const toast = useToast();
  const t = useT();
  const [stale, setStale] = useState(!initial);
  const { data: fetched, reload } = useApi<ConnectionState>(stale && me?.user && me.user.id !== userId ? `/connections/with/${userId}` : null);
  const s = stale ? fetched : initial;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const cls = `btn ${small ? 'small' : ''}`;
  if (!s) return null;
  if (s.blocked) return <span className="small muted">{t('Blocked')}</span>;
  if (s.status === 'ACCEPTED') return <span className="row" style={{ flexWrap: 'wrap' }}>{s.conversationId ? <Link className={`${cls} secondary`} href={`/messages/${s.conversationId}`}>{t('Message')}</Link> : <span className="badge ok">{t('Connected')}</span>}{!small && <MeetingForm inviteeId={userId} name="them" />}</span>;
  if (s.status === 'PENDING' && s.direction === 'OUT') return <span className="badge">{t('Request sent')}</span>;

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try { await fn(); toast(done); setOpen(false); if (stale) reload(); else setStale(true); } catch (x) { toast((x as Error).message, 'error'); } finally { setBusy(false); }
  }
  if (s.status === 'PENDING' && s.direction === 'IN') {
    return <span className="row">
      <button className={cls} disabled={busy} onClick={() => run(() => api(`/connections/${s.id}/accept`, { method: 'POST' }), t('Connected. You can message each other now.'))}>{t('Accept')}</button>
      <button className={`${cls} secondary`} disabled={busy} onClick={() => run(() => api(`/connections/${s.id}/decline`, { method: 'POST' }), t('Declined.'))}>{t('Decline')}</button>
    </span>;
  }
  if (!open) return <button className={cls} onClick={() => setOpen(true)}>{t('Connect')}</button>;
  return (
    <div className="stack" style={{ minWidth: 'min(240px, 100%)' }}>
      <textarea id={`note-${userId}`} className="field" maxLength={500} placeholder={t('Add a short note: why you’d like to meet (optional)')} aria-label={t('Add a short note: why you’d like to meet (optional)')} value={note} onChange={(e) => setNote(e.target.value)} />
      <span className="row">
        <button className={cls} disabled={busy} onClick={() => run(() => api('/connections', { method: 'POST', json: { toUserId: userId, eventId, note: note || undefined } }), t('Request sent.'))}>{t('Send request')}</button>
        <button className="textbtn" onClick={() => setOpen(false)}>{t('Cancel')}</button>
      </span>
    </div>
  );
}
