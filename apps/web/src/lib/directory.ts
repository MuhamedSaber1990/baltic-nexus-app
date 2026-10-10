/** Organization categories (English labels; translate with t()). */
export const ORG_CATEGORIES: Record<string, string> = { BUSINESS: 'Business', STARTUP: 'Startup', INVESTOR_FIRM: 'Investment firm', GOVERNMENT_AGENCY: 'Government agency', STARTUP_HUB: 'Startup hub' };
/** Kept for older imports. */
export const PAGE_KINDS = ORG_CATEGORIES;
/** Categories only platform admins create. */
export const ADMIN_CATEGORIES = ['GOVERNMENT_AGENCY', 'STARTUP_HUB'];
export const SIZE_BUCKETS = ['1-10', '11-50', '51-200', '201-1000', '1000+'] as const;
export const REVENUE_BUCKETS: Record<string, string> = { '<1M': 'Under €1M', '1-10M': '€1–10M', '10-50M': '€10–50M', '50M+': 'Over €50M', undisclosed: 'Not disclosed' };
export const ROLE_NAMES: Record<string, string> = { GENERAL: 'Member', INVESTOR: 'Investor', BUSINESS: 'Business', STARTUP: 'Startup', ENTREPRENEUR: 'Entrepreneur' };
export const ACCOUNT_TYPES = ['GENERAL', 'INVESTOR', 'BUSINESS', 'STARTUP', 'ENTREPRENEUR'] as const;
export const TIERS = ['DIAMOND', 'GOLD', 'SILVER', 'BRONZE', 'UNRATED'] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_NAMES: Record<string, string> = { DIAMOND: 'Diamond', GOLD: 'Gold', SILVER: 'Silver', BRONZE: 'Bronze', UNRATED: 'Unrated' };
export const SOURCE_NAMES: Record<string, string> = { REGISTRY: 'Registry Centre', REKVIZITAI: 'Rekvizitai', ADMIN: 'Baltic Nexus admin', ORG: 'The organization', HUB: 'Startup hub' };
export const FACT_NAMES: Record<string, string> = {
  legalName: 'Legal name', companyCode: 'Company code', vatCode: 'VAT code', address: 'Registered address', foundedAt: 'Registered on', legalForm: 'Legal form',
  employees: 'Employees', naceCode: 'Sector (NACE)', status: 'Registry status', flags: 'Flags',
};
export const FACT_FIELDS = ['legalName', 'companyCode', 'vatCode', 'address', 'foundedAt', 'legalForm', 'employees', 'naceCode'] as const;
export const STATUS_NAMES: Record<string, string> = { ACTIVE: 'Active', BANKRUPT: 'Bankrupt', LIQUIDATION: 'In liquidation', DEREGISTERED: 'Deregistered' };
export const FLAG_NAMES: Record<string, string> = { liquidation: 'Liquidation', bankruptcy: 'Bankruptcy', tax_debt: 'Tax debt', deregistered: 'Deregistered', restructuring: 'Restructuring' };

export interface Person {
  id: string; displayName: string; accountType: string; verifiedInvestor?: boolean; verifiedInvestorAt?: string | null;
  profile: { headline: string | null; bio: string | null; city: string | null; country: string | null; linkedinUrl: string | null; industry: string | null; interests: string[]; goals: string[] } | null;
  pageMemberships: { title: string | null; role: string; page: { slug: string; name: string; kind: string } }[];
}
export interface Org {
  id: string; slug: string; kind: string; name: string; website: string | null; description: string | null; industry: string | null; sizeBucket: string | null; revenueBucket: string | null;
  city: string | null; country: string | null; status: string; memberCount?: number;
  /** Nobody manages the page yet (for example the organizer of an imported event). */
  unclaimed?: boolean;
  legalName?: string | null; companyCode?: string | null; vatCode?: string | null; address?: string | null; foundedAt?: string | null; legalForm?: string | null; employees?: number | null; naceCode?: string | null;
  marketResearch?: string | null; competitors?: string | null; traction?: string | null; eventsVisibleTo?: string[];
  trustScore?: number | null; trustTier?: Tier; trustComputedAt?: string | null; verifiedAt?: string | null; verifiedBy?: string | null;
}
/** Kept for older imports. */
export type Page = Org;

export interface FactValue { value: string; source: string; sourceUrl: string | null; proofDocumentId: string | null; observedAt: string }
export interface Financial { year: number; revenueEur: number | null; profitEur: number | null; employees: number | null; source: string; sourceUrl: string | null; proofDocumentId: string | null; observedAt: string }
export interface OrgDoc { id: string; title: string; filename: string; mimeType: string; sizeBytes: number; isPublic: boolean; createdAt: string }
export interface OrgMember { id: string; userId: string; name: string; headline: string | null; accountType: string; verifiedInvestor: boolean; role: 'ADMIN' | 'MEMBER'; status: 'ACTIVE' | 'REQUESTED'; title: string | null; message?: string | null; requestedAt?: string }
export interface OrgEvent { id: string; title: string; startsAt: string; city: string; organizer: boolean; people: { id: string; displayName: string }[] }
export interface HubLink { id: string; slug: string; name: string; trustTier?: Tier; confirmedAt: string | null }
export type OrgView = Org & {
  facts: Record<string, FactValue>; financials: Financial[]; documents: OrgDoc[]; members: OrgMember[];
  hubs: HubLink[]; hubStartups: HubLink[]; events: { visible: boolean; items: OrgEvent[] };
  myMembership: { id: string; role: string; status: string } | null; canManage: boolean;
};
export interface BreakdownItem { key: string; label: string; points: number; max: number; reason: string; source: string | null; sourceUrl: string | null }
export interface TrustSummary {
  score: number | null; tier: Tier; computedAt: string | null; verifiedAt: string | null; verifiedByHub: boolean; breakdown: BreakdownItem[];
  sources: { source: string; lastObservedAt: string | null; facts: number; financials: number; url: string | null }[];
  history: { score: number; tier: Tier; computedAt: string }[];
}

/** Euros in compact form: €1.2M, €350k. */
export function eur(n: number, format: (n: number) => string): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `€${format(Math.round(n / 1e8) / 10)}B`;
  if (a >= 1e6) return `€${format(Math.round(n / 1e5) / 10)}M`;
  if (a >= 1e4) return `€${format(Math.round(n / 1e3))}k`;
  return `€${format(n)}`;
}
