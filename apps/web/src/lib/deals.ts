export const SECTORS: Record<string, string> = {
  AI_DATA: 'AI and data', SOFTWARE_SAAS: 'Software and SaaS', FINTECH: 'Fintech', HEALTH_LIFE_SCIENCES: 'Health and life sciences', CLIMATE_ENERGY: 'Climate and energy',
  MANUFACTURING_HARDWARE: 'Manufacturing and hardware', MOBILITY_LOGISTICS: 'Mobility and logistics', CONSUMER_RETAIL: 'Consumer and retail', FOOD_AGRICULTURE: 'Food and agriculture',
  CYBERSECURITY: 'Cybersecurity', OTHER: 'Other',
};
export const STAGES: Record<string, string> = { IDEA: 'Idea', PRE_SEED: 'Pre-seed', SEED: 'Seed', SERIES_A: 'Series A', SERIES_B_PLUS: 'Series B+', OTHER: 'Other' };
export const COUNTRIES: Record<string, string> = { EE: 'Estonia', LV: 'Latvia', LT: 'Lithuania', FI: 'Finland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', PL: 'Poland', DE: 'Germany', GB: 'United Kingdom', US: 'United States', OTHER: 'Other' };
export const FOLLOW_UP: Record<string, string> = { EMAIL: 'Email', PHONE: 'Phone call', VIRTUAL_MEETING: 'Virtual meeting', IN_PERSON_MEETING: 'In-person meeting' };

export interface Card {
  id: string; incorporationCountry: string; headquartersCountry: string; primarySector: string; sectorTags: string[]; shortSummary: string; stage: string | null;
  fundraisingStatus: string; amount: { mode: string; minEur: number; maxEur: number } | null; plannedUseOfFunds: string | null;
  traction: { summary: string; metricLabel: string | null; metricValue: string | null; period: string | null; verified: boolean } | null;
}
