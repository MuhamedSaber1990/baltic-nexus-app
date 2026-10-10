/**
 * Showcase sample data: organizations with trust scores, the people behind them and ideas on the Idea Panel.
 * Every organization name and person name ends with "(sample)", organizations are isSample, people use
 * @sample.balticnexus.invalid addresses (they can never sign in) and company codes start with 9999 (never a real company).
 *
 * Safe to run in any environment, repeatedly: earlier sample rows are replaced.
 *   node dist/seed/seed-showcase.js            create or refresh the sample data
 *   node dist/seed/seed-showcase.js --remove   delete every showcase sample row, and nothing else
 * Trust scores come from the same scoring code as the live trust service, so tiers and the "why this score" breakdown are genuine.
 */
import { pathToFileURL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { AccountType, FundingStage, IdeaKind, IdeaSectionKind, IdeaVisibility, OrgCategory, Prisma, Sector } from '../generated/prisma/client.js';
import { hashToken, newToken } from '../common/tokens.js';
import { FACT_FIELDS, resolveFacts, scoreOrganization, type SourceName } from '../trust/scoring.js';

export type ShowcaseDb = Prisma.TransactionClient;

/** Author of sample rows that must not point at a real person. */
export const SAMPLE_ACTOR = 'system:sample';
export const SAMPLE_EMAIL_DOMAIN = 'sample.balticnexus.invalid';
export const SAMPLE_SOURCE_URL = 'sample:showcase';
/** Showcase organizations' slugs start with this, which keeps them apart from other sample organizations (Go Vilnius institutions). */
export const SAMPLE_SLUG_PREFIX = 'sample-';
const VIDEO_URL = 'https://vimeo.com/76979871';

type OrgKey = 'amberline' | 'verdant' | 'angels' | 'ledgerly' | 'pulsewise' | 'saulegrid' | 'kryptis' | 'vilkas' | 'neris' | 'baltwood' | 'codeforge' | 'sostine';

interface SampleOrg {
  key: OrgKey; kind: OrgCategory; name: string; industry: string; city: string; country: string; sizeBucket: string; revenueBucket: string;
  description: string; marketResearch: string; competitors: string; traction: string;
  facts: { legalName: string; address: string; foundedAt: string; legalForm: string; employees: number; naceCode: string; vatCode: string };
  /** Whether the registry lists the company as active. Left out for a company registered too recently to appear. */
  registryActive: boolean;
  flags: string;
  /** [year, revenue, profit, employees] */
  financials: [number, number | null, number | null, number | null][];
  /** Confirmed as a member startup by the sample hub. */
  hubConfirmed?: boolean;
}

export const SAMPLE_ORGS: SampleOrg[] = [
  { key: 'amberline', kind: 'INVESTOR_FIRM', name: 'Amberline Capital (sample)', industry: 'Venture capital', city: 'Vilnius', country: 'Lithuania', sizeBucket: '11-50', revenueBucket: '1-10M',
    description: 'A Baltic seed fund backing B2B software and fintech founders from Vilnius, Riga and Tallinn. First cheques of EUR 250k to 1.5M, with follow-on reserves for the best performers.',
    marketResearch: 'Baltic startups raised roughly EUR 1 billion a year recently, but seed rounds below EUR 2M remain underserved by local funds. Most international funds only engage from Series A, leaving a gap our fund is designed to fill.',
    competitors: 'Other regional seed funds and active angel networks. We differentiate with a dedicated platform team that helps portfolio companies hire senior engineers and enter Nordic markets.',
    traction: 'Fund I is fully deployed across 21 companies, with three follow-on rounds led by international Series A investors. Fund II held its first close in 2025.',
    facts: { legalName: 'UAB Amberline Capital (sample)', address: 'Konstitucijos pr. 7, Vilnius', foundedAt: '2017-03-14', legalForm: 'Private limited company (UAB)', employees: 11, naceCode: '66.30 Fund management activities', vatCode: 'LT999900000011' },
    registryActive: true, flags: 'none',
    financials: [[2023, 1_100_000, 210_000, 9], [2024, 1_250_000, 180_000, 10], [2025, 1_240_000, -50_000, 11]] },
  { key: 'verdant', kind: 'INVESTOR_FIRM', name: 'Verdant North Ventures (sample)', industry: 'Climate venture capital', city: 'Riga', country: 'Latvia', sizeBucket: '1-10', revenueBucket: '<1M',
    description: 'A climate-focused venture fund investing in energy, industrial decarbonisation and circular materials across the Baltics and Nordics.',
    marketResearch: 'EU climate targets and the Baltic exit from Russian energy created strong demand for grid flexibility, storage and efficiency solutions. Specialised climate capital in the region is still thin compared with the Nordics.',
    competitors: 'Nordic climate funds and corporate venture arms of utilities. We co-invest with them and bring early pilots with Baltic industrial partners.',
    traction: 'Eight investments to date, two of them in grid software. Our LP base includes two family offices and a regional development bank.',
    facts: { legalName: 'SIA Verdant North Ventures (sample)', address: 'Brīvības iela 40, Riga', foundedAt: '2022-05-02', legalForm: 'Limited liability company (SIA)', employees: 6, naceCode: '64.30 Trusts, funds and similar financial entities', vatCode: 'LV99990000002' },
    registryActive: true, flags: 'none',
    financials: [[2023, 420_000, -100_000, 4], [2024, 610_000, 20_000, 5], [2025, 520_000, -80_000, 6]] },
  { key: 'angels', kind: 'INVESTOR_FIRM', name: 'Gediminas Angels (sample)', industry: 'Angel investing', city: 'Vilnius', country: 'Lithuania', sizeBucket: '1-10', revenueBucket: '<1M',
    description: 'An angel syndicate of 60 founders and operators who invest together in pre-seed and seed rounds of Lithuanian startups.',
    marketResearch: 'The number of active angels in Lithuania has doubled in five years, driven by exits and stock option liquidity. Syndicates let them write meaningful cheques with shared due diligence.',
    competitors: 'Other Baltic angel networks and online syndicate platforms. Our members bring hands-on operating experience in fintech, gaming and SaaS.',
    traction: 'EUR 4.2M invested in 34 startups since 2019; average syndicate ticket EUR 180k. Four portfolio companies have since raised Series A.',
    facts: { legalName: 'MB Gediminas Angels (sample)', address: 'Gedimino pr. 20, Vilnius', foundedAt: '2019-09-01', legalForm: 'Small partnership (MB)', employees: 3, naceCode: '64.99 Other financial service activities', vatCode: 'LT999900000033' },
    registryActive: true, flags: 'none',
    financials: [[2023, 90_000, 10_000, 2], [2024, 120_000, 20_000, 3], [2025, 160_000, -15_000, 3]] },
  { key: 'ledgerly', kind: 'STARTUP', name: 'Ledgerly (sample)', industry: 'Fintech', city: 'Vilnius', country: 'Lithuania', sizeBucket: '11-50', revenueBucket: '1-10M', hubConfirmed: true,
    description: 'Cash-flow forecasting and invoice financing for small and medium manufacturers, built on live accounting data.',
    marketResearch: 'Over 30,000 small manufacturers in the Baltics wait 45-70 days to be paid, and banks rarely lend against invoices under EUR 50k. Embedded finance in accounting tools is growing above 25% a year in Europe.',
    competitors: 'Traditional factoring from banks and pan-European invoice-finance platforms. We decide in minutes using accounting data instead of paperwork, and price risk per invoice.',
    traction: 'EUR 1.7M revenue in 2025, 410 paying companies, EUR 38M of invoices financed with a default rate below 0.6%.',
    facts: { legalName: 'UAB Ledgerly (sample)', address: 'Žalgirio g. 90, Vilnius', foundedAt: '2021-02-10', legalForm: 'Private limited company (UAB)', employees: 24, naceCode: '64.92 Other credit granting', vatCode: 'LT999900000044' },
    registryActive: true, flags: 'none',
    financials: [[2023, 380_000, -420_000, 14], [2024, 910_000, -350_000, 19], [2025, 1_740_000, -120_000, 24]] },
  { key: 'pulsewise', kind: 'STARTUP', name: 'Pulsewise (sample)', industry: 'Healthtech', city: 'Kaunas', country: 'Lithuania', sizeBucket: '11-50', revenueBucket: '<1M', hubConfirmed: true,
    description: 'Remote monitoring for heart-failure patients after hospital discharge, combining a wearable patch with nurse-led triage software.',
    marketResearch: 'Heart failure affects about 15 million people in Europe and roughly one in four patients is readmitted within 30 days. Payers in the Nordics and Germany now reimburse remote monitoring.',
    competitors: 'Hospital telemetry vendors and general-purpose wearables. Our triage model is trained on Baltic clinical data and integrates with hospital information systems used in the region.',
    traction: 'Two hospital pilots in Kaunas and Vilnius with 600 enrolled patients; 31% fewer readmissions in the first cohort. CE marking (class IIa) in progress.',
    facts: { legalName: 'UAB Pulsewise (sample)', address: 'Savanorių pr. 192, Kaunas', foundedAt: '2023-04-18', legalForm: 'Private limited company (UAB)', employees: 12, naceCode: '62.01 Computer programming activities', vatCode: 'LT999900000055' },
    registryActive: true, flags: 'none',
    financials: [[2023, null, -150_000, 5], [2024, 120_000, -310_000, 9], [2025, 330_000, -280_000, 12]] },
  { key: 'saulegrid', kind: 'STARTUP', name: 'Saulegrid (sample)', industry: 'Climate and energy', city: 'Vilnius', country: 'Lithuania', sizeBucket: '1-10', revenueBucket: 'undisclosed',
    description: 'Shared batteries for apartment blocks with rooftop solar, so residents use more of their own power and earn from grid services.',
    marketResearch: 'Lithuania has more than 30,000 multi-apartment buildings, and rooftop solar on them is growing fast after renovation programmes. Shared storage and grid services remain almost unused in this segment.',
    competitors: 'Home battery installers and utility demand-response programmes. None targets apartment associations with a shared asset and a simple revenue split.',
    traction: 'Founded in late 2025; first building pilot signed in Žirmūnai, two more associations in talks. Not registered long enough to have a registry record or yearly accounts.',
    facts: { legalName: 'UAB Saulegrid (sample)', address: 'Žirmūnų g. 68, Vilnius', foundedAt: '2025-11-20', legalForm: 'Private limited company (UAB)', employees: 4, naceCode: '35.14 Trade of electricity', vatCode: 'LT999900000066' },
    registryActive: false, flags: 'none',
    financials: [[2025, null, -40_000, 3]] },
  { key: 'kryptis', kind: 'STARTUP', name: 'Kryptis AI (sample)', industry: 'AI and data', city: 'Vilnius', country: 'Lithuania', sizeBucket: '1-10', revenueBucket: '<1M',
    description: 'Demand forecasting for distributors and retailers that learns from sales, weather, promotions and local events.',
    marketResearch: 'Mid-sized Baltic distributors still plan stock in spreadsheets, writing off 3-6% of perishable goods. Forecasting tools from global vendors are priced for enterprises with data teams.',
    competitors: 'Enterprise planning suites and in-house analysts. We connect to common Baltic ERP systems in a day and show the forecast error openly every week.',
    traction: 'EUR 390k revenue in 2025 from 17 customers, including two national grocery distributors; average forecast error down from 31% to 18%.',
    facts: { legalName: 'UAB Kryptis AI (sample)', address: 'Antakalnio g. 17, Vilnius', foundedAt: '2022-01-24', legalForm: 'Private limited company (UAB)', employees: 9, naceCode: '62.01 Computer programming activities', vatCode: 'LT999900000077' },
    registryActive: true, flags: 'none',
    financials: [[2023, 50_000, -200_000, 5], [2024, 260_000, -180_000, 7], [2025, 390_000, -60_000, 9]] },
  { key: 'vilkas', kind: 'BUSINESS', name: 'Vilkas Logistics (sample)', industry: 'Logistics', city: 'Vilnius', country: 'Lithuania', sizeBucket: '201-1000', revenueBucket: '10-50M',
    description: 'Road freight and contract logistics between the Baltics, Poland and Scandinavia, with 40,000 m² of warehouses near Vilnius and Kaunas.',
    marketResearch: 'The Baltic corridor is gaining volume as Rail Baltica and new Nordic supply chains shift freight. Shippers increasingly ask for low-emission transport and real-time visibility.',
    competitors: 'Large pan-European forwarders and local trucking companies. We combine own warehouses with a modern fleet and open APIs for shippers.',
    traction: 'Revenue grew 24% in 2025 to EUR 27M; 140 trucks, 18 of them electric or biogas. Running two pilots with startups on route optimisation and cold-chain sensors.',
    facts: { legalName: 'UAB Vilkas Logistics (sample)', address: 'Pramonės pr. 15, Vilnius', foundedAt: '2004-06-01', legalForm: 'Private limited company (UAB)', employees: 262, naceCode: '49.41 Freight transport by road', vatCode: 'LT999900000088' },
    registryActive: true, flags: 'none',
    financials: [[2023, 18_400_000, 1_100_000, 210], [2024, 21_900_000, 1_600_000, 236], [2025, 27_100_000, 2_300_000, 262]] },
  { key: 'neris', kind: 'BUSINESS', name: 'Neris Bank Innovation Lab (sample)', industry: 'Banking', city: 'Vilnius', country: 'Lithuania', sizeBucket: '1000+', revenueBucket: '50M+',
    description: 'The corporate innovation team of a Baltic retail bank. We run paid pilots with startups in payments, lending, fraud prevention and customer experience.',
    marketResearch: 'Baltic banks face open-banking competition and rising fraud losses, while customers expect app-first service. Partnering with startups is faster than building every capability in-house.',
    competitors: 'Innovation programmes at other Nordic and Baltic banks. Our advantage is a 12-week pilot track with a dedicated budget and a fast vendor-approval process.',
    traction: '14 startup pilots since 2023, five of them now in production contracts. The lab sponsors a fintech track at the city startup hub.',
    facts: { legalName: 'AB Neris Bank (sample)', address: 'Konstitucijos pr. 21, Vilnius', foundedAt: '1996-09-01', legalForm: 'Public limited company (AB)', employees: 1580, naceCode: '64.19 Other monetary intermediation', vatCode: 'LT999900000099' },
    registryActive: true, flags: 'none',
    financials: [[2023, 412_000_000, 138_000_000, 1450], [2024, 447_000_000, 151_000_000, 1520], [2025, 452_000_000, 149_000_000, 1580]] },
  { key: 'baltwood', kind: 'BUSINESS', name: 'Baltwood Manufacturing (sample)', industry: 'Manufacturing', city: 'Kaunas', country: 'Lithuania', sizeBucket: '201-1000', revenueBucket: '10-50M',
    description: 'Engineered wood products and cross-laminated timber panels for Nordic construction, made in Kaunas.',
    marketResearch: 'Timber construction in the Nordics is growing about 10% a year as building codes favour low-carbon materials. Lithuania is a leading furniture and wood-products exporter.',
    competitors: 'Austrian and Scandinavian panel producers. We compete on lead time to Nordic sites and on custom panel sizes.',
    traction: 'EUR 33.5M revenue in 2025, 70% exported. Testing a recyclable binder and robotic quality inspection with two Lithuanian startups.',
    facts: { legalName: 'UAB Baltwood Manufacturing (sample)', address: 'Pramonės pr. 8, Kaunas', foundedAt: '2009-03-03', legalForm: 'Private limited company (UAB)', employees: 371, naceCode: '16.21 Manufacture of veneer sheets and wood-based panels', vatCode: 'LT999900000100' },
    registryActive: true, flags: 'none',
    financials: [[2023, 34_200_000, 2_900_000, 380], [2024, 31_800_000, 1_200_000, 365], [2025, 33_500_000, 1_800_000, 371]] },
  { key: 'codeforge', kind: 'BUSINESS', name: 'Codeforge Baltic (sample)', industry: 'Software services', city: 'Tallinn', country: 'Estonia', sizeBucket: '11-50', revenueBucket: '1-10M',
    description: 'A software development consultancy building web and mobile products for Nordic clients, with teams in Tallinn and Vilnius.',
    marketResearch: 'Nordic companies outsource development to the Baltics for time-zone and language fit. Demand for general web projects has softened while data and AI work grows.',
    competitors: 'Larger Baltic outsourcing firms and freelancers. We are refocusing on data engineering projects.',
    traction: 'Revenue fell from EUR 4.1M to 3.1M over two years as two large clients left. A restructuring plan is under way. This sample shows how a negative flag affects the score.',
    facts: { legalName: 'Codeforge Baltic OÜ (sample)', address: 'Narva mnt 5, Tallinn', foundedAt: '2013-08-12', legalForm: 'Private limited company (OÜ)', employees: 41, naceCode: '62.01 Computer programming activities', vatCode: 'EE999900000111' },
    registryActive: true, flags: 'tax_debt',
    financials: [[2023, 4_100_000, 300_000, 52], [2024, 3_600_000, -200_000, 47], [2025, 3_100_000, -400_000, 41]] },
  { key: 'sostine', kind: 'STARTUP_HUB', name: 'Sostinė Startup Hub (sample)', industry: 'Startup ecosystem', city: 'Vilnius', country: 'Lithuania', sizeBucket: '11-50', revenueBucket: '1-10M',
    description: 'A Vilnius tech park and accelerator: coworking for 400 people, a 12-week accelerator twice a year and a network of corporate pilot partners.',
    marketResearch: 'Vilnius hosts over 1,000 startups, and founders consistently rank access to corporate pilots and investors as their top needs. Hubs that broker both see higher graduate funding rates.',
    competitors: 'Other accelerators and coworking spaces in Vilnius and Kaunas. We run sector tracks with corporate sponsors and confirm member startups on Baltic Nexus.',
    traction: '160 startups accelerated since 2016; graduates raised EUR 210M in total. Current tracks: fintech, health and climate.',
    facts: { legalName: 'VšĮ Sostinė Startup Hub (sample)', address: 'Saulėtekio al. 15, Vilnius', foundedAt: '2016-05-10', legalForm: 'Public institution (VšĮ)', employees: 35, naceCode: '70.22 Business and other management consultancy', vatCode: 'LT999900000122' },
    registryActive: true, flags: 'none',
    financials: [[2023, 1_900_000, 80_000, 31], [2024, 2_100_000, 110_000, 33], [2025, 2_200_000, 90_000, 35]] },
];

interface SamplePerson {
  key: string; name: string; org: OrgKey; role: 'ADMIN' | 'MEMBER'; title: string; accountType: AccountType; verifiedInvestor?: boolean;
  headline: string; bio: string; industry: string; interests: string[]; goals: string[];
}

export const SAMPLE_PEOPLE: SamplePerson[] = [
  { key: 'ruta', name: 'Rūta Kazlauskienė', org: 'amberline', role: 'ADMIN', title: 'Managing Partner', accountType: 'INVESTOR', verifiedInvestor: true,
    headline: 'Managing Partner at a Baltic seed fund', bio: 'Former founder and operator. Invests in B2B software and fintech at seed.', industry: 'Venture capital',
    interests: ['Fundraising and investment', 'Fintech', 'Software and SaaS'], goals: ['INVEST', 'MENTOR'] },
  { key: 'jonas', name: 'Jonas Petrauskas', org: 'amberline', role: 'MEMBER', title: 'Investment Associate', accountType: 'INVESTOR',
    headline: 'Investment Associate, seed stage', bio: 'Sources and evaluates seed deals across the Baltics.', industry: 'Venture capital',
    interests: ['Fundraising and investment', 'AI and data', 'Software and SaaS'], goals: ['INVEST', 'LEARN'] },
  { key: 'elina', name: 'Elīna Ozola', org: 'verdant', role: 'ADMIN', title: 'General Partner', accountType: 'INVESTOR', verifiedInvestor: true,
    headline: 'General Partner at a climate VC', bio: 'Energy engineer turned investor. Looks for grid, storage and industrial decarbonisation teams.', industry: 'Venture capital',
    interests: ['Climate, energy, and sustainability', 'Fundraising and investment', 'Manufacturing, robotics, and hardware'], goals: ['INVEST', 'PARTNERSHIPS'] },
  { key: 'marius', name: 'Marius Jankauskas', org: 'angels', role: 'ADMIN', title: 'Syndicate Lead', accountType: 'INVESTOR',
    headline: 'Angel investor and syndicate lead', bio: 'Two exits in e-commerce software. Leads pre-seed rounds for first-time founders.', industry: 'Angel investing',
    interests: ['Fundraising and investment', 'Consumer, retail, and marketplaces', 'Community and networking'], goals: ['INVEST', 'MENTOR'] },
  { key: 'aiste', name: 'Aistė Vaitkutė', org: 'ledgerly', role: 'ADMIN', title: 'CEO and Co-founder', accountType: 'STARTUP',
    headline: 'Fintech founder: finance for manufacturers', bio: 'Ex-credit risk lead at a Nordic bank. Building faster working capital for small manufacturers.', industry: 'Fintech',
    interests: ['Fintech', 'Fundraising and investment', 'Manufacturing, robotics, and hardware'], goals: ['RAISE_FUNDING', 'FIND_CUSTOMERS'] },
  { key: 'domantas', name: 'Domantas Stankevičius', org: 'ledgerly', role: 'MEMBER', title: 'CTO and Co-founder', accountType: 'STARTUP',
    headline: 'CTO building risk models and payment rails', bio: 'Backend and security engineer with ten years in payments.', industry: 'Fintech',
    interests: ['Fintech', 'Cybersecurity', 'AI and data'], goals: ['HIRE', 'LICENSE_TECHNOLOGY'] },
  { key: 'gintare', name: 'Gintarė Paulauskaitė', org: 'pulsewise', role: 'ADMIN', title: 'CEO', accountType: 'STARTUP',
    headline: 'Healthtech CEO: remote cardiac monitoring', bio: 'Cardiologist by training, now building remote care for heart-failure patients.', industry: 'Healthtech',
    interests: ['Health and life sciences', 'AI and data', 'Fundraising and investment'], goals: ['RAISE_FUNDING', 'FIND_PILOT_PARTNERS'] },
  { key: 'lukas', name: 'Lukas Žukauskas', org: 'saulegrid', role: 'ADMIN', title: 'CEO and Co-founder', accountType: 'STARTUP',
    headline: 'Founder: shared solar storage for apartment blocks', bio: 'Previously ran renovation projects for apartment associations in Vilnius.', industry: 'Energy',
    interests: ['Climate, energy, and sustainability', 'Fundraising and investment'], goals: ['RAISE_FUNDING', 'FIND_PILOT_PARTNERS'] },
  { key: 'ieva', name: 'Ieva Butkutė', org: 'saulegrid', role: 'MEMBER', title: 'Co-founder and Inventor', accountType: 'ENTREPRENEUR',
    headline: 'Power electronics engineer and inventor', bio: 'Holds a patent application on battery module design; open to licensing.', industry: 'Energy',
    interests: ['Climate, energy, and sustainability', 'Manufacturing, robotics, and hardware', 'Mobility and logistics'], goals: ['LICENSE_TECHNOLOGY', 'FIND_COFOUNDER'] },
  { key: 'paulius', name: 'Paulius Navickas', org: 'kryptis', role: 'ADMIN', title: 'CEO', accountType: 'STARTUP',
    headline: 'Demand forecasting for distributors', bio: 'Data scientist; previously led analytics at a grocery chain.', industry: 'AI and data',
    interests: ['AI and data', 'Consumer, retail, and marketplaces', 'Mobility and logistics'], goals: ['RAISE_FUNDING', 'FIND_CUSTOMERS'] },
  { key: 'greta', name: 'Greta Rimkutė', org: 'kryptis', role: 'MEMBER', title: 'CTO', accountType: 'STARTUP',
    headline: 'ML engineer, computer vision and forecasting', bio: 'Builds the forecasting platform and a new shelf-vision product.', industry: 'AI and data',
    interests: ['AI and data', 'Software and SaaS'], goals: ['HIRE', 'FIND_PILOT_PARTNERS'] },
  { key: 'tomas', name: 'Tomas Urbonas', org: 'vilkas', role: 'ADMIN', title: 'Head of Partnerships', accountType: 'BUSINESS',
    headline: 'Partnerships at a Baltic logistics group', bio: 'Looks for startups in route optimisation, cold chain and low-emission transport.', industry: 'Logistics',
    interests: ['Mobility and logistics', 'Climate, energy, and sustainability'], goals: ['OFFER_PILOTS', 'FIND_SUPPLIERS'] },
  { key: 'laura', name: 'Laura Mockutė', org: 'neris', role: 'ADMIN', title: 'Head of Innovation', accountType: 'BUSINESS',
    headline: 'Runs startup pilots at a Baltic bank', bio: 'Leads the bank\'s 12-week pilot programme for fintech and fraud-prevention startups.', industry: 'Banking',
    interests: ['Fintech', 'Cybersecurity', 'AI and data'], goals: ['OFFER_PILOTS', 'PARTNERSHIPS'] },
  { key: 'andrius', name: 'Andrius Kairys', org: 'baltwood', role: 'ADMIN', title: 'COO', accountType: 'BUSINESS',
    headline: 'Operations at a timber panel manufacturer', bio: 'Interested in robotics, quality inspection and recyclable materials.', industry: 'Manufacturing',
    interests: ['Manufacturing, robotics, and hardware', 'Climate, energy, and sustainability'], goals: ['OFFER_PILOTS', 'ACQUIRE_TECHNOLOGY'] },
  { key: 'karl', name: 'Karl Tamm', org: 'codeforge', role: 'ADMIN', title: 'Managing Director', accountType: 'BUSINESS',
    headline: 'Software consultancy, Tallinn and Vilnius', bio: 'Refocusing the company on data engineering for Nordic clients.', industry: 'Software services',
    interests: ['Software and SaaS', 'AI and data'], goals: ['FIND_CUSTOMERS', 'EXPAND_TO_BALTICS'] },
  { key: 'egle', name: 'Eglė Sabonienė', org: 'sostine', role: 'ADMIN', title: 'Programme Director', accountType: 'BUSINESS',
    headline: 'Accelerator programme director in Vilnius', bio: 'Runs the fintech, health and climate tracks and connects startups with corporate pilots.', industry: 'Startup ecosystem',
    interests: ['Community and networking', 'Policy and ecosystem', 'Fundraising and investment'], goals: ['MENTOR', 'PARTNERSHIPS'] },
];

type Sections = Record<IdeaSectionKind, string>;
interface SampleIdea {
  author: string; kind: IdeaKind; visibility: IdeaVisibility; sector: Sector; sectorTags: Sector[]; stage: FundingStage | null;
  raising: boolean; amountMinEur?: number; amountMaxEur?: number; useOfFunds?: string; tractionSummary?: string; teamSize: number;
  patentStatus?: 'FILED' | 'GRANTED'; patentNumber?: string; summary: string; title: string; fullDescription: string;
  /** Also lock MARKET_RESEARCH (FINANCIALS, DESIGN_DOC and PORTFOLIO are always locked). */
  lockMarket: boolean; daysAgo: number; sections: Sections;
}

export const ALWAYS_LOCKED: IdeaSectionKind[] = ['FINANCIALS', 'DESIGN_DOC', 'PORTFOLIO'];

export const SAMPLE_IDEAS: SampleIdea[] = [
  { author: 'aiste', kind: 'PITCH', visibility: 'PUBLIC', sector: 'FINTECH', sectorTags: ['SOFTWARE_SAAS', 'MANUFACTURING_HARDWARE'], stage: 'SERIES_A',
    raising: true, amountMinEur: 3_000_000, amountMaxEur: 4_500_000, teamSize: 24, lockMarket: false, daysAgo: 3,
    summary: 'Invoice financing for small manufacturers, decided in minutes from live accounting data. Profitable unit economics, default rate below 0.6%.',
    useOfFunds: 'Credit facility for receivables, expansion to Poland and Finland, and a risk team of four.',
    tractionSummary: 'EUR 1.7M revenue in 2025, growing 90% a year; 410 paying companies and EUR 38M of invoices financed.',
    title: 'Series A: invoice finance for Baltic manufacturers', fullDescription: 'We connect to the accounting systems small manufacturers already use, score each invoice in minutes and advance up to 90% of its value. Revenue comes from a fee per financed invoice and a SaaS subscription for cash-flow forecasting.',
    sections: {
      PROBLEM: 'Small manufacturers wait 45-70 days to be paid while paying suppliers and salaries on time. Banks rarely finance single invoices under EUR 50k, and factoring paperwork takes weeks.',
      SOLUTION: 'A web app that reads live accounting data, forecasts cash flow and offers financing on any outstanding invoice. Decisions take minutes and money arrives the same day.',
      MONETIZATION: 'A 1.2-2.5% fee per financed invoice, plus a EUR 49-199 monthly subscription for the forecasting tools. Gross margin after funding costs is 58%.',
      MARKET_RESEARCH: 'Over 30,000 small manufacturers in the Baltics and 180,000 in Poland and Finland fit our profile. Embedded invoice finance in Europe grows above 25% a year; we surveyed 120 customers and 74% use us monthly.',
      DESIGN_DOC: 'Architecture: event-sourced ledger, risk engine scoring 140 features per invoice, open-banking payment initiation. Full design document available on request.',
      FINANCIALS: '2023: EUR 0.38M revenue; 2024: EUR 0.91M; 2025: EUR 1.74M, net loss EUR 0.12M. Break-even expected in Q3 2026. Plan for 2027: EUR 6M revenue.',
      PORTFOLIO: 'Case studies: a furniture maker in Kaunas cut its overdraft by 70%; a metalworks in Šiauliai financed EUR 2.1M of export invoices in one year.',
      PITCH_VIDEO: 'Three-minute product walkthrough and team introduction.',
    } },
  { author: 'paulius', kind: 'PITCH', visibility: 'PUBLIC', sector: 'AI_DATA', sectorTags: ['MOBILITY_LOGISTICS', 'CONSUMER_RETAIL'], stage: 'SEED',
    raising: true, amountMinEur: 900_000, amountMaxEur: 1_300_000, teamSize: 9, lockMarket: true, daysAgo: 6,
    summary: 'Demand forecasting for mid-sized distributors that learns from sales, weather, promotions and local events, connected to common Baltic ERP systems in a day.',
    useOfFunds: 'Sales team for Poland and the Nordics, two more ERP integrations, and a customer success lead.',
    tractionSummary: 'EUR 390k revenue in 2025 from 17 customers; average forecast error down from 31% to 18% and perishable write-offs cut by a third.',
    title: 'Seed round: demand forecasting for distributors', fullDescription: 'Our forecasting service plugs into ERP and point-of-sale data and suggests daily orders per product and warehouse. Customers pay per location; the model retrains nightly.',
    sections: {
      PROBLEM: 'Mid-sized distributors still plan stock in spreadsheets and write off 3-6% of perishable goods every year, while popular items run out during promotions.',
      SOLUTION: 'A forecasting service that combines sales history with weather, promotions, holidays and local events, and proposes daily orders that buyers can accept with one click.',
      MONETIZATION: 'Subscription per warehouse or store location (EUR 300-900 per month), with an onboarding fee for custom integrations. Net revenue retention is 128%.',
      MARKET_RESEARCH: 'About 2,400 distributors in the Baltics and Poland have EUR 10-200M revenue. Interviews with 40 buyers showed that spreadsheet planning is the norm in 80% of them.',
      DESIGN_DOC: 'Gradient-boosted and temporal models per product family, feature store on PostgreSQL, connectors for the three most common Baltic ERP systems.',
      FINANCIALS: '2024: EUR 0.26M revenue; 2025: EUR 0.39M, net loss EUR 0.06M. Plan: EUR 1.1M in 2026 with 40 customers.',
      PORTFOLIO: 'Customer references from two national grocery distributors and a pharmacy chain, with before-and-after forecast accuracy.',
      PITCH_VIDEO: 'Demo of a buyer accepting the morning order proposal.',
    } },
  { author: 'gintare', kind: 'PITCH', visibility: 'PUBLIC', sector: 'HEALTH_LIFE_SCIENCES', sectorTags: ['AI_DATA'], stage: 'SEED',
    raising: true, amountMinEur: 1_500_000, amountMaxEur: 2_000_000, teamSize: 12, lockMarket: false, daysAgo: 9,
    summary: 'Remote monitoring for heart-failure patients after discharge: a wearable patch plus nurse triage software that flags decline days before readmission.',
    useOfFunds: 'CE marking (class IIa), a multi-centre clinical study, and the first reimbursement contracts in the Nordics.',
    tractionSummary: 'Two hospital pilots with 600 enrolled patients; 31% fewer 30-day readmissions in the first cohort.',
    title: 'Seed round: remote heart-failure monitoring', fullDescription: 'Patients wear a chest patch for 90 days after discharge. Our triage software ranks patients by risk each morning so one nurse can follow 150 patients.',
    sections: {
      PROBLEM: 'One in four heart-failure patients is readmitted within 30 days of discharge. Hospitals lack staff to follow patients at home, and warning signs are missed.',
      SOLUTION: 'A wearable patch records heart rhythm, breathing and fluid status. Triage software ranks patients by risk each morning and nurses call those who need attention.',
      MONETIZATION: 'Per-patient fee per monitoring episode (EUR 450 for 90 days), paid by hospitals or insurers under remote-monitoring reimbursement codes.',
      MARKET_RESEARCH: 'About 15 million Europeans live with heart failure. Germany, Finland and Denmark already reimburse remote monitoring; Lithuania plans to from 2027.',
      DESIGN_DOC: 'Patch hardware from a contract manufacturer, signal pipeline on certified cloud infrastructure, triage model validated on 1,800 patient-months of data.',
      FINANCIALS: '2024: EUR 0.12M revenue; 2025: EUR 0.33M, net loss EUR 0.28M. Expected EUR 2.4M revenue by 2028 with three reimbursement contracts.',
      PORTFOLIO: 'Pilot results from two hospitals, clinical advisory board letters, and the CE technical file outline.',
      PITCH_VIDEO: 'A nurse shows the morning triage list and a patient call.',
    } },
  { author: 'lukas', kind: 'PITCH', visibility: 'UNLISTED', sector: 'CLIMATE_ENERGY', sectorTags: ['SOFTWARE_SAAS'], stage: 'PRE_SEED',
    raising: true, amountMinEur: 350_000, amountMaxEur: 500_000, teamSize: 4, lockMarket: true, daysAgo: 2,
    summary: 'Shared batteries for apartment blocks with rooftop solar: residents use more of their own power and the building earns from grid balancing services.',
    useOfFunds: 'Three building installations, grid-services certification and a part-time sales lead for apartment associations.',
    tractionSummary: 'First building pilot signed in Vilnius; two more apartment associations in talks.',
    title: 'Pre-seed: shared storage for apartment blocks', fullDescription: 'We install, own and operate a shared battery for the building. Residents get cheaper evening power; we earn from grid balancing and split the revenue with the association.',
    sections: {
      PROBLEM: 'Apartment blocks that installed rooftop solar export most of it at midday for little money, then buy power back in the evening at peak prices.',
      SOLUTION: 'A shared battery in the building plus software that charges it from the roof, discharges it in the evening and sells flexibility to the grid operator.',
      MONETIZATION: 'Energy-as-a-service contract with the apartment association (10 years) and revenue from balancing markets, split 70/30 with the association.',
      MARKET_RESEARCH: 'Lithuania has more than 30,000 multi-apartment buildings; about 2,000 have or plan rooftop solar under renovation programmes.',
      DESIGN_DOC: 'Battery container sizing, safety concept approved by the fire service, and the control software architecture.',
      FINANCIALS: 'Pilot building payback in 6.5 years at current prices. Plan: 40 buildings by 2028, EUR 1.8M yearly revenue.',
      PORTFOLIO: 'Pilot agreement with the first apartment association and letters of intent from two more.',
      PITCH_VIDEO: 'Two-minute explainer filmed on the pilot rooftop.',
    } },
  { author: 'greta', kind: 'PITCH', visibility: 'PUBLIC', sector: 'CONSUMER_RETAIL', sectorTags: ['AI_DATA'], stage: 'PRE_SEED',
    raising: true, amountMinEur: 400_000, amountMaxEur: 600_000, teamSize: 3, lockMarket: false, daysAgo: 14,
    summary: 'Shelf cameras for small grocery stores that spot empty shelves and wrong price tags, priced for shops with one to twenty locations.',
    useOfFunds: 'Hardware batch of 300 cameras, pilot rollout in 30 stores and one retail sales hire.',
    tractionSummary: 'Prototype running in four stores in Vilnius; out-of-stock time cut by 40% in the first month.',
    title: 'Pre-seed: shelf vision for small grocers', fullDescription: 'Low-cost cameras photograph shelves every 15 minutes; a vision model detects gaps and price-tag mismatches and sends tasks to staff phones.',
    sections: {
      PROBLEM: 'Small grocers lose 4-8% of sales to empty shelves and spend hours checking price tags by hand. Shelf-monitoring systems are built for large chains.',
      SOLUTION: 'Clip-on battery cameras and a vision model that sends staff a short task list: refill this shelf, fix this tag.',
      MONETIZATION: 'Hardware at cost plus EUR 6 per camera per month. A typical store needs 20-40 cameras.',
      MARKET_RESEARCH: 'About 9,000 independent and small-chain grocery stores in the Baltics and Poland. Store owners we interviewed valued saved staff hours above anything else.',
      DESIGN_DOC: 'Camera hardware specification, on-device compression, and the detection model trained on 120,000 labelled shelf images.',
      FINANCIALS: 'Unit cost per camera EUR 38. Break-even per store after 7 months. Plan: 300 stores by end of 2027.',
      PORTFOLIO: 'Before-and-after photos and stock reports from the four pilot stores.',
      PITCH_VIDEO: 'A store manager walks through a morning with the task list.',
    } },
  { author: 'ieva', kind: 'PATENT', visibility: 'PUBLIC', sector: 'MANUFACTURING_HARDWARE', sectorTags: ['CLIMATE_ENERGY'], stage: null,
    raising: false, teamSize: 2, patentStatus: 'FILED', patentNumber: 'LT2025-99901', lockMarket: true, daysAgo: 20,
    summary: 'A battery module design that lets used electric-vehicle cells be swapped one by one without welding, for second-life stationary storage. Open to licensing.',
    tractionSummary: 'Working prototype with 48 second-life cells; patent application filed in Lithuania with a European filing planned.',
    title: 'Patent: weld-free modular battery pack for second-life cells', fullDescription: 'Spring-loaded busbars and a clamped cell holder replace welded connections, so individual cells can be tested and replaced on site.',
    sections: {
      PROBLEM: 'Second-life storage built from used EV cells is cheap, but welded packs mean one weak cell forces replacing a whole module.',
      SOLUTION: 'A clamped cell holder with spring-loaded busbars: cells are inserted and removed by hand, and each cell is monitored individually.',
      MONETIZATION: 'Licensing to battery integrators: an upfront fee plus a royalty per kWh produced. Open to selling the patent outright.',
      MARKET_RESEARCH: 'Europe will retire over 1 million EV batteries a year by 2030. Integrators we spoke with cite cell variation as the main cost of second-life packs.',
      DESIGN_DOC: 'Mechanical drawings, contact resistance measurements and thermal test results for the 48-cell prototype.',
      FINANCIALS: 'Prototype cost EUR 2,100. Estimated pack cost saving of 18% versus welded designs at 1,000 units a year.',
      PORTFOLIO: 'The patent application text and test reports from the university laboratory.',
      PITCH_VIDEO: 'Video of a cell swap taking under one minute.',
    } },
  { author: 'domantas', kind: 'PATENT', visibility: 'PUBLIC', sector: 'CYBERSECURITY', sectorTags: ['FINTECH'], stage: null,
    raising: false, teamSize: 3, patentStatus: 'GRANTED', patentNumber: 'LT2024-99902', lockMarket: true, daysAgo: 30,
    summary: 'A granted method for detecting invoice fraud by comparing an invoice with the supplier’s past documents and payment patterns, without sharing raw data between parties.',
    tractionSummary: 'In production since 2024 on 160,000 invoices; caught 23 attempted fraud cases worth EUR 1.1M.',
    title: 'Patent: privacy-preserving invoice fraud detection', fullDescription: 'Each party computes document fingerprints locally; only fingerprints are compared. Suitable for banks, factoring companies and accounting platforms.',
    sections: {
      PROBLEM: 'Fake and altered invoices cost European businesses billions a year. Checking them needs data from several parties who cannot share it.',
      SOLUTION: 'Local fingerprints of invoice layout, bank details and payment timing are compared across parties without exposing the underlying documents.',
      MONETIZATION: 'Non-exclusive licences to banks and finance platforms, priced per checked invoice, or an exclusive licence per country.',
      MARKET_RESEARCH: 'Invoice and payment-redirection fraud is among the most reported cyber-enabled frauds for European businesses. Banks are adding liability for authorised push-payment fraud.',
      DESIGN_DOC: 'The fingerprinting algorithm, threat model and the evaluation on 160,000 production invoices.',
      FINANCIALS: 'Licensing model with projected EUR 0.8M yearly royalties from three bank licences.',
      PORTFOLIO: 'Granted patent text, an independent security review and production statistics.',
      PITCH_VIDEO: 'A short explanation of how the fingerprints are compared.',
    } },
  { author: 'ieva', kind: 'CONCEPT', visibility: 'PUBLIC', sector: 'MOBILITY_LOGISTICS', sectorTags: ['CLIMATE_ENERGY'], stage: 'IDEA',
    raising: false, teamSize: 1, lockMarket: false, daysAgo: 25,
    summary: 'Shared e-cargo bike hubs at the edge of the Old Town, where couriers swap van loads for bikes for the last kilometre. Looking for a logistics co-founder and a pilot partner.',
    tractionSummary: 'Concept stage: spoke with three courier companies and the city mobility department.',
    title: 'Concept: Old Town cargo-bike micro-hubs', fullDescription: 'Containers at three Old Town entry points serve as micro-hubs. Courier companies rent shelves and bikes by the hour.',
    sections: {
      PROBLEM: 'Delivery vans block narrow Old Town streets every morning, and the city plans to restrict access for vehicles over 3.5 tonnes.',
      SOLUTION: 'Shared micro-hubs where vans drop parcels and riders deliver the last kilometre by e-cargo bike, booked through one app by several courier companies.',
      MONETIZATION: 'Courier companies pay per shelf per day and per bike-hour; the city may co-fund the sites.',
      MARKET_RESEARCH: 'Similar hubs in other European capitals cut van kilometres in their zones by up to 40%. Vilnius Old Town receives an estimated 15,000 parcels a day.',
      DESIGN_DOC: 'Site sketches for three locations and the booking flow for couriers.',
      FINANCIALS: 'Rough model: EUR 120k set-up per hub, break-even at 60% shelf occupancy.',
      PORTFOLIO: 'Interview notes with courier companies and photos of candidate sites.',
      PITCH_VIDEO: 'A short concept animation.',
    } },
];

const ascii = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
export const sampleEmail = (name: string) => `${ascii(name).toLowerCase().replace(/[^a-z]+/g, '.').replace(/^\.|\.$/g, '')}@${SAMPLE_EMAIL_DOMAIN}`;
export const sampleSlug = (name: string) => `${SAMPLE_SLUG_PREFIX}${ascii(name).toLowerCase().replace(/\(sample\)/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
const companyCode = (i: number) => `9999${String(i + 1).padStart(5, '0')}`;

/** Which rows are showcase sample rows. Nothing else is ever touched. */
export const sampleOrgWhere = { isSample: true, createdById: SAMPLE_ACTOR, slug: { startsWith: SAMPLE_SLUG_PREFIX }, kind: { not: 'GOVERNMENT_AGENCY' } } satisfies Prisma.OrganizationWhereInput;
export const sampleUserWhere = { email: { endsWith: `@${SAMPLE_EMAIL_DOMAIN}` } } satisfies Prisma.UserWhereInput;

/** Same as TrustService.recompute, on the given client (so it works inside a transaction). */
export async function rescore(db: ShowcaseDb, orgId: string) {
  const org = await db.organization.findUniqueOrThrow({ where: { id: orgId }, include: { facts: true, financials: true } });
  const current = resolveFacts(org.facts);
  const data: Prisma.OrganizationUpdateInput = {};
  for (const field of FACT_FIELDS) {
    const r = current[field];
    if (!r) continue;
    if (field === 'foundedAt') { const d = new Date(r.value); if (!Number.isNaN(d.getTime())) data.foundedAt = d; }
    else if (field === 'employees') { const n = Number.parseInt(r.value, 10); if (Number.isFinite(n)) data.employees = n; }
    else data[field] = r.value;
  }
  if (data.companyCode && data.companyCode !== org.companyCode
    && await db.organization.findFirst({ where: { companyCode: data.companyCode as string, id: { not: orgId } }, select: { id: true } })) delete data.companyCode;
  const a = scoreOrganization({ facts: org.facts, financials: org.financials, verifiedAt: org.verifiedAt, verifiedBy: org.verifiedBy });
  const now = new Date();
  await db.organization.update({ where: { id: orgId }, data: { ...data, trustScore: a.score, trustTier: a.tier, trustComputedAt: now } });
  await db.trustAssessment.create({ data: { orgId, score: a.score, tier: a.tier, breakdown: a.breakdown as unknown as Prisma.InputJsonValue, computedAt: now } });
  return a;
}

/** Deletes showcase sample people, organizations and ideas, and nothing else. */
export async function removeShowcase(db: ShowcaseDb) {
  const orgs = await db.organization.findMany({ where: sampleOrgWhere, select: { id: true } });
  const hubKeys = orgs.map((o) => `hub:${o.id}`);
  const ideas = (await db.idea.deleteMany({ where: { author: sampleUserWhere } })).count;
  const users = (await db.user.deleteMany({ where: sampleUserWhere })).count;
  const organizations = (await db.organization.deleteMany({ where: { id: { in: orgs.map((o) => o.id) } } })).count;
  // A real startup verified only by a sample hub loses that verification (as when a hub membership ends).
  const unverified = hubKeys.length ? await db.organization.findMany({ where: { verifiedBy: { in: hubKeys } }, select: { id: true } }) : [];
  for (const o of unverified) {
    await db.organization.update({ where: { id: o.id }, data: { verifiedAt: null, verifiedBy: null } });
    await rescore(db, o.id);
  }
  return { organizations, users, ideas, unverified: unverified.length };
}

/** Creates (or refreshes) the showcase sample data. Returns counts and the tier per organization. */
export async function seedShowcase(db: ShowcaseDb, opts: { now?: Date } = {}) {
  const now = opts.now ?? new Date();
  await removeShowcase(db);

  // Organizations, with registry facts and financials recorded as observations, then scored.
  const orgIds = {} as Record<OrgKey, string>;
  for (const [i, o] of SAMPLE_ORGS.entries()) {
    const org = await db.organization.create({ data: {
      slug: sampleSlug(o.name), kind: o.kind, name: o.name, website: `https://example.com/${sampleSlug(o.name)}`, description: o.description, industry: o.industry,
      sizeBucket: o.sizeBucket, revenueBucket: o.revenueBucket, city: o.city, country: o.country, createdById: SAMPLE_ACTOR, isSample: true,
      marketResearch: o.marketResearch, competitors: o.competitors, traction: o.traction } });
    orgIds[o.key] = org.id;
    const facts: { field: string; value: string; source: SourceName }[] = [
      ...Object.entries({ ...o.facts, companyCode: companyCode(i) }).map(([field, v]) => ({ field, value: String(v), source: 'ADMIN' as const })),
      { field: 'flags', value: o.flags, source: 'ADMIN' },
    ];
    // Sample companies are fictional, so nothing is attributed to the Registry Centre: the status is admin-entered sample data and
    // "registered and active" points (registry sources only) are not earned. Sample tiers therefore top out at Gold.
    if (o.registryActive) facts.push({ field: 'status', value: 'ACTIVE', source: 'ADMIN' });
    await db.orgFact.createMany({ data: facts.map((f) => ({ orgId: org.id, ...f, sourceUrl: SAMPLE_SOURCE_URL, observedAt: now })) });
    await db.orgFinancial.createMany({ data: o.financials.map(([year, revenueEur, profitEur, employees]) => ({ orgId: org.id, year, revenueEur, profitEur, employees,
      source: 'ADMIN' as const, sourceUrl: SAMPLE_SOURCE_URL, observedAt: now })) });
    await rescore(db, org.id);
  }

  // People and memberships.
  const userIds: Record<string, string> = {};
  for (const p of SAMPLE_PEOPLE) {
    const u = await db.user.create({ data: {
      email: sampleEmail(p.name), displayName: `${p.name} (sample)`, accountType: p.accountType, isDemo: false, onboardedAt: now, emailVerifiedAt: null,
      verifiedInvestorAt: p.verifiedInvestor ? now : null, verifiedInvestorBy: p.verifiedInvestor ? SAMPLE_ACTOR : null,
      profile: { create: { headline: p.headline, bio: `${p.bio} Sample profile for demonstration.`, city: 'Vilnius', country: 'Lithuania', industry: p.industry,
        interests: p.interests, goals: p.goals, discoverable: true, listedInGuestLists: true } } } });
    userIds[p.key] = u.id;
    await db.organizationMember.create({ data: { pageId: orgIds[p.org], userId: u.id, role: p.role, status: 'ACTIVE', title: p.title, decidedById: SAMPLE_ACTOR, decidedAt: now } });
  }

  // The hub confirms its member startups; like the hub confirmation endpoint, that verifies them and rescores.
  const hub = SAMPLE_ORGS.find((o) => o.kind === 'STARTUP_HUB')!;
  const hubAdmin = SAMPLE_PEOPLE.find((p) => p.org === hub.key && p.role === 'ADMIN')!;
  let hubConfirmed = 0;
  for (const o of SAMPLE_ORGS.filter((x) => x.hubConfirmed)) {
    const requester = SAMPLE_PEOPLE.find((p) => p.org === o.key && p.role === 'ADMIN')!;
    await db.hubMembership.create({ data: { hubOrgId: orgIds[hub.key], startupOrgId: orgIds[o.key], requestedById: userIds[requester.key], confirmedById: userIds[hubAdmin.key], confirmedAt: now } });
    await db.organization.update({ where: { id: orgIds[o.key] }, data: { verifiedAt: now, verifiedBy: `hub:${orgIds[hub.key]}` } });
    await rescore(db, orgIds[o.key]);
    hubConfirmed++;
  }

  // Ideas with all eight sections.
  for (const i of SAMPLE_IDEAS) {
    const person = SAMPLE_PEOPLE.find((p) => p.key === i.author)!;
    const org = SAMPLE_ORGS.find((o) => o.key === person.org)!;
    const { author, sections, lockMarket, daysAgo, ...fields } = i;
    await db.idea.create({ data: {
      ...fields, authorUserId: userIds[author], pageId: orgIds[org.key], status: 'ACTIVE', publishedAt: new Date(now.getTime() - daysAgo * 86_400_000), country: 'LT',
      companyName: org.name, website: `https://example.com/${sampleSlug(org.name)}`, contactEmail: sampleEmail(person.name),
      unlistedTokenHash: i.visibility === 'UNLISTED' ? hashToken(newToken()) : null,
      sections: { create: (Object.entries(sections) as [IdeaSectionKind, string][]).map(([kind, body]) => ({
        kind, body, url: kind === 'PITCH_VIDEO' ? VIDEO_URL : null, locked: ALWAYS_LOCKED.includes(kind) || (kind === 'MARKET_RESEARCH' && lockMarket) })) },
    } });
  }

  const scored = await db.organization.findMany({ where: sampleOrgWhere, select: { name: true, trustScore: true, trustTier: true }, orderBy: { trustScore: 'desc' } });
  const tiers: Record<string, number> = {};
  for (const o of scored) tiers[o.trustTier] = (tiers[o.trustTier] ?? 0) + 1;
  return { organizations: SAMPLE_ORGS.length, people: SAMPLE_PEOPLE.length, memberships: SAMPLE_PEOPLE.length, hubConfirmed, ideas: SAMPLE_IDEAS.length,
    sections: SAMPLE_IDEAS.length * 8, tiers, scores: scored.map((o) => `${o.name}: ${o.trustScore} ${o.trustTier}`) };
}

async function main() {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
  try {
    const remove = process.argv.includes('--remove');
    const result: object = await prisma.$transaction(async (tx): Promise<object> => remove ? removeShowcase(tx) : seedShowcase(tx), { timeout: 120_000, maxWait: 10_000 });
    console.log(remove ? 'Showcase sample data removed:' : 'Showcase sample data ready:', result);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e: Error) => { console.error(e.message); process.exitCode = 1; });
}
