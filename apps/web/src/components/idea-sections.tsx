'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { DOCUMENT_KINDS, SECTION_KINDS, SECTION_LABELS, type IdeaSection } from '@/lib/ideas';
import { useT } from '@/lib/i18n';
import { useToast } from './providers';

/** Sections as the viewer may see them: open sections in full, locked ones only by name. */
export function IdeaSectionsView({ ideaId, sections, token, author }: { ideaId: string; sections: IdeaSection[]; token?: string; author?: boolean }) {
  const t = useT();
  const toast = useToast();
  if (!sections.length) return null;
  async function download(kind: string) {
    try { window.location.assign((await api<{ url: string }>(`/ideas/${ideaId}/sections/${kind}/document${token ? `?token=${encodeURIComponent(token)}` : ''}`)).url); }
    catch (e) { toast((e as Error).message, 'error'); }
  }
  return (
    <div className="panel stack ideasections">
      <p className="sectiontitle" style={{ margin: 0 }}>{t('Details')}</p>
      {sections.map((s) => (
        <div key={s.kind} className={`ideasection ${s.visible ? '' : 'locked'}`}>
          <div className="between">
            <b>{t(SECTION_LABELS[s.kind] ?? s.kind)}</b>
            {s.locked && <span className="badge">{s.visible && !author ? t('Unlocked for you') : t('Locked')}</span>}
          </div>
          {!s.visible ? <p className="small muted" style={{ margin: 0 }}>{t('The author shares this section after accepting a request for details.')}</p> : <>
            {s.body && <p style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{s.body}</p>}
            {s.url && <p style={{ margin: '6px 0 0' }}><a href={s.url} target="_blank" rel="noreferrer noopener">{t('Watch the pitch video')} ↗</a></p>}
            {s.document && <button className="btn small secondary" style={{ marginTop: 8 }} onClick={() => download(s.kind)}>{t('Download {name}', { name: s.document.name ?? 'PDF' })}</button>}
          </>}
        </div>))}
    </div>
  );
}

/** The author's editor: one block per section with its own lock. */
export function IdeaSectionsEditor({ ideaId, sections, onChange }: { ideaId: string; sections: IdeaSection[]; onChange: () => void }) {
  const t = useT();
  return (
    <div className="panel stack">
      <div>
        <p className="sectiontitle" style={{ margin: 0 }}>{t('Sections')}</p>
        <p className="small muted" style={{ margin: '4px 0 0' }}>{t('Locked sections show only their title to Investors and Businesses. You unlock them per person when you accept a request. Unlocked sections are shown with the anonymous card, so keep them free of names.')}</p>
      </div>
      {SECTION_KINDS.map((k) => <SectionBlock key={k} ideaId={ideaId} kind={k} section={sections.find((s) => s.kind === k)} onChange={onChange} />)}
    </div>
  );
}

function SectionBlock({ ideaId, kind, section, onChange }: { ideaId: string; kind: string; section?: IdeaSection; onChange: () => void }) {
  const t = useT();
  const toast = useToast();
  const [body, setBody] = useState(section?.body ?? '');
  const [url, setUrl] = useState(section?.url ?? '');
  const [locked, setLocked] = useState(section?.locked ?? true);
  const [busy, setBusy] = useState(false);
  const video = kind === 'PITCH_VIDEO';
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast(ok); onChange(); } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  const save = () => run(() => api(`/ideas/${ideaId}/sections/${kind}`, { method: 'PUT', json: video ? { url: url || null, locked } : { body: body || null, locked } }), t('Section saved.'));
  async function upload(file?: File) {
    if (!file) return;
    const fd = new FormData(); fd.append('file', file);
    await run(() => api(`/ideas/${ideaId}/sections/${kind}/document`, { method: 'POST', body: fd }), t('Document uploaded.'));
  }
  const id = `sec-${kind.toLowerCase()}`;
  return (
    <div className="ideasection">
      <div className="between">
        <label htmlFor={id}><b>{t(SECTION_LABELS[kind] ?? kind)}</b></label>
        <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />{t('Locked')}</label>
      </div>
      {video ? <input id={id} className="field" type="url" placeholder="https://www.youtube.com/watch?v=…" value={url} onChange={(e) => setUrl(e.target.value)} />
        : <textarea id={id} className="field" maxLength={10000} value={body} onChange={(e) => setBody(e.target.value)} />}
      {video && <span className="small muted">{t('YouTube, Vimeo or Loom link.')}</span>}
      {DOCUMENT_KINDS.includes(kind) && <div className="row small">
        {section?.document ? <><span>📎 {section.document.name}</span><button type="button" className="textbtn danger" disabled={busy} onClick={() => run(() => api(`/ideas/${ideaId}/sections/${kind}/document`, { method: 'DELETE' }), t('Document removed.'))}>{t('Remove')}</button></>
          : <span className="muted">{t('Optional PDF')}</span>}
        <input type="file" accept="application/pdf" aria-label={t('Upload a PDF')} style={{ maxWidth: '100%' }} onChange={(e) => upload(e.target.files?.[0])} />
      </div>}
      <div className="row">
        <button type="button" className="btn small" disabled={busy} onClick={save}>{t('Save')}</button>
        {section && <button type="button" className="textbtn danger" disabled={busy} onClick={() => run(() => api(`/ideas/${ideaId}/sections/${kind}`, { method: 'DELETE' }), t('Section cleared.'))}>{t('Clear section')}</button>}
      </div>
    </div>
  );
}

/** Choose which locked sections one requester may see. */
export function SectionPicker({ kinds, value, onChange }: { kinds: string[]; value: string[]; onChange: (v: string[]) => void }) {
  const t = useT();
  if (!kinds.length) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span className="formlabel">{t('Unlock sections for this person')}</span>
      <div className="sharegrid">{kinds.map((k) => (
        <label key={k} className="check"><input type="checkbox" checked={value.includes(k)} onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} /><span>{t(SECTION_LABELS[k] ?? k)}</span></label>))}</div>
    </div>
  );
}
