/**
 * Sample data for the visit manager: institutions, agenda templates, RFIs, visits with agendas, feedback,
 * Data Hub sections, gaps and issues. Every row is marked isSample and the names say they are illustrative.
 *
 * Safe to run repeatedly: earlier sample rows are replaced (institutions are reused) and dates are set relative to today.
 *   node dist/seed/seed-govilnius.js            create or refresh the sample data
 *   node dist/seed/seed-govilnius.js --remove   delete every sample row, and nothing else
 * Never creates users. Demo personas get levels only when the database has demo users (local development).
 */
import { pathToFileURL } from 'node:url';
import { formatInTimeZone } from 'date-fns-tz';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { Prisma } from '../generated/prisma/client.js';
import { hashToken, newToken } from '../common/tokens.js';

export type GovDb = Prisma.TransactionClient;
type Sector = 'FINTECH' | 'LIFESCI' | 'GBS' | 'VC';
type Kind = 'MEETING' | 'ACTIVITY' | 'FLIGHT' | 'HOTEL' | 'TRANSPORT' | 'MEAL';
type Status = 'RFI_RECEIVED' | 'PLANNED' | 'IN_PROGRESS' | 'AWAITING_FEEDBACK' | 'COMPLETED';

/** Who created sample rows that need an author but must not point at a real person. */
export const SAMPLE_ACTOR = 'system:sample';

export const SAMPLE_INSTITUTIONS = [
  { key: 'gv', slug: 'visit-host', name: 'Vilnius Investment Office (sample)', city: 'Vilnius' },
  { key: 'il', slug: 'siaures-investiciju-agentura-sample', name: 'Šiaurės investicijų agentūra (pavyzdys)', city: 'Vilnius' },
  { key: 'kaunas', slug: 'kauno-regiono-agentura-sample', name: 'Kauno regiono agentūra (pavyzdys)', city: 'Kaunas' },
  { key: 'klaipeda', slug: 'klaipedos-regiono-agentura-sample', name: 'Klaipėdos regiono agentūra (pavyzdys)', city: 'Klaipėda' },
  { key: 'panevezys', slug: 'panevezio-regiono-agentura-sample', name: 'Panevėžio regiono agentūra (pavyzdys)', city: 'Panevėžys' },
] as const;
type InstKey = (typeof SAMPLE_INSTITUTIONS)[number]['key'];
/** Used when the plain slug already belongs to an organization that is not a government agency. */
const altSlug = (slug: string) => `${slug}-institucija`;

const OWNER: Record<string, InstKey> = { 'visit-host': 'gv', 'Šiaurės investicijų agentūra (pavyzdys)': 'il' };
const kindOf = (title: string): Kind => /Vizitas|apžiūra|patalpų/.test(title) ? 'ACTIVITY' : 'MEETING';
const day = (n: number, items: [string, string, string][]) => ({ day: n, items: items.map(([startTime, title, owner]) => ({ startTime, title, kind: kindOf(title), owner })) });

/** The prototype's four sector templates. */
export const SAMPLE_TEMPLATES: { sector: Sector; name: string; days: ReturnType<typeof day>[] }[] = [
  { sector: 'FINTECH', name: 'Standartinis 2 dienų vizitas (pavyzdys)', days: [
    day(1, [['09:00', 'Sutikimas ir įvadinė apžvalga', 'visit-host'], ['10:30', '„Why Vilnius“ – FinTech ekosistemos pristatymas', 'visit-host'],
      ['13:00', 'Susitikimas dėl reguliavimo aplinkos (finansų priežiūros institucija, pavyzdys)', 'Šiaurės investicijų agentūra (pavyzdys)'], ['15:30', 'Vizitas į FinTech bendradarbystės erdvę', 'visit-host']]),
    day(2, [['09:30', 'Susitikimai su vietos FinTech įmonėmis', 'Šiaurės investicijų agentūra (pavyzdys)'], ['12:00', 'Talentų ir atlyginimų apžvalga (Investor Data Hub)', 'visit-host'],
      ['14:00', 'Paskatų ir mokesčių aptarimas', 'Šiaurės investicijų agentūra (pavyzdys)'], ['16:00', 'Apibendrinimas ir grįžtamasis ryšys', 'visit-host']]),
  ] },
  { sector: 'LIFESCI', name: 'Standartinis 2 dienų vizitas (pavyzdys)', days: [
    day(1, [['09:00', 'Sutikimas ir įvadinė apžvalga', 'visit-host'], ['10:00', 'Gyvybės mokslų ekosistemos apžvalga', 'visit-host'],
      ['13:00', 'Susitikimas su universiteto technologijų perdavimo biuru', 'Šiaurės investicijų agentūra (pavyzdys)'], ['15:00', 'Laboratorijų / gamybos patalpų apžvalga', 'visit-host']]),
    day(2, [['09:30', 'Susitikimai su Life Sciences įmonėmis', 'Šiaurės investicijų agentūra (pavyzdys)'], ['12:00', 'Talentų prieinamumo (STEM) apžvalga', 'visit-host'],
      ['14:30', 'Nekilnojamojo turto pasiūlymų peržiūra', 'visit-host'], ['16:00', 'Apibendrinimas ir grįžtamasis ryšys', 'visit-host']]),
  ] },
  { sector: 'GBS', name: 'Standartinis 2 dienų vizitas (pavyzdys)', days: [
    day(1, [['09:00', 'Sutikimas ir įvadinė apžvalga', 'visit-host'], ['10:00', 'GBS sektoriaus pristatymas', 'visit-host'],
      ['13:00', 'Biurų / Class A patalpų apžiūra', 'visit-host'], ['15:00', 'Susitikimas su universitetais dėl talentų srauto', 'visit-host']]),
    day(2, [['09:30', 'Susitikimai su veikiančiais GBS centrais', 'Šiaurės investicijų agentūra (pavyzdys)'], ['12:00', 'Kaštų ir paskatų apžvalga', 'visit-host'],
      ['14:00', 'Susitikimas su investicijų agentūra', 'Šiaurės investicijų agentūra (pavyzdys)'], ['16:00', 'Apibendrinimas ir grįžtamasis ryšys', 'visit-host']]),
  ] },
  { sector: 'VC', name: 'Standartinis 2 dienų vizitas (pavyzdys)', days: [
    day(1, [['09:00', 'Sutikimas ir įvadinė apžvalga', 'visit-host'], ['10:00', '„Why Vilnius“ – VC ir startuolių ekosistemos pristatymas', 'visit-host'],
      ['11:30', 'Vizitas į technologijų parką (pavyzdys)', 'visit-host'], ['14:00', 'Pitch sesija su ankstyvos stadijos startuoliais', 'Šiaurės investicijų agentūra (pavyzdys)'],
      ['16:30', 'Susitikimas su vietos VC fondų atstovais', 'Šiaurės investicijų agentūra (pavyzdys)']]),
    day(2, [['09:30', 'Susitikimas su akceleratoriumi / inkubatoriumi', 'Šiaurės investicijų agentūra (pavyzdys)'], ['11:30', 'Tech talentų prieinamumo apžvalga (Investor Data Hub)', 'visit-host'],
      ['13:30', 'Susitikimas su universiteto startuolių programa', 'visit-host'], ['15:00', 'Paskatų ir mokestinių lengvatų aptarimas startuoliams', 'Šiaurės investicijų agentūra (pavyzdys)'],
      ['16:30', 'Apibendrinimas ir grįžtamasis ryšys', 'visit-host']]),
  ] },
];

const PLI = 'Northgate Location Advisors (sample)';
const TOCHI = 'Harbor Site Selection LLC (sample)';
const GV_OFFICE = 'Vizitų komandos biuras, Vilnius (pavyzdys)';
/** The prototype's nine visits; start and end are days from today, so some are past, one is under way and several are coming up. */
const SAMPLE_VISITS: { n: number; company: string; sector: Sector; consultant: string; firm: string; inst: InstKey[]; start: number; end: number; location: string; status: Status; rfi: string; scores?: (number | null)[] }[] = [
  { n: 1, company: 'Baltic FinTech Ventures', sector: 'FINTECH', consultant: 'H. Lindqvist', firm: PLI, inst: ['gv', 'il'], start: -1, end: 2, location: GV_OFFICE, status: 'IN_PROGRESS', rfi: '041' },
  { n: 2, company: 'BioNordic Labs', sector: 'LIFESCI', consultant: 'M. Novak', firm: TOCHI, inst: ['gv', 'il'], start: 9, end: 11, location: 'Gyvybės mokslų centras (pavyzdys), Mokslo g. 1', status: 'PLANNED', rfi: '052' },
  { n: 3, company: 'Meridian Fintech Partners', sector: 'FINTECH', consultant: 'D. Keller', firm: TOCHI, inst: ['gv', 'il'], start: 22, end: 23, location: GV_OFFICE, status: 'PLANNED', rfi: '058' },
  { n: 4, company: 'Atlas GBS Sourcing', sector: 'GBS', consultant: 'S. Moreau', firm: PLI, inst: ['gv'], start: -8, end: -7, location: GV_OFFICE, status: 'AWAITING_FEEDBACK', rfi: '037', scores: [null, null] },
  { n: 5, company: 'Helix Venture Partners', sector: 'VC', consultant: 'R. Bauer', firm: TOCHI, inst: ['gv', 'kaunas', 'klaipeda'], start: -33, end: -31, location: 'Regiono inovacijų centras (pavyzdys), Kaunas', status: 'COMPLETED', rfi: '021', scores: [9, 10, 6] },
  { n: 6, company: 'Northbridge Capital Partners', sector: 'VC', consultant: 'A. Kovač', firm: PLI, inst: ['gv'], start: 43, end: 44, location: GV_OFFICE, status: 'PLANNED', rfi: '063' },
  { n: 7, company: 'Cascade Life Sciences Fund', sector: 'LIFESCI', consultant: 'E. Larsen', firm: TOCHI, inst: ['gv', 'il'], start: -75, end: -74, location: 'Universiteto mokslo centras (pavyzdys), Mokslo al. 7', status: 'COMPLETED', rfi: '014', scores: [7, 9, null] },
  { n: 8, company: 'Vantage GBS Partners', sector: 'GBS', consultant: 'T. Aksoy', firm: PLI, inst: ['gv', 'panevezys'], start: 36, end: 37, location: GV_OFFICE, status: 'PLANNED', rfi: '060' },
  { n: 9, company: 'Solvex Ventures', sector: 'VC', consultant: 'P. Nowak', firm: TOCHI, inst: ['gv', 'il'], start: -102, end: -101, location: 'Technologijų parkas (pavyzdys), Pavyzdžio g. 21', status: 'COMPLETED', rfi: '006', scores: [9, 10, 8] },
];
const QUOTES: Record<number, string> = {
  5: 'Aiškiausiai suorganizuotas vizitas iš visų Baltijos šalių, kurias lankėme šiais metais. Startuolių ir talentų duomenys buvo paruošti iš anksto.',
  9: 'Puikus koordinavimas tarp vizitų komandos ir Šiaurės investicijų agentūra (pavyzdys) — nereikėjo dubliuoti informacijos apie ekosistemą.',
  7: 'Naudinga programa, tačiau atlyginimų duomenys apie Life Sciences specialistus vis dar reikėjo prašyti atskirai.',
};
const GOALS: Record<Sector, string> = {
  FINTECH: 'Įvertinti Vilnių kaip FinTech operacijų centrą: licencijavimas, talentai, kaštai (pavyzdiniai duomenys).',
  LIFESCI: 'Ieškoma vietos laboratorijai ir R&D komandai, svarbūs STEM talentai ir patalpos (pavyzdiniai duomenys).',
  GBS: 'Paslaugų centras 200–300 darbuotojų: biurai, kalbų įgūdžiai, paskatos (pavyzdiniai duomenys).',
  VC: 'Fondas vertina startuolių ekosistemą ir galimas investicijas regione (pavyzdiniai duomenys).',
};
/** Unanswered or closed RFIs; everything else is answered. */
const RFI_STATUS: Record<string, 'NEW' | 'ANSWERED' | 'CLOSED'> = { '058': 'NEW', '063': 'NEW', '021': 'CLOSED', '014': 'CLOSED', '006': 'CLOSED' };

const SECTIONS = [
  { title: 'Talent & Workforce', description: 'Nauja skiltis — didžiausia RFI spraga', scope: 'Vidinis + bazinis lygis viešai', completeness: 40 },
  { title: 'Real Estate', description: 'Class A/B kainos + filtravimas pagal rajoną', scope: 'Vieša svetainė', completeness: 70 },
  { title: 'Cost & Incentives', description: 'Mokesčių tarifai, paskatų apžvalga', scope: 'Vieša svetainė', completeness: 55 },
  { title: 'Business Environment', description: 'Infrastruktūra, oro uostas, jungtys, IT', scope: 'Vieša svetainė', completeness: 90 },
  { title: 'Statistics', description: '„Vilnius Business in Numbers“ (Power BI)', scope: 'Vieša + vidinis šaltinis', completeness: 85 },
  { title: 'Support for Business (RFI forma)', description: 'Struktūruota užklausos forma', scope: 'Vieša svetainė', completeness: 90 },
];
const GAPS: { need: string; coverage: 'YES' | 'PARTIAL' | 'NO'; priority: string }[] = [
  { need: 'Darbo jėgos prieinamumas pagal rolę/patirtį/kalbą', coverage: 'NO', priority: 'Aukštas' },
  { need: 'Atlyginimų intervalai pagal profesiją', coverage: 'NO', priority: 'Aukštas' },
  { need: 'Biurų nuomos kainos su filtravimu pagal rajoną', coverage: 'PARTIAL', priority: 'Vidutinis' },
  { need: 'Darbuotojų naudos (sveikatos draudimas ir kt.)', coverage: 'NO', priority: 'Vidutinis' },
  { need: 'Valstybės paskatos ir kaštų konkurencingumas', coverage: 'PARTIAL', priority: 'Vidutinis' },
  { need: 'Konkretaus sklypo/pastato duomenys stambiems projektams', coverage: 'NO', priority: 'Žemas (vėlesnis etapas)' },
];
const ISSUES: { title: string; area: string; reportedBy: string; status: 'NEW' | 'IN_PROGRESS' | 'RESOLVED' }[] = [
  { title: 'Atlyginimų intervalai pasenę (pavyzdys)', area: 'Talent & Workforce', reportedBy: 'Vizitų komanda', status: 'IN_PROGRESS' },
  { title: 'Real Estate Class B kainos nepatvirtintos (pavyzdys)', area: 'Real Estate', reportedBy: 'Šiaurės investicijų agentūra (pavyzdys)', status: 'NEW' },
  { title: 'Regiono agentūros kontaktinis asmuo pasikeitė (pavyzdys)', area: 'Institucijų kontaktai', reportedBy: 'Sistema', status: 'RESOLVED' },
  { title: 'STEM absolventų statistika reikalauja atnaujinimo (pavyzdys)', area: 'Talent & Workforce', reportedBy: 'Vizitų komanda', status: 'NEW' },
];
const INSTITUTION_NOTES: { org: InstKey; visit?: number; note: string }[] = [
  { org: 'il', visit: 1, note: 'Bendra darbotvarkės peržiūra sutaupo laiko — anksčiau derindavome per el. paštą kelis kartus. (pavyzdys)' },
  { org: 'kaunas', visit: 5, note: 'Norėtume matyti vizito tikslus anksčiau, kad galėtume paruošti tikslesnę pramoninių sklypų medžiagą. (pavyzdys)' },
  { org: 'klaipeda', note: 'Sistema aiškiai rodo, kada mūsų dalyvavimas reikalingas — patogiau nei bendras Teams kanalas. (pavyzdys)' },
];

/** Today in Vilnius as a date-only value (midnight UTC), plus n days. */
function dateFrom(now: Date) {
  const today = new Date(`${formatInTimeZone(now, 'Europe/Vilnius', 'yyyy-MM-dd')}T00:00:00Z`);
  return (n: number) => new Date(today.getTime() + n * 86_400_000);
}
const at = (d: Date, hh: number, mm = 0) => new Date(d.getTime() + (hh * 60 + mm) * 60_000);
const email = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@example.com`;
const npsOf = (s: number[]) => s.length ? Math.round(((s.filter((x) => x >= 9).length - s.filter((x) => x <= 6).length) / s.length) * 100) : null;

/** Deletes sample rows. Institutions only with `institutions: true`, and only those this script created that nobody else uses. */
export async function removeGovilniusSample(db: GovDb, opts: { institutions?: boolean } = {}) {
  const counts: Record<string, number> = {};
  counts.institutionFeedback = (await db.institutionFeedback.deleteMany({ where: { isSample: true } })).count;
  counts.visits = (await db.visit.deleteMany({ where: { isSample: true } })).count;
  counts.rfis = (await db.rfi.deleteMany({ where: { isSample: true } })).count;
  counts.templates = (await db.agendaTemplate.deleteMany({ where: { isSample: true } })).count;
  counts.sections = (await db.dataHubSection.deleteMany({ where: { isSample: true } })).count;
  counts.gaps = (await db.dataGap.deleteMany({ where: { isSample: true } })).count;
  counts.issues = (await db.dataIssue.deleteMany({ where: { isSample: true } })).count;
  if (opts.institutions) {
    const slugs = SAMPLE_INSTITUTIONS.flatMap((i) => [i.slug, altSlug(i.slug)]);
    counts.institutions = (await db.organization.deleteMany({ where: { isSample: true, slug: { in: slugs },
      // Kept while real people, visits or page members still use it.
      govStaff: { none: { user: { isDemo: false } } }, visits: { none: {} }, members: { none: {} } } })).count;
  }
  return counts;
}

/** Creates (or refreshes) the sample data. Returns what it made. */
export async function seedGovilnius(db: GovDb, opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const d = dateFrom(now);
  await removeGovilniusSample(db);

  // Institutions: reuse by slug, mark as sample only those created here.
  const org = {} as Record<InstKey, string>;
  for (const i of SAMPLE_INSTITUTIONS) {
    let found = await db.organization.findUnique({ where: { slug: i.slug }, select: { id: true, kind: true } });
    let slug: string = i.slug;
    if (found && found.kind !== 'GOVERNMENT_AGENCY') { slug = altSlug(i.slug); found = await db.organization.findUnique({ where: { slug }, select: { id: true, kind: true } }); }
    org[i.key] = found?.id ?? (await db.organization.create({ data: { slug, name: i.name, city: i.city, country: 'Lithuania', kind: 'GOVERNMENT_AGENCY',
      createdById: SAMPLE_ACTOR, isSample: true, description: 'Institucija vizitų valdyklėje (pavyzdys).' } })).id;
  }

  // Demo personas (local development only): the admin leads the visit host, the coordinator is a partner at Šiaurės investicijų agentūra (pavyzdys).
  let staffUserId: string | null = null;
  if (await db.user.count({ where: { isDemo: true } })) {
    const admin = await db.user.findUnique({ where: { email: 'admin@demo.baltic-nexus.local' }, select: { id: true } });
    const coord = await db.user.findUnique({ where: { email: 'coordinator@demo.baltic-nexus.local' }, select: { id: true } });
    if (admin) {
      await db.govAccess.upsert({ where: { userId: admin.id }, update: {}, create: { userId: admin.id, level: 'LEAD', orgId: org.gv, grantedBy: SAMPLE_ACTOR } });
      staffUserId = admin.id;
    }
    if (coord) await db.govAccess.upsert({ where: { userId: coord.id }, update: {}, create: { userId: coord.id, level: 'PARTNER', orgId: org.il, grantedBy: SAMPLE_ACTOR } });
  }

  for (const t of SAMPLE_TEMPLATES) await db.agendaTemplate.create({ data: { ...t, isSample: true } });

  for (const s of SECTIONS) await db.dataHubSection.create({ data: { ...s, isSample: true } });
  await db.dataGap.createMany({ data: GAPS.map((g) => ({ ...g, isSample: true })) });
  for (const [i, x] of ISSUES.entries()) await db.dataIssue.create({ data: { ...x, isSample: true, createdAt: at(d(-20 + i * 4), 10) } });

  const visitIds = new Map<number, string>();
  for (const v of SAMPLE_VISITS) {
    const start = d(v.start);
    const end = d(v.end);
    const received = d(v.start - 18 - (v.n % 5));
    const year = received.getUTCFullYear();
    const company = `${v.company} (sample)`;
    const rfiStatus = RFI_STATUS[v.rfi] ?? 'ANSWERED';
    const rfi = await db.rfi.create({ data: {
      refNo: `SAMPLE-RFI-${year}-${v.rfi}`, company, contact: v.consultant, sector: v.sector, receivedAt: received, isSample: true,
      questions: 'Darbo jėgos prieinamumas, atlyginimų intervalai, biurų kainos ir valstybės paskatos (pavyzdinė užklausa).',
      answer: rfiStatus === 'NEW' ? null : 'Atsakymas parengtas pagal Investor Data Hub duomenis; pridėta talentų ir kaštų suvestinė (pavyzdys).',
      status: rfiStatus } });

    const settled = v.status !== 'PLANNED';
    const visit = await db.visit.create({ data: {
      refNo: `SAMPLE-V-${year}-${String(v.n).padStart(3, '0')}`, company, sector: v.sector, visitorType: v.sector === 'VC' ? 'INVESTOR' : 'COMPANY',
      goals: GOALS[v.sector], consultant: v.consultant, consultantFirm: v.firm, location: v.location, startDate: start, endDate: end, status: v.status,
      rfiId: rfi.id, leadUserId: staffUserId, agendaFinalAt: settled || v.n === 2 ? at(d(v.start - 5), 9) : null,
      npsScore: v.scores ? npsOf(v.scores.filter((s): s is number => s != null)) : null, isSample: true, createdById: SAMPLE_ACTOR, createdAt: at(d(v.start - 14), 9),
      institutions: { create: v.inst.map((k, i) => ({ orgId: org[k], timePlaceConfirmedAt: settled || i === 0 ? at(d(v.start - 7), 11) : null, timePlaceConfirmedBy: settled || i === 0 ? SAMPLE_ACTOR : null })) },
    } });
    visitIds.set(v.n, visit.id);

    // Delegates: the consultant first, then two people from the company.
    const people = [
      { name: v.consultant, organization: v.firm, title: 'Verslo konsultantas/-ė', isPrimary: true },
      { name: 'Delegacijos vadovas (pavyzdys)', organization: company, title: 'CEO', isPrimary: false },
      { name: 'Operacijų vadovė (pavyzdys)', organization: company, title: 'COO', isPrimary: false },
    ];
    const delegates = [];
    for (const p of people) delegates.push(await db.visitDelegate.create({ data: { ...p, visitId: visit.id, email: email(`${p.name}.${v.n}`) } }));

    // Agenda from the sector template, on consecutive days, owners linked to the visit's institutions.
    const tpl = SAMPLE_TEMPLATES.find((t) => t.sector === v.sector)!;
    const partner = v.inst.find((k) => k !== 'gv') ?? 'gv';
    let sort = 0;
    for (const td of tpl.days) {
      for (const [ix, it] of td.items.entries()) {
        let title = it.title;
        let owner: InstKey = OWNER[it.owner] === 'il' ? partner : 'gv';
        if (v.n === 1 && td.day === 1 && ix === 0) title = `Sutikimas: ${company} delegacija`;
        if (v.n === 2 && td.day === 2 && ix === 1) title = `Talentų ir atlyginimų apžvalga pagal ${company} poreikį`;
        if (v.n === 5 && td.day === 2 && ix === 0) { title = 'Vizitas į pramoninę zoną su regionų agentūromis (pavyzdys)'; owner = 'kaunas'; }
        await db.agendaItem.create({ data: { visitId: visit.id, date: d(v.start + td.day - 1), startTime: it.startTime, kind: it.kind, title, location: v.location,
          ownerOrgId: org[owner], sortOrder: sort++ } });
      }
    }
    if (v.n === 1) {
      await db.agendaItem.create({ data: { visitId: visit.id, date: start, startTime: '06:15', endTime: '08:10', kind: 'FLIGHT', title: 'Skrydis Stokholmas–Vilnius', sortOrder: sort++,
        details: { airline: 'Sample Air', flightNo: 'SA 102', from: 'ARN', to: 'VNO', departs: '06:15', arrives: '08:10' }, bookingStatus: 'CONFIRMED' } });
      await db.agendaItem.create({ data: { visitId: visit.id, date: start, startTime: '20:30', kind: 'HOTEL', title: 'Apgyvendinimas: viešbutis (pavyzdys)', location: 'Didžioji g., Vilnius', sortOrder: sort++,
        details: { name: 'Viešbutis senamiestyje (pavyzdys)', address: 'Didžioji g., Vilnius', checkIn: start.toISOString().slice(0, 10), checkOut: end.toISOString().slice(0, 10), reference: 'SAMPLE-HTL-001' },
        bookingStatus: 'CONFIRMED', internalNote: 'Sąskaitą apmoka įmonė.' } });
    }
    if (v.n === 2) {
      await db.agendaItem.create({ data: { visitId: visit.id, date: start, startTime: '21:00', kind: 'HOTEL', title: 'Apgyvendinimas: viešbutis prie mokslo centro (pavyzdys)', sortOrder: sort++,
        details: { name: 'Viešbutis Santariškėse (pavyzdys)', checkIn: start.toISOString().slice(0, 10), checkOut: end.toISOString().slice(0, 10) }, bookingStatus: 'REQUESTED' } });
      await db.agendaItem.create({ data: { visitId: visit.id, date: start, startTime: '19:00', kind: 'MEAL', title: 'Vakarienė su delegacija', sortOrder: sort++,
        details: { provider: 'Restoranas senamiestyje (pavyzdys)' }, bookingStatus: 'REQUESTED', ownerOrgId: org.gv } });
    }
    const meal = v.n === 1 ? { name: 'Restoranas „Sweet Root“', time: '19:00' } : v.n === 5 ? { name: 'Restoranas „Nineteen18“', time: '19:30' } : null;
    if (meal) await db.agendaItem.create({ data: { visitId: visit.id, date: d(v.start + 1), startTime: meal.time, kind: 'MEAL', title: `Vakarienė: ${meal.name}`, sortOrder: sort++,
      details: { provider: meal.name, reference: `SAMPLE-RST-00${v.n}` }, bookingStatus: 'CONFIRMED', ownerOrgId: org.gv } });

    // Proposals: one approved (and on the agenda), one waiting for the Lead.
    if (v.n === 1) {
      const item = await db.agendaItem.create({ data: { visitId: visit.id, date: start, startTime: '11:30', kind: 'MEETING', title: 'Trumpas susitikimas su finansų priežiūros institucijos inovacijų skyriumi (pavyzdys)',
        ownerOrgId: org.il, sortOrder: sort++ } });
      await db.agendaProposal.create({ data: { visitId: visit.id, orgId: org.il, proposedById: SAMPLE_ACTOR, date: start, startTime: '11:30', title: item.title,
        status: 'APPROVED', decidedById: staffUserId ?? SAMPLE_ACTOR, decidedAt: at(d(v.start - 3), 10), agendaItemId: item.id } });
    }
    if (v.n === 2) await db.agendaProposal.create({ data: { visitId: visit.id, orgId: org.il, proposedById: SAMPLE_ACTOR, date: d(v.start + 1), startTime: '10:30',
      title: 'Papildomas susitikimas su Sveikatos inovacijų agentūra', note: 'Agentūra gali pristatyti klinikinių tyrimų paramą.' } });

    // Email log.
    const consultantEmail = delegates[0]!.email!;
    if (v.n === 1) await db.visitEmail.create({ data: { visitId: visit.id, template: 'agenda', subject: 'Atnaujinta darbotvarkė – Diena 2', recipients: [consultantEmail, 'partneriai@example.com'], sentAt: at(d(v.start), 8, 10) } });
    if (v.n === 2) await db.visitEmail.create({ data: { visitId: visit.id, template: 'reminder', subject: 'Priminimas apie artėjantį vizitą', recipients: [consultantEmail], sentAt: at(d(-1), 9) } });
    if (v.scores) await db.visitEmail.create({ data: { visitId: visit.id, template: 'thanks', subject: 'Ačiū už vizitą – trumpas atsiliepimas', recipients: delegates.map((p) => p.email!), sentAt: at(end, 17, 20) } });

    // Tasks, as in the prototype.
    const mid = v.status !== 'PLANNED';
    const done = v.status === 'COMPLETED';
    const tasks: [string, string, boolean, number][] = [
      ['Patvirtinti darbotvarkę su konsultantu', 'Vizitų komanda', mid, v.start - 7],
      ['Suderinti susitikimus su institucijomis', SAMPLE_INSTITUTIONS.find((i) => i.key === partner)!.name, mid, v.start - 5],
      ['Paruošti Investor Data Hub suvestinę', 'Vizitų komanda', mid, v.start - 2],
      ['Išsiųsti NPS apklausą po vizito', 'Sistema (automatinis laiškas)', done || v.status === 'AWAITING_FEEDBACK', v.end + 1],
    ];
    for (const [title, assigneeLabel, isDone, due] of tasks) {
      await db.visitTask.create({ data: { visitId: visit.id, title, assigneeLabel, dueDate: d(due), doneAt: isDone ? at(d(Math.min(due, 0)), 12) : null } });
    }

    // Costs and hours on two visits.
    const costs: Record<number, [string, string, number][]> = {
      1: [['HOTEL', 'Viešbutis, 3 naktys (pavyzdys)', 540], ['MEALS', 'Vakarienė „Sweet Root“', 320], ['TRANSPORT', 'Pervežimas iš oro uosto', 60]],
      5: [['MEALS', 'Vakarienė „Nineteen18“', 280], ['TRANSPORT', 'Autobusas Vilnius–Kaunas–Vilnius', 180], ['VENUE', 'Salės nuoma Kaune', 150]],
    };
    for (const [category, description, amountEur] of costs[v.n] ?? []) {
      await db.visitCost.create({ data: { visitId: visit.id, category: category as 'HOTEL', description, amountEur, paidBy: 'Vizitų komanda', createdById: SAMPLE_ACTOR } });
    }
    if (staffUserId && costs[v.n]) {
      await db.visitHours.createMany({ data: [
        { visitId: visit.id, userId: staffUserId, hours: 6, note: 'Darbotvarkės derinimas' },
        { visitId: visit.id, userId: staffUserId, hours: 12.5, note: 'Vizito dienos' },
      ] });
    }

    // Status history up to the current status.
    const chain: [Status, Date][] = [['RFI_RECEIVED', at(received, 10)], ['PLANNED', at(d(v.start - 14), 9)]];
    if (v.status !== 'PLANNED') chain.push(['IN_PROGRESS', at(start, 8)]);
    if (v.status === 'AWAITING_FEEDBACK' || v.status === 'COMPLETED') chain.push(['AWAITING_FEEDBACK', at(end, 18)]);
    if (v.status === 'COMPLETED') chain.push(['COMPLETED', at(d(Math.min(v.end + 10, 0)), 12)]);
    await db.visitStatusEvent.createMany({ data: chain.map(([status, createdAt]) => ({ visitId: visit.id, status, createdAt, note: 'Pavyzdiniai duomenys' })) });

    // Visitor surveys: answered for completed visits, waiting for the visit that awaits feedback.
    for (const [i, score] of (v.scores ?? []).entries()) {
      const sent = at(end, 17, 20);
      await db.visitSurvey.create({ data: { visitId: visit.id, delegateId: delegates[i]!.id, tokenHash: hashToken(newToken()), expiresAt: new Date(sent.getTime() + 30 * 86_400_000),
        nps: score, comment: score != null && i === 0 ? QUOTES[v.n] ?? null : null, respondedAt: score != null ? new Date(sent.getTime() + (i + 1) * 86_400_000) : null, createdAt: sent } });
    }
  }

  for (const f of INSTITUTION_NOTES) {
    await db.institutionFeedback.create({ data: { orgId: org[f.org], visitId: f.visit ? visitIds.get(f.visit) ?? null : null, authorId: SAMPLE_ACTOR, note: f.note, isSample: true } });
  }
  return { institutions: SAMPLE_INSTITUTIONS.length, templates: SAMPLE_TEMPLATES.length, visits: SAMPLE_VISITS.length, rfis: SAMPLE_VISITS.length,
    sections: SECTIONS.length, gaps: GAPS.length, issues: ISSUES.length, institutionFeedback: INSTITUTION_NOTES.length, personasLeveled: !!staffUserId };
}

async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  try {
    const remove = process.argv.includes('--remove');
    const result: object = await prisma.$transaction(async (tx): Promise<object> => remove ? removeGovilniusSample(tx, { institutions: true }) : seedGovilnius(tx), { timeout: 120_000, maxWait: 10_000 });
    console.log(remove ? 'Visit manager sample data removed:' : 'Visit manager sample data ready:', result);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: Error) => { console.error(e.message); process.exitCode = 1; });
}
