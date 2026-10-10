'use client';
import { useFormat, useT } from '@/lib/i18n';
import { eur, type Financial } from '@/lib/directory';

/** Revenue (bars) and profit (dots) per year as a simple inline SVG. */
export function OrgRevenueChart({ rows }: { rows: Financial[] }) {
  const t = useT();
  const f = useFormat();
  const data = rows.filter((r) => r.revenueEur != null || r.profitEur != null).slice(-8);
  if (!data.length) return null;
  const max = Math.max(1, ...data.flatMap((r) => [Math.abs(r.revenueEur ?? 0), Math.abs(r.profitEur ?? 0)]));
  const W = 320; const H = 140; const pad = 18; const bw = (W - pad * 2) / data.length;
  const y = (v: number) => H - pad - (Math.max(0, v) / max) * (H - pad * 2);
  return (
    <svg className="orgchart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('Revenue by year')}>
      <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} className="axis" />
      {data.map((r, i) => {
        const x = pad + i * bw;
        return (
          <g key={r.year}>
            {r.revenueEur != null && <rect x={x + bw * 0.18} width={bw * 0.64} y={y(r.revenueEur)} height={H - pad - y(r.revenueEur)} rx={3} className="bar">
              <title>{`${r.year}: ${t('Revenue')} ${eur(r.revenueEur, f.number)}`}</title></rect>}
            {r.profitEur != null && <circle cx={x + bw / 2} cy={y(r.profitEur)} r={3.5} className={r.profitEur > 0 ? 'dot' : 'dot neg'}>
              <title>{`${r.year}: ${t('Net profit')} ${eur(r.profitEur, f.number)}`}</title></circle>}
            <text x={x + bw / 2} y={H - 4} textAnchor="middle" className="lbl">{r.year}</text>
          </g>
        );
      })}
    </svg>
  );
}
