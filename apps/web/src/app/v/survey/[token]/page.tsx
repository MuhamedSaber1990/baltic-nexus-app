'use client';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useFormat, useLocale, useT } from '@/lib/i18n';
import { asDate } from '@/lib/visits';
import { useToast } from '@/components/providers';
import { Empty, Loading, PageHead } from '@/components/ui';

interface Survey { company: string; startDate: string; endDate: string; name: string | null; expired: boolean; answered: boolean; nps: number | null; comment: string | null; host: { name: string; place: string; placeLt: string } }

/** One question after the visit: how likely the visitor is to recommend the place they visited. */
export default function Page() {
  const t = useT();
  const { locale } = useLocale();
  const f = useFormat();
  const toast = useToast();
  const { token } = useParams<{ token: string }>();
  const { data, error, reload } = useApi<Survey>(`/vip/survey/${token}`);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const chosen = score ?? data?.nps ?? null;
  async function submit() {
    if (chosen === null) return;
    setBusy(true);
    try {
      await api(`/vip/survey/${token}`, { method: 'POST', json: { nps: chosen, comment: (comment ?? data?.comment ?? '').trim() || null } });
      setDone(true); reload();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setBusy(false); }
  }
  return (
    <div className="agenda-page" style={{ maxWidth: 680 }}>
      <PageHead eyebrow={data?.host.name} title={t('How was your visit?')} />
      {error ? <Empty>{t('This survey link is not valid.')}</Empty> : !data ? <Loading /> : data.expired ? <Empty>{t('This survey has closed. Thank you.')}</Empty> : done ? (
        <div className="panel"><p>{t('Thank you. Your answer helps {host} plan better visits.', { host: data?.host.name ?? '' })}</p></div>
      ) : (
        <div className="panel stack">
          <p className="sub">{data.company} · {f.date(asDate(data.startDate), { day: 'numeric', month: 'short' })} – {f.date(asDate(data.endDate), { day: 'numeric', month: 'short', year: 'numeric' })}</p>
          <div>
            <span className="formlabel">{t('How likely are you to recommend {place} to a colleague? (0 = not at all, 10 = extremely likely)', { place: locale === 'lt' ? data?.host.placeLt ?? '' : data?.host.place ?? '' })}</span>
            <div className="nps-scale" role="radiogroup">
              {Array.from({ length: 11 }, (_, n) => (
                <button key={n} type="button" role="radio" aria-checked={chosen === n} className={`nps-btn ${chosen === n ? 'on' : ''}`} onClick={() => setScore(n)}>{n}</button>
              ))}
            </div>
          </div>
          <label><span className="formlabel">{t('Anything we should know? (optional)')}</span>
            <textarea className="field" maxLength={2000} value={comment ?? data.comment ?? ''} onChange={(e) => setComment(e.target.value)} />
          </label>
          <div className="row">
            <button type="button" className="btn" disabled={chosen === null || busy} onClick={submit}>{data.answered ? t('Update my answer') : t('Send')}</button>
            {data.answered && <span className="small muted">{t('You already answered; you can change it until the survey closes.')}</span>}
          </div>
        </div>
      )}
    </div>
  );
}
