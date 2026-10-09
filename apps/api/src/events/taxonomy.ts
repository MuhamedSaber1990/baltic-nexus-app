/** Shared Events Hub vocabulary (MVP.md "Normalization and taxonomy"). */
/** Events publish only in Vilnius. Other cities are recognized so imports there are held with a clear reason. */
export const HUB_CITIES: Record<string, string> = { Vilnius: 'Lithuania' };
/** Known places that are outside the hub, so imports can say why they were held. */
export const OTHER_BALTIC_CITIES = ['Riga', 'Tallinn', 'Kaunas', 'Klaipėda', 'Klaipeda', 'Šiauliai', 'Tartu', 'Daugavpils', 'Jelgava', 'Pärnu'];
export const ABROAD_CITIES = ['London', 'Taipei', 'Krakow', 'Kraków', 'Warsaw', 'Singapore', 'Berlin', 'Lisbon', 'Paris', 'Helsinki', 'Stockholm', 'Copenhagen', 'Oslo', 'Amsterdam', 'Barcelona', 'Munich', 'New York', 'San Francisco', 'Vienna', 'Prague', 'Dubai', 'Tokyo'];

export const AUDIENCES = ['Startups', 'Investors', 'Researchers and scientists', 'Corporate and innovation teams', 'Students', 'Public sector'] as const;
export const TOPICS = [
  'AI and data', 'Software and SaaS', 'Fintech', 'Health and life sciences', 'Climate, energy, and sustainability',
  'Manufacturing, robotics, and hardware', 'Mobility and logistics', 'Consumer, retail, and marketplaces', 'Food and agriculture',
  'Cybersecurity', 'Other', 'Fundraising and investment', 'Community and networking', 'Policy and ecosystem',
] as const;

/** Keyword hints used to suggest tags for imported events. Admins can always edit them. */
const TOPIC_HINTS: Array<[string, RegExp]> = [
  ['AI and data', /\b(ai|artificial intelligence|machine learning|llm|data science|analytics)\b/i],
  ['Fintech', /\b(fintech|payments?|banking|finance)\b/i],
  ['Cybersecurity', /\b(cyber|security|defen[cs]e)\b/i],
  ['Climate, energy, and sustainability', /\b(climate|energy|green|sustainab)/i],
  ['Health and life sciences', /\b(health|medtech|biotech|life sciences)\b/i],
  ['Software and SaaS', /\b(saas|software|crm|e-?commerce)\b/i],
  ['Fundraising and investment', /\b(investors?|vc|fundrais|funding|pitch)/i],
  ['Community and networking', /\b(meetup|networking|community|founders?)\b/i],
  ['Manufacturing, robotics, and hardware', /\b(hardware|robot|manufactur|drone)/i],
];
const AUDIENCE_HINTS: Array<[string, RegExp]> = [
  ['Startups', /\b(startups?|founders?|hackathon)\b/i],
  ['Investors', /\b(investors?|vcs?|lps?|angels?)\b/i],
  ['Researchers and scientists', /\b(research|scientist|universit)/i],
  ['Corporate and innovation teams', /\b(corporate|enterprise|business professionals|innovation teams?)\b/i],
  ['Students', /\bstudents?\b/i],
  ['Public sector', /\b(government|public sector|municipal|ministry|embassy)\b/i],
];
export function suggestTags(text: string) {
  const topics = TOPIC_HINTS.filter(([, r]) => r.test(text)).map(([t]) => t).slice(0, 3);
  const audiences = AUDIENCE_HINTS.filter(([, r]) => r.test(text)).map(([a]) => a).slice(0, 3);
  return { topics: topics.length ? topics : ['Community and networking'], audiences: audiences.length ? audiences : ['Startups'] };
}
