import { TOPICS } from '../events/taxonomy.js';

/** Profile interests use the same words as event topics, so people and events can be matched directly. */
export const INTERESTS = TOPICS.filter((t) => t !== 'Other');

/** What people want from the platform. Each goal lists the goals it complements in someone else. */
export const GOALS = {
  RAISE_FUNDING: { label: 'Raise funding', complements: ['INVEST'] },
  INVEST: { label: 'Invest in startups', complements: ['RAISE_FUNDING'] },
  FIND_CUSTOMERS: { label: 'Find customers', complements: ['FIND_SUPPLIERS', 'OFFER_PILOTS'] },
  FIND_SUPPLIERS: { label: 'Find suppliers or vendors', complements: ['FIND_CUSTOMERS'] },
  FIND_PILOT_PARTNERS: { label: 'Find pilot partners', complements: ['OFFER_PILOTS'] },
  OFFER_PILOTS: { label: 'Run pilots with startups', complements: ['FIND_PILOT_PARTNERS', 'FIND_CUSTOMERS'] },
  HIRE: { label: 'Hire', complements: ['FIND_JOB'] },
  FIND_JOB: { label: 'Find a job', complements: ['HIRE'] },
  FIND_COFOUNDER: { label: 'Find a co-founder', complements: ['FIND_COFOUNDER'] },
  MENTOR: { label: 'Mentor founders', complements: ['GET_MENTORED'] },
  GET_MENTORED: { label: 'Find a mentor', complements: ['MENTOR'] },
  LICENSE_TECHNOLOGY: { label: 'License technology or a patent', complements: ['ACQUIRE_TECHNOLOGY'] },
  ACQUIRE_TECHNOLOGY: { label: 'Acquire technology', complements: ['LICENSE_TECHNOLOGY'] },
  PARTNERSHIPS: { label: 'Form partnerships', complements: ['PARTNERSHIPS'] },
  EXPAND_TO_BALTICS: { label: 'Expand to the Baltics', complements: ['EXPAND_TO_BALTICS', 'OFFER_PILOTS'] },
  LEARN: { label: 'Learn about the ecosystem', complements: ['MENTOR'] },
} as const satisfies Record<string, { label: string; complements: readonly string[] }>;
export type Goal = keyof typeof GOALS;
export const GOAL_KEYS = Object.keys(GOALS) as Goal[];

export const ACCOUNT_TYPES = {
  GENERAL: 'General user: attend events and meet people there',
  INVESTOR: 'Investor: find startups, ideas and businesses',
  BUSINESS: 'Business: an established company looking for partners and innovation',
  STARTUP: 'Startup: a founded company raising or looking for customers',
  ENTREPRENEUR: 'Entrepreneur: an individual with a project concept or patent',
} as const;
