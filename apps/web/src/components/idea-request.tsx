'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useToast } from './providers';
import { Field, Status } from './ui';

/** "Request details": ask the author to share more and to connect, or show the state of an earlier request. */
export function IdeaRequest({ ideaId, myRequest, canRequest, token, onDone }: { ideaId: string; myRequest: { id: string; status: string } | null; canRequest: boolean; token?: string; onDone: () => void }) {
  const t = useT();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (myRequest && (myRequest.status === 'PENDING' || myRequest.status === 'ACCEPTED')) {
    return <div className="stack"><span className="row"><Status value={myRequest.status === 'ACCEPTED' ? 'CONFIRMED' : 'PENDING'} text={myRequest.status === 'ACCEPTED' ? t('Accepted') : t('Request sent')} />
      {myRequest.status === 'ACCEPTED' && <Link className="btn small" href={`/ideas/requests/${myRequest.id}`}>{t('See shared details')}</Link>}</span></div>;
  }
  if (!canRequest) return <p className="small muted">{t('Requests for details are for approved Investors and Businesses.')}</p>;
  async function send() {
    setBusy(true);
    try { await api(`/ideas/${ideaId}/request`, { method: 'POST', json: { note: note || undefined, token, withConnection: true } }); toast(t('Request sent. The author stays anonymous unless they accept.')); onDone(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  return (
    <div className="stack">
      {myRequest && <p className="small muted" style={{ margin: 0 }}>{t('Your last request was {status}. You can ask again.', { status: t(myRequest.status.toLowerCase().replace(/_/g, ' ')) })}</p>}
      <p className="small muted" style={{ margin: 0 }}>{t('The author sees who you are. If they accept, they choose which locked sections and details to share, and you become connected.')}</p>
      <Field label={t('Note to the author (optional)')} hint={t('Who you are and why it fits. You can send 3 requests a day.')}><textarea id="idea-note" className="field" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <button className="btn" disabled={busy} onClick={send}>{t('Request details')}</button>
    </div>
  );
}
