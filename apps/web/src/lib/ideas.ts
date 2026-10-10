export const SECTORS: Record<string, string> = {
  AI_DATA: 'AI and data', SOFTWARE_SAAS: 'Software and SaaS', FINTECH: 'Fintech', HEALTH_LIFE_SCIENCES: 'Health and life sciences', CLIMATE_ENERGY: 'Climate and energy',
  MANUFACTURING_HARDWARE: 'Manufacturing and hardware', MOBILITY_LOGISTICS: 'Mobility and logistics', CONSUMER_RETAIL: 'Consumer and retail', FOOD_AGRICULTURE: 'Food and agriculture',
  CYBERSECURITY: 'Cybersecurity', OTHER: 'Other',
};
export const STAGES: Record<string, string> = { IDEA: 'Idea', PRE_SEED: 'Pre-seed', SEED: 'Seed', SERIES_A: 'Series A', SERIES_B_PLUS: 'Series B+', OTHER: 'Other' };
export const COUNTRIES: Record<string, string> = { LT: 'Lithuania', LV: 'Latvia', EE: 'Estonia', FI: 'Finland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', PL: 'Poland', DE: 'Germany', GB: 'United Kingdom', US: 'United States', OTHER: 'Other' };
export const KINDS: Record<string, string> = { PITCH: 'Pitch', PATENT: 'Patent', CONCEPT: 'Business concept' };
export const VISIBILITY: Record<string, string> = { PUBLIC: 'Public: listed for Investors and Businesses', PRIVATE: 'Private: only people you invite', UNLISTED: 'Unlisted: anyone with the link' };
export const FOLLOW_UP: Record<string, string> = { EMAIL: 'Email', PHONE: 'Phone call', VIRTUAL_MEETING: 'Video call', IN_PERSON_MEETING: 'Meeting in person' };
export const PATENT_STATUS: Record<string, string> = { NONE: 'No patent', FILED: 'Patent filed', GRANTED: 'Patent granted' };

export interface IdeaCard {
  id: string; kind: string; visibility: string; summary: string; sector: string; sectorTags: string[]; country: string; stage: string | null; raising: boolean;
  amount: { minEur: number | null; maxEur: number | null } | null; useOfFunds: string | null; tractionSummary: string | null; teamSize: number | null; patentStatus: string | null; publishedAt: string | null;
}
export interface Disclosure { sections?: string[]; title: boolean; fullDescription: boolean; companyName: boolean; website: boolean; contactEmail: boolean; contactPhone: boolean; linkedinUrl: boolean; patentNumber: boolean; authorProfile: boolean; document: boolean; preferredFollowUp: string }
export const SHARE_LABELS: Record<Exclude<keyof Disclosure, 'preferredFollowUp' | 'sections'>, string> = {
  title: 'Title', companyName: 'Company name', website: 'Website', contactEmail: 'Contact email', contactPhone: 'Phone', linkedinUrl: 'LinkedIn', patentNumber: 'Patent number',
  fullDescription: 'Full description', document: 'Document (PDF)', authorProfile: 'My profile (also connects you, so you can message)',
};

export const SECTION_LABELS: Record<string, string> = {
  PROBLEM: 'Problem', SOLUTION: 'Solution', MONETIZATION: 'Monetization', MARKET_RESEARCH: 'Market research', DESIGN_DOC: 'Business design document',
  FINANCIALS: 'Financials', PORTFOLIO: 'Portfolio', PITCH_VIDEO: 'Pitch video',
};
export const SECTION_KINDS = Object.keys(SECTION_LABELS);
/** Sections that can carry a PDF next to their text. */
export const DOCUMENT_KINDS = ['DESIGN_DOC', 'FINANCIALS', 'MARKET_RESEARCH', 'PORTFOLIO'];
export interface IdeaSection { kind: string; locked: boolean; visible: boolean; body?: string | null; url?: string | null; document?: { name: string | null } | null; updatedAt?: string }
