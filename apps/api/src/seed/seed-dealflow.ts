import type { Db, Personas } from './seed.js';
import { addDays, vilniusDate } from '../common/time.js';

/** Fictional startups and one investor firm. Returns startup ids for the visits seed. */
export async function seedDealflow(prisma: Db, people: Personas) {
  const other = await prisma.user.create({ data: { authProvider: 'GOOGLE', providerSubject: 'demo-owner-2', email: 'owner2@demo.baltic-nexus.local', displayName: 'Demo founder 2', emailVerifiedAt: new Date() } });
  type S = { name: string; owner: string; inc: any; hq: any; sector: any; tags?: any[]; summary: string; full: string; web: string; stage: any; raising: boolean; min?: number; max?: number; mode?: 'EXACT' | 'RANGE'; use?: string; traction?: string; metric?: [string, string, string]; team?: number };
  const list: S[] = [
    { name: 'Demo GridFlex OÜ (fictional)', owner: people.founder.id, inc: 'EE', hq: 'EE', sector: 'CLIMATE_ENERGY', tags: ['SOFTWARE_SAAS'], summary: 'Software that helps energy operators balance renewable supply with real-time demand.',
      full: 'Forecasting connected to flexible consumption and storage, giving grid operators a clear view of when and where the grid needs support.', web: 'https://example.com/gridflex', stage: 'SEED', raising: true, min: 1_200_000, max: 1_200_000, mode: 'EXACT', use: 'Product and growth', traction: 'Pilots with two regional operators', metric: ['ARR', '€220K', 'last 12 months'], team: 8 },
    { name: 'Demo PayBridge UAB (fictional)', owner: people.founder.id, inc: 'LT', hq: 'LT', sector: 'FINTECH', summary: 'A simpler way for small businesses to manage international payments.',
      full: 'Multi-currency accounts and payouts for SMEs trading across the EU and the UK.', web: 'https://example.com/paybridge', stage: 'PRE_SEED', raising: true, min: 400_000, max: 500_000, mode: 'RANGE', use: 'Licensing and first hires', team: 4 },
    { name: 'Demo CareLoop SIA (fictional)', owner: other.id, inc: 'LV', hq: 'LV', sector: 'HEALTH_LIFE_SCIENCES', summary: 'Connecting care teams around shared workflows and patient outcomes.',
      full: 'Care coordination software for clinics and home-care providers.', web: 'https://example.com/careloop', stage: 'SEED', raising: true, min: 900_000, max: 900_000, mode: 'EXACT', use: 'Expansion to Lithuania', team: 11 },
    { name: 'Demo FreightLens OÜ (fictional)', owner: other.id, inc: 'EE', hq: 'FI', sector: 'MOBILITY_LOGISTICS', tags: ['AI_DATA'], summary: 'Turning fragmented freight data into clearer planning decisions.',
      full: 'Analytics for mid-size freight forwarders.', web: 'https://example.com/freightlens', stage: 'SERIES_A', raising: true, min: 3_000_000, max: 4_000_000, mode: 'RANGE', use: 'Sales in the Nordics', team: 23 },
    { name: 'Demo AgriSense UAB (fictional)', owner: other.id, inc: 'LT', hq: 'LT', sector: 'FOOD_AGRICULTURE', summary: 'Soil sensors and yield forecasts for mid-size farms.',
      full: 'Hardware and software for precision agriculture.', web: 'https://example.com/agrisense', stage: 'SEED', raising: false, team: 9 },
  ];
  const ids: Record<string, string> = {};
  for (const s of list) {
    const p = await prisma.startupProfile.create({ data: { ownerUserId: s.owner, companyName: s.name, shortSummary: s.summary, fullDescription: s.full, website: s.web, companyContactEmail: `hello@${s.web.split('/').pop()}.example`,
      incorporationCountry: s.inc, headquartersCountry: s.hq, primarySector: s.sector, sectorTags: s.tags ?? [], visibilityStatus: 'ACTIVE', optedInAt: new Date(),
      linkedinCompanyUrl: `https://www.linkedin.com/company/${s.web.split('/').pop()}-demo`, contactPhone: '+370 600 00000' } });
    await prisma.fundraisingOpportunity.create({ data: { startupProfileId: p.id, stage: s.stage, fundraisingStatus: s.raising ? 'CURRENTLY_FUNDRAISING' : 'NOT_CURRENTLY_FUNDRAISING',
      amountMode: s.raising ? s.mode : null, amountMinEur: s.raising ? s.min : null, amountMaxEur: s.raising ? s.max : null, plannedUseOfFunds: s.use ?? null,
      tractionSummary: s.traction ?? null, tractionMetricLabel: s.metric?.[0] ?? null, tractionMetricValue: s.metric?.[1] ?? null, tractionPeriod: s.metric?.[2] ?? null, teamSize: s.team } });
    ids[s.name.split(' ')[1]!] = p.id;
  }
  const firm = await prisma.investorFirm.create({ data: { name: 'North Shore Ventures (fictional)', investorType: 'Seed fund', focusCountries: ['LT', 'LV', 'EE'], focusSectors: ['CLIMATE_ENERGY', 'FINTECH', 'SOFTWARE_SAAS'],
    focusStages: ['PRE_SEED', 'SEED'], checkSizeMinEur: 250_000, checkSizeMaxEur: 1_500_000, leadPreference: 'Leads or co-leads seed rounds', investmentThesis: 'B2B software and energy transition across Northern Europe.' } });
  await prisma.investorMembership.create({ data: { investorFirmId: firm.id, userId: people.investor.id, role: 'ADMIN', status: 'ACTIVE', joinedAt: new Date() } });
  // One pending request so the founder's inbox has something to decide.
  const opp = await prisma.fundraisingOpportunity.findFirstOrThrow({ where: { startupProfileId: ids.GridFlex, status: 'ACTIVE' } });
  await prisma.introductionRequest.create({ data: { startupProfileId: ids.GridFlex!, opportunityId: opp.id, investorFirmId: firm.id, requestedByUserId: people.investor.id,
    note: 'We invest in energy software across Northern Europe and would like to learn more about your approach.', expiresAt: addDays(new Date(), 14) } });
  await prisma.firmDailyRequestCount.create({ data: { investorFirmId: firm.id, localDate: vilniusDate(), count: 1 } });
  await prisma.candidateProspect.createMany({ data: [
    { companyName: 'Demo Fieldbyte UAB (fictional)', country: 'LT', website: 'https://fieldbyte.example', publicDescription: 'Field-service scheduling software.', sourceUrl: 'https://example.com/registry/fieldbyte', dateChecked: new Date() },
    { companyName: 'Demo Lumen Labs SIA (fictional)', country: 'LV', website: 'https://lumenlabs.example', publicDescription: 'Optical sensors for food processing.', sourceUrl: 'https://example.com/registry/lumen', dateChecked: new Date() },
  ] });
  return ids;
}
