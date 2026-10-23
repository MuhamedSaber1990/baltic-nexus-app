'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtTime } from '@/lib/format';
import type { EventDetail } from '@/lib/events';
import { Empty, Loading, PageHead, SignedIn } from '@/components/ui';

interface Attendee { userId: string; name: string; email: string; status: string; checkedInAt: string | null }
type Result = { ok: boolean; text: string };

function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [err, setErr] = useState<string>();
  const handler = useRef(onCode);
  useEffect(() => { handler.current = onCode; }, [onCode]);
  useEffect(() => {
    if (!on || !video.current) return;
    let stopped = false;
    let scanner: { start: () => Promise<void>; stop: () => void; destroy: () => void } | undefined;
    let last = { code: '', at: 0 };
    import('qr-scanner').then(({ default: QrScanner }) => {
      if (stopped || !video.current) return;
      const s = new QrScanner(video.current, (r) => {
        const now = Date.now();
        if (r.data === last.code && now - last.at < 4000) return; // the same ticket held in front of the camera
        last = { code: r.data, at: now };
        handler.current(r.data);
      }, { returnDetailedScanResult: true, highlightScanRegion: true, preferredCamera: 'environment' });
      scanner = s;
      s.start().catch(() => setErr('The camera could not start. Allow camera access, or check people in from the list.'));
    });
    return () => { stopped = true; scanner?.stop(); scanner?.destroy(); };
  }, [on]);
  return (
    <div className="stack">
      <div style={{ background: 'var(--forest-deep)', borderRadius: 10, overflow: 'hidden', aspectRatio: '4 / 3', maxWidth: '100%', display: on ? 'block' : 'none' }}>
        <video ref={video} style={{ width: '100%', height: '100%', objectFit: 'cover' }} muted playsInline />
      </div>
      {err && <div className="notice bad">{err}</div>}
      <button className={`btn ${on ? 'secondary' : ''}`} onClick={() => { setErr(undefined); setOn(!on); }}>{on ? 'Stop camera' : 'Start scanning tickets'}</button>
    </div>
  );
}

function Checkin() {
  const { id } = useParams<{ id: string }>();
  const { data: e } = useApi<EventDetail>(`/events/${id}`);
  const { data: people, reload } = useApi<Attendee[]>(`/events/${id}/attendees`);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  if (!e || !people) return <Loading />;
  if (!e.isOrganizer) return <Empty>Only this event’s organizers can check people in.</Empty>;

  async function checkin(body: { code?: string; userId?: string }) {
    try {
      const r = await api<{ name: string; alreadyCheckedIn: boolean; at: string }>(`/events/${id}/checkin`, { method: 'POST', json: body });
      setResults((rs) => [{ ok: !r.alreadyCheckedIn, text: r.alreadyCheckedIn ? `${r.name} was already checked in at ${fmtTime(r.at)}` : `Welcome, ${r.name}` }, ...rs].slice(0, 6));
      reload();
    } catch (x) { setResults((rs) => [{ ok: false, text: (x as Error).message }, ...rs].slice(0, 6)); }
  }
  const registered = people.filter((p) => p.status === 'REGISTERED' || p.status === 'CHECKED_IN');
  const shown = registered.filter((p) => !q || `${p.name} ${p.email}`.toLowerCase().includes(q.toLowerCase()));
  const here = registered.filter((p) => p.status === 'CHECKED_IN').length;
  return (
    <>
      <PageHead eyebrow="Check-in" title={e.title} sub={`${here} of ${registered.length} checked in`} actions={<Link className="btn small secondary" href={`/events/${id}/manage`}>Back to manage</Link>} />
      <div className="grid2">
        <div className="panel stack">
          <Scanner onCode={(code) => checkin({ code })} />
          <div aria-live="polite" className="stack">{results.map((r, i) => <div key={i} className={`notice ${r.ok ? '' : 'bad'}`} style={{ opacity: i ? 0.6 : 1 }}>{r.text}</div>)}</div>
        </div>
        <div className="panel">
          <input id="checkin-q" className="field search" placeholder="Find by name or email" value={q} onChange={(x) => setQ(x.target.value)} aria-label="Find attendee" />
          <div className="list" style={{ marginTop: 10 }}>{shown.map((p) => (
            <div key={p.userId} className="listrow">
              <span><b>{p.name}</b><br /><span className="small muted">{p.email}</span></span>
              {p.status === 'CHECKED_IN' ? <span className="badge ok">Here {p.checkedInAt ? fmtTime(p.checkedInAt) : ''}</span>
                : <button className="btn small" onClick={() => checkin({ userId: p.userId })}>Check in</button>}
            </div>))}</div>
        </div>
      </div>
    </>
  );
}

export default function Page() { return <SignedIn what="check-in"><Checkin /></SignedIn>; }
