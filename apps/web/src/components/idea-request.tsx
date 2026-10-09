'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useToast } from './providers';
import { Field, Status } from './ui';

/** Ask an idea's author for contact, or show the state of an earlier request. */
export function IdeaRequest({ ideaId, myRequest, canRequest, token, onDone }: { ideaId: string; myRequest: { id: string; status: string } | null; canRequest: boolean; token?: string; onDone: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (myRequest && (myRequest.status === 'PENDING' || myRequest.status === 'ACCEPTED')) {
    return <div className="stack"><span className="row"><Status value={myRequest.status === 'ACCEPTED' ? 'CONFIRMED' : 'PENDING'} text={myRequest.status === 'ACCEPTED' ? 'Accepted' : 'Request sent'} />
      {myRequest.status === 'ACCEPTED' && <Link className="btn small" href={`/ideas/requests/${myRequest.id}`}>See shared details</Link>}</span></div>;
  }
  if (!canRequest) return <p className="small muted">Contact requests are for approved Investors and Businesses.</p>;
  async function send() {
    setBusy(true);
    try { await api(`/ideas/${ideaId}/request`, { method: 'POST', json: { note: note || undefined, token } }); toast('Request sent. The author stays anonymous unless they accept.'); onDone(); }
    catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  return (
    <div className="stack">
      {myRequest && <p className="small muted" style={{ margin: 0 }}>Your last request was {myRequest.status.toLowerCase().replace(/_/g, ' ')}. You can ask again.</p>}
      <Field label="Note to the author (optional)" hint="Who you are and why it fits. You can send 3 requests a day."><textarea id="idea-note" className="field" maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <button className="btn" disabled={busy} onClick={send}>Request contact</button>
    </div>
  );
}
