/** Shared Events Hub vocabulary (MVP.md "Normalization and taxonomy"). */
/** Events publish anywhere in Lithuania. Other cities are recognized so imports there are held with a clear reason. */
export const HUB_CITIES: Record<string, string> = Object.fromEntries([
  'Vilnius', 'Kaunas', 'Klaipėda', 'Šiauliai', 'Panevėžys', 'Alytus', 'Marijampolė', 'Mažeikiai', 'Jonava', 'Utena',
  'Kėdainiai', 'Telšiai', 'Tauragė', 'Ukmergė', 'Visaginas', 'Palanga', 'Druskininkai', 'Birštonas', 'Neringa',
].map((c) => [c, 'Lithuania']));
/** City used for events that happen only online. They publish like any Lithuanian event. */
export const ONLINE_CITY = 'Online';
/** Every city an event can be stored under, for forms and filters. */
export const EVENT_CITIES = ['Vilnius', ...Object.keys(HUB_CITIES).filter((c) => c !== 'Vilnius'), ONLINE_CITY] as [string, ...string[]];
/** Country stored with an event city; online events count as Lithuanian. */
export const countryOf = (city: string) => HUB_CITIES[city] ?? 'Lithuania';
/**
 * Other spellings that name a hub city: without diacritics, and the Lithuanian locative and genitive
 * forms that event pages use ("Kaune", "Vilniaus universitete").
 */
export const CITY_ALIASES: Record<string, string> = {
  Vilniuje: 'Vilnius', Vilniaus: 'Vilnius',
  Kaune: 'Kaunas', Kauno: 'Kaunas',
  Klaipeda: 'Klaipėda', Klaipėdoje: 'Klaipėda', Klaipedoje: 'Klaipėda', Klaipėdos: 'Klaipėda', Klaipedos: 'Klaipėda',
  Siauliai: 'Šiauliai', Šiauliuose: 'Šiauliai', Siauliuose: 'Šiauliai', Šiaulių: 'Šiauliai', Siauliu: 'Šiauliai',
  Panevezys: 'Panevėžys', Panevėžyje: 'Panevėžys', Panevezyje: 'Panevėžys', Panevėžio: 'Panevėžys', Panevezio: 'Panevėžys',
  Alytuje: 'Alytus', Alytaus: 'Alytus',
  Marijampole: 'Marijampolė', Marijampolėje: 'Marijampolė', Marijampolės: 'Marijampolė',
  Mazeikiai: 'Mažeikiai', Kedainiai: 'Kėdainiai', Telsiai: 'Telšiai', Taurage: 'Tauragė', Ukmerge: 'Ukmergė',
  Palangoje: 'Palanga', Druskininkuose: 'Druskininkai', Birstonas: 'Birštonas',
  // Nida is part of the Neringa municipality.
  Nida: 'Neringa', Nidos: 'Neringa', Nidoje: 'Neringa',
};
/** Known places that are outside the hub, so imports can say why they were held. */
export const OTHER_BALTIC_CITIES = ['Riga', 'Tallinn', 'Tartu', 'Daugavpils', 'Jelgava', 'Pärnu', 'Liepāja', 'Narva'];
export const ABROAD_CITIES = ['London', 'Taipei', 'Krakow', 'Kraków', 'Warsaw', 'Singapore', 'Berlin', 'Lisbon', 'Paris', 'Helsinki', 'Stockholm', 'Copenhagen', 'Oslo', 'Amsterdam', 'Barcelona', 'Munich', 'New York', 'San Francisco', 'Vienna', 'Prague', 'Dubai', 'Tokyo',
  'Düsseldorf', 'Cologne', 'Frankfurt', 'Hamburg', 'Brussels', 'Kyiv', 'Madrid', 'Milan', 'Zurich', 'Geneva', 'Rome'];
/**
 * Lithuanian names of places abroad, as event pages write them ("Berlynas", "misija į Diuseldorfą",
 * "Varšuvoje"), so an event there is held as outside the Baltics instead of taking a city from the page footer.
 * No genitive forms: "Varšuvos g." is a street in Vilnius.
 */
const ABROAD_LT: Record<string, string[]> = {
  Berlin: ['Berlynas', 'Berlyne', 'Berlyną'], 'Düsseldorf': ['Diuseldorfas', 'Diuseldorfe', 'Diuseldorfą', 'Düsseldorf', 'Dusseldorf'],
  Cologne: ['Kelnas', 'Kelne', 'Kelną', 'Köln', 'Koeln'], Munich: ['Miunchenas', 'Miunchene', 'Miuncheną'],
  Frankfurt: ['Frankfurtas', 'Frankfurte', 'Frankfurtą'], Hamburg: ['Hamburgas', 'Hamburge', 'Hamburgą'],
  Warsaw: ['Varšuva', 'Varšuvoje', 'Varšuvą', 'Warszawa'], Krakow: ['Krokuva', 'Krokuvoje', 'Krokuvą'],
  London: ['Londonas', 'Londone', 'Londoną'], Paris: ['Paryžius', 'Paryžiuje', 'Paryžių'],
  Brussels: ['Briuselis', 'Briuselyje', 'Briuselį'], Amsterdam: ['Amsterdamas', 'Amsterdame', 'Amsterdamą'],
  Helsinki: ['Helsinkis', 'Helsinkyje', 'Helsinkį'], Stockholm: ['Stokholmas', 'Stokholme', 'Stokholmą'],
  Copenhagen: ['Kopenhaga', 'Kopenhagoje', 'Kopenhagą'], Lisbon: ['Lisabona', 'Lisabonoje', 'Lisaboną'],
  Barcelona: ['Barselona', 'Barselonoje', 'Barseloną'], Madrid: ['Madridas', 'Madride', 'Madridą'],
  Prague: ['Praha', 'Prahoje', 'Prahą'], Kyiv: ['Kijevas', 'Kijeve', 'Kijevą'], Milan: ['Milanas', 'Milane', 'Milaną'],
  Zurich: ['Ciurichas', 'Ciuriche', 'Ciurichą'], Geneva: ['Ženeva', 'Ženevoje', 'Ženevą'],
  Dubai: ['Dubajus', 'Dubajuje', 'Dubajų'], Singapore: ['Singapūras', 'Singapūre', 'Singapūrą'],
  Tokyo: ['Tokijas', 'Tokijuje', 'Tokiją'], 'New York': ['Niujorkas', 'Niujorke', 'Niujorką'],
  Riga: ['Ryga', 'Rygoje', 'Rygą', 'Rīga'], Tallinn: ['Talinas', 'Taline', 'Taliną'],
};
/** Every Lithuanian or local spelling of a place abroad, mapped to the name stored and shown in hold reasons. */
export const ABROAD_ALIASES: Record<string, string> = Object.fromEntries(Object.entries(ABROAD_LT).flatMap(([city, names]) => names.map((n) => [n, city])));

/**
 * Lithuanian towns that are not on the city list, with their locative form ("Šakiuose"). Genitive forms are left out
 * on purpose: they are also street names ("Trakų g." and "Molėtų pl." are in Vilnius).
 * Their events are real Lithuanian events, but the city filter has no entry for them yet, so they are held with
 * a clear reason for an admin instead of taking "Vilnius" from an address elsewhere on the page.
 */
const TOWNS: Record<string, string[]> = {
  Šakiai: ['Šakiuose'], Anykščiai: ['Anykščiuose'], Biržai: ['Biržuose'], Elektrėnai: ['Elektrėnuose'],
  Ignalina: ['Ignalinoje'], Jurbarkas: ['Jurbarke'], Kaišiadorys: ['Kaišiadoryse'], Kalvarija: ['Kalvarijoje'],
  'Kazlų Rūda': ['Kazlų Rūdoje'], Kelmė: ['Kelmėje'], Kretinga: ['Kretingoje'], Kupiškis: ['Kupiškyje'],
  Lazdijai: ['Lazdijuose'], Molėtai: ['Molėtuose'], 'Naujoji Akmenė': ['Naujojoje Akmenėje'], Akmenė: ['Akmenėje'],
  Pagėgiai: ['Pagėgiuose'], Pakruojis: ['Pakruojyje'], Pasvalys: ['Pasvalyje'], Plungė: ['Plungėje'],
  Prienai: ['Prienuose'], Radviliškis: ['Radviliškyje'], Raseiniai: ['Raseiniuose'], Rietavas: ['Rietave'],
  Rokiškis: ['Rokiškyje'], Skuodas: ['Skuode'], Šalčininkai: ['Šalčininkuose'], Šilalė: ['Šilalėje'],
  Šilutė: ['Šilutėje'], Širvintos: ['Širvintose'], Švenčionys: ['Švenčionyse'], Trakai: ['Trakuose'],
  Varėna: ['Varėnoje'], Vilkaviškis: ['Vilkaviškyje'], Zarasai: ['Zarasuose'], Joniškis: ['Joniškyje'],
  Gargždai: ['Gargžduose'], Garliava: ['Garliavoje'], Grigiškės: ['Grigiškėse'], Lentvaris: ['Lentvaryje'],
  Kuršėnai: ['Kuršėnuose'],
};
export const OTHER_LT_TOWNS = Object.keys(TOWNS);
export const TOWN_ALIASES: Record<string, string> = Object.fromEntries(Object.entries(TOWNS).flatMap(([town, forms]) => forms.map((f) => [f, town])));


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
