export const PAGE_KINDS: Record<string, string> = { BUSINESS: 'Business', STARTUP: 'Startup', INVESTOR_FIRM: 'Investment firm', GOVERNMENT_AGENCY: 'Government agency', STARTUP_HUB: 'Startup hub' };
export const SIZE_BUCKETS = ['1-10', '11-50', '51-200', '201-1000', '1000+'] as const;
export const REVENUE_BUCKETS: Record<string, string> = { '<1M': 'Under €1M', '1-10M': '€1–10M', '10-50M': '€10–50M', '50M+': 'Over €50M', undisclosed: 'Not disclosed' };
export const ROLE_NAMES: Record<string, string> = { GENERAL: 'Member', INVESTOR: 'Investor', BUSINESS: 'Business', STARTUP: 'Startup', ENTREPRENEUR: 'Entrepreneur' };

export interface Person {
  id: string; displayName: string; accountType: string;
  profile: { headline: string | null; bio: string | null; city: string | null; country: string | null; linkedinUrl: string | null; industry: string | null; interests: string[]; goals: string[] } | null;
  pageMemberships: { title: string | null; role: string; page: { slug: string; name: string; kind: string } }[];
}
export interface Page {
  id: string; slug: string; kind: string; name: string; website: string | null; description: string | null; industry: string | null; sizeBucket: string | null; revenueBucket: string | null;
  city: string | null; country: string | null; status: string; memberCount?: number;
}
