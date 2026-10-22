import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import type { VisitorAgenda, VisitorItem } from './visits.agenda.js';

const require = createRequire(import.meta.url);
/** DejaVu Sans covers the Lithuanian letters (ą č ę ė į š ų ū ž); the package ships plain TTF files. */
const FONT = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const FONT_BOLD = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');

type Lang = 'en' | 'lt';
const L = {
  en: { title: 'Visit agenda', dates: 'Dates', place: 'Place', delegation: 'Delegation', empty: 'The agenda has no items yet.', meet: 'Meeting with', at: 'Organization',
    web: 'Website', addr: 'Address', trust: 'Trust tier', event: 'Event', footer: (host: string) => `Prepared by ${host} on Baltic Nexus`, flight: 'Flight', hotel: 'Hotel',
    checkIn: 'Check-in', checkOut: 'Check-out', ref: 'Reference', provider: 'Provider', people: 'People', page: 'Page' },
  lt: { title: 'Vizito darbotvarkė', dates: 'Datos', place: 'Vieta', delegation: 'Delegacija', empty: 'Darbotvarkėje dar nėra įrašų.', meet: 'Susitikimas su', at: 'Organizacija',
    web: 'Svetainė', addr: 'Adresas', trust: 'Patikimumo lygis', event: 'Renginys', footer: (host: string) => `Parengė „${host}“ platformoje Baltic Nexus`, flight: 'Skrydis', hotel: 'Viešbutis',
    checkIn: 'Įsiregistravimas', checkOut: 'Išsiregistravimas', ref: 'Rezervacijos nr.', provider: 'Paslaugų teikėjas', people: 'Žmonės', page: 'Puslapis' },
} as const;
const KIND: Record<Lang, Record<string, string>> = {
  en: { MEETING: 'Meeting', ACTIVITY: 'Activity', FLIGHT: 'Flight', HOTEL: 'Hotel', TRANSPORT: 'Transport', MEAL: 'Meal' },
  lt: { MEETING: 'Susitikimas', ACTIVITY: 'Veikla', FLIGHT: 'Skrydis', HOTEL: 'Viešbutis', TRANSPORT: 'Transportas', MEAL: 'Maitinimas' },
};
const TIER: Record<Lang, Record<string, string>> = {
  en: { DIAMOND: 'Diamond', GOLD: 'Gold', SILVER: 'Silver', BRONZE: 'Bronze', UNRATED: 'Not rated' },
  lt: { DIAMOND: 'Deimantinis', GOLD: 'Auksinis', SILVER: 'Sidabrinis', BRONZE: 'Bronzinis', UNRATED: 'Nevertintas' },
};

const fmtDay = (d: string, lang: Lang) => new Intl.DateTimeFormat(lang === 'lt' ? 'lt-LT' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const fmtShort = (d: string, lang: Lang) => new Intl.DateTimeFormat(lang === 'lt' ? 'lt-LT' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const fmtTime = (d: Date, lang: Lang) => new Intl.DateTimeFormat(lang === 'lt' ? 'lt-LT' : 'en-GB', { timeZone: 'Europe/Vilnius', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(d);

/** Lines of detail under an item: booking facts, and who and what the visitor meets. */
function detailLines(i: VisitorItem, lang: Lang): string[] {
  const t = L[lang]; const d = i.details ?? {}; const out: string[] = [];
  if (i.kind === 'FLIGHT') {
    const route = [d.from, d.to].filter(Boolean).join(' → ');
    const line = [[d.airline, d.flightNo].filter(Boolean).join(' '), route, [d.departs, d.arrives].filter(Boolean).join(' – ')].filter(Boolean).join(' · ');
    if (line) out.push(line);
  } else if (i.kind === 'HOTEL') {
    if (d.name || d.address) out.push([d.name, d.address].filter(Boolean).join(', '));
    const stay = [d.checkIn && `${t.checkIn}: ${d.checkIn}`, d.checkOut && `${t.checkOut}: ${d.checkOut}`, d.reference && `${t.ref}: ${d.reference}`].filter(Boolean).join(' · ');
    if (stay) out.push(stay);
  } else if (i.kind === 'TRANSPORT' || i.kind === 'MEAL') {
    const line = [d.provider && `${t.provider}: ${d.provider}`, d.reference && `${t.ref}: ${d.reference}`, d.people && `${t.people}: ${d.people}`].filter(Boolean).join(' · ');
    if (line) out.push(line);
  }
  if (i.person) out.push(`${t.meet} ${[i.person.name, i.person.role, i.person.organization].filter(Boolean).join(', ')}${i.person.headline ? ` (${i.person.headline})` : ''}`);
  if (i.org) {
    out.push(`${t.at}: ${i.org.name} · ${t.trust}: ${TIER[lang][i.org.trustTier] ?? i.org.trustTier}`);
    const where = [i.org.address ?? i.org.city, i.org.website].filter(Boolean).join(' · ');
    if (where) out.push(where);
  }
  if (i.event) out.push(`${t.event}: ${i.event.title} · ${fmtTime(i.event.startsAt, lang)}${i.event.venue ? ` · ${i.event.venue}` : ''}`);
  if (i.note) out.push(i.note);
  return out;
}

/** A clean A4 agenda for the visitor, in English or Lithuanian. */
export function agendaPdf(a: VisitorAgenda, lang: Lang): Promise<Buffer> {
  const t = L[lang];
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 64, left: 56, right: 56 }, bufferPages: true,
    info: { Title: `${t.title}: ${a.company}`, Author: a.host.name } });
  doc.registerFont('body', FONT);
  doc.registerFont('bold', FONT_BOLD);
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  const green = '#1e574b'; const muted = '#6d7973'; const ink = '#142522';
  const width = doc.page.width - 112;

  doc.font('body').fontSize(9).fillColor(muted).text(`GO VILNIUS · ${a.refNo}`, { characterSpacing: 1 });
  doc.moveDown(0.3).font('bold').fontSize(22).fillColor(ink).text(a.company);
  doc.font('body').fontSize(12).fillColor(green).text(t.title);
  doc.moveDown(0.6).fontSize(10).fillColor(ink);
  doc.text(`${t.dates}: ${fmtShort(a.startDate, lang)} – ${fmtShort(a.endDate, lang)}`);
  if (a.location) doc.text(`${t.place}: ${a.location}`);
  if (a.delegates.length) doc.text(`${t.delegation}: ${a.delegates.map((d) => [d.name, d.title, d.organization].filter(Boolean).join(', ')).join('; ')}`);
  doc.moveDown(0.6).moveTo(56, doc.y).lineTo(56 + width, doc.y).lineWidth(0.5).strokeColor('#e1e6de').stroke().moveDown(0.6);

  if (!a.days.length) doc.font('body').fontSize(11).fillColor(muted).text(t.empty);
  for (const d of a.days) {
    if (doc.y > doc.page.height - 140) doc.addPage();
    doc.moveDown(0.4).font('bold').fontSize(13).fillColor(green).text(fmtDay(d.date, lang));
    doc.moveDown(0.3);
    for (const i of d.items) {
      const lines = detailLines(i, lang);
      if (doc.y > doc.page.height - 64 - 40 - lines.length * 13) doc.addPage();
      const top = doc.y;
      const time = [i.startTime, i.endTime].filter(Boolean).join('–');
      doc.font('body').fontSize(9).fillColor(muted).text(time || '—', 56, top, { width: 70 });
      doc.font('bold').fontSize(11).fillColor(ink).text(i.title, 132, top, { width: width - 76 });
      doc.font('body').fontSize(8.5).fillColor(green).text([KIND[lang][i.kind] ?? i.kind, i.location].filter(Boolean).join(' · ').toUpperCase(), 132, doc.y, { width: width - 76 });
      doc.fontSize(9.5).fillColor(ink);
      for (const l of lines) doc.text(l, 132, doc.y + 1, { width: width - 76 });
      doc.x = 56;
      doc.moveDown(0.7);
    }
  }

  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    doc.page.margins.bottom = 0;
    doc.font('body').fontSize(8).fillColor(muted).text(`${t.footer(a.host.name)} · ${t.page} ${p + 1}/${range.count}`, 56, doc.page.height - 40, { width, align: 'center', lineBreak: false });
  }
  doc.end();
  return done;
}
