import type { Db, Personas } from './seed.js';
import { day } from './seed.js';
import { score, titleSimilarity } from '../events/dedup.js';

export async function seedEvents(prisma: Db, people: Personas) {
  const now = new Date();
  await prisma.eventSource.create({ data: {
    name: 'Startup Lithuania events feed', type: 'RSS', adapter: 'startup-lithuania', url: 'https://www.startuplithuania.com/events/feed/',
    termsUrl: 'https://www.startuplithuania.com/', termsCheckedAt: now, status: 'APPROVED', approvedAt: now, approvedByUserId: people.admin.id,
    termsNote: 'No terms of use published. Permission assumed for the hackathon demo; written permission required before launch.',
    attributionText: 'Source: Startup Lithuania (Innovation Agency Lithuania)', fetchIntervalMinutes: 1440,
  } });
  await prisma.eventSource.create({ data: { name: 'Organizer submissions', type: 'ORGANIZER_SUBMISSION', status: 'APPROVED', termsCheckedAt: now, approvedAt: now,
    termsNote: 'Organizers confirm they may submit. Every submission is reviewed by an admin.' } });
  await prisma.eventSource.create({ data: { name: 'Ticketing platform API', type: 'API', status: 'CANDIDATE',
    termsUrl: 'https://www.eventbrite.com/help/en-us/articles/833731/eventbrite-api-terms-of-use/', termsNote: 'Clause 3.6(9) on competing products needs written confirmation.' } });
  await prisma.eventSource.create({ data: { name: 'Social network events (Facebook, LinkedIn)', type: 'MANUAL', status: 'REJECTED', termsNote: 'Terms forbid automated collection. Organizers may paste their own event links.' } });
  const demo = await prisma.eventSource.create({ data: { name: 'Demo data (fictional)', type: 'MANUAL', status: 'APPROVED', termsCheckedAt: now,
    attributionText: 'Fictional demo record', termsNote: 'Fictional records for the demo only.' } });
  const univ = await prisma.eventSource.create({ data: { name: 'Demo university calendar (fictional)', type: 'MANUAL', status: 'APPROVED', termsCheckedAt: now, attributionText: 'Fictional demo record' } });
  const ticket = await prisma.eventSource.create({ data: { name: 'Demo ticketing listing (fictional)', type: 'MANUAL', status: 'APPROVED', termsCheckedAt: now, attributionText: 'Fictional demo record' } });

  type E = { title: string; d: number; h: number; m?: number; dur: number; city: string; venue: string; org: string; aud: string[]; topic: string[]; format?: 'IN_PERSON' | 'ONLINE' | 'HYBRID'; price: 'FREE' | 'PAID'; lang?: string; summary: string; extra?: number };
  const country: Record<string, string> = { Vilnius: 'Lithuania', Riga: 'Latvia', Tallinn: 'Estonia' };
  const list: E[] = [
    { title: 'Founders & Funders Breakfast', d: 2, h: 8, m: 30, dur: 90, city: 'Vilnius', venue: 'Demo Coworking Hub, Old Town', org: 'Demo Angel Network', aud: ['Startups', 'Investors'], topic: ['Fundraising and investment', 'Community and networking'], price: 'FREE', summary: 'Informal breakfast where early-stage founders meet angel investors and fund scouts.', extra: 2 },
    { title: 'Climate Tech Pitch Night', d: 8, h: 17, m: 30, dur: 150, city: 'Vilnius', venue: 'Demo Innovation Centre', org: 'Demo Climate Accelerator', aud: ['Startups', 'Investors'], topic: ['Climate, energy, and sustainability', 'Fundraising and investment'], format: 'HYBRID', price: 'FREE', summary: 'Eight climate and energy startups pitch to Nordic and Baltic investors.', extra: 1 },
    { title: 'Gyvybės mokslų tyrimų pristatymo diena', d: 9, h: 10, dur: 360, city: 'Vilnius', venue: 'Demo Science Park', org: 'Demo Science Park', aud: ['Researchers and scientists', 'Corporate and innovation teams', 'Investors'], topic: ['Health and life sciences'], price: 'PAID', lang: 'lt', summary: 'Mokslininkai pristato tyrimus su komerciniu potencialu.' },
    { title: 'Fintech Regulation Briefing', d: 15, h: 18, dur: 90, city: 'Vilnius', venue: 'Demo Fintech Hub', org: 'Demo Fintech Association', aud: ['Startups', 'Public sector'], topic: ['Fintech', 'Policy and ecosystem'], format: 'HYBRID', price: 'FREE', summary: 'Licensing and compliance changes for payment and e-money startups.' },
    { title: 'Studentų įkūrėjų vakaras', d: 16, h: 18, dur: 120, city: 'Vilnius', venue: 'Demo Tech Campus', org: 'Demo Student Entrepreneurship Club', aud: ['Students', 'Startups'], topic: ['Community and networking'], price: 'FREE', lang: 'lt', summary: 'Studentų komandos pristato idėjas ir susitinka su mentoriais.' },
    { title: 'Baltic Hardware Demo Day', d: 7, h: 13, dur: 300, city: 'Riga', venue: 'Demo Makerspace', org: 'Demo Robotics Club', aud: ['Investors', 'Corporate and innovation teams'], topic: ['Manufacturing, robotics, and hardware'], price: 'PAID', summary: 'Hardware and robotics teams demo working prototypes.' },
    { title: 'SaaS Growth Workshop', d: 10, h: 9, m: 30, dur: 180, city: 'Tallinn', venue: 'Demo Startup House', org: 'Demo SaaS Guild', aud: ['Startups'], topic: ['Software and SaaS'], format: 'HYBRID', price: 'PAID', summary: 'Hands-on workshop on pricing and expansion revenue for B2B software founders.' },
  ];
  for (const e of list) {
    const ev = await prisma.event.create({ data: {
      title: e.title, startsAt: day(e.d, e.h, e.m ?? 0), endsAt: new Date(day(e.d, e.h, e.m ?? 0).getTime() + e.dur * 60_000), city: e.city, country: country[e.city]!,
      venueName: e.venue, organizerName: e.org, audienceTags: e.aud, topicTags: e.topic, format: e.format ?? 'IN_PERSON', priceType: e.price,
      language: e.lang ?? 'en', summary: e.summary, status: 'PUBLISHED', publishedAt: now,
    } });
    await prisma.eventSourceLink.create({ data: { eventId: ev.id, sourceId: demo.id, sourceUrl: null } });
    for (let i = 0; i < (e.extra ?? 0); i++) await prisma.eventSourceLink.create({ data: { eventId: ev.id, sourceId: [univ, ticket][i]!.id, sourceUrl: `https://example.com/demo/${ev.id.slice(0, 6)}-${i}` } });
  }

  // A borderline duplicate pair waiting for an admin decision.
  const a = await prisma.event.create({ data: { title: 'Applied AI Meetup #14', startsAt: day(3, 18), endsAt: day(3, 20), city: 'Vilnius', country: 'Lithuania', venueName: 'Demo Tech Campus',
    organizerName: 'Demo AI Community', audienceTags: ['Startups', 'Corporate and innovation teams'], topicTags: ['AI and data'], priceType: 'FREE', status: 'PUBLISHED', publishedAt: now,
    summary: 'Practitioner talks on running language models in production.' } });
  await prisma.eventSourceLink.create({ data: { eventId: a.id, sourceId: univ.id, sourceUrl: 'https://example.com/demo/ai-14' } });
  const b = await prisma.event.create({ data: { title: 'Applied AI meetup 14: LLMs in production', startsAt: day(3, 18, 30), endsAt: day(3, 20, 30), city: 'Vilnius', country: 'Lithuania',
    venueName: 'Demo Tech Campus, Hall B', organizerName: 'Demo AI Community', audienceTags: ['Startups'], topicTags: ['AI and data'], priceType: 'FREE', status: 'PENDING_REVIEW' } });
  await prisma.eventSourceLink.create({ data: { eventId: b.id, sourceId: ticket.id, sourceUrl: 'https://example.com/demo/ai-14-tickets' } });
  const s = score({ titleSimilarity: titleSimilarity(a.title, b.title), a, b });
  const [x, y] = [a.id, b.id].sort() as [string, string];
  await prisma.duplicateCandidate.create({ data: { eventAId: x, eventBId: y, score: s.total, matchReasons: s.reasons } });

  // An organizer submission waiting for approval.
  await prisma.event.create({ data: { title: 'Hardware Founders Coffee', startsAt: day(21, 9), endsAt: day(21, 10, 30), city: 'Riga', country: 'Latvia', venueName: 'Demo Makerspace',
    organizerName: 'Demo Robotics Club', audienceTags: ['Startups', 'Investors'], topicTags: ['Manufacturing, robotics, and hardware'], priceType: 'FREE', status: 'PENDING_REVIEW',
    canonicalUrl: 'https://example.com/hardware-coffee', submitterEmail: 'organizer@example.com', summary: 'Monthly morning meetup for hardware and robotics founders.' } });

  await prisma.eventInterestProfile.create({ data: { userId: people.investor.id, cities: ['Vilnius'], audienceTags: ['Investors'], topicTags: ['Climate, energy, and sustainability', 'Fundraising and investment', 'Fintech'], formats: [], languages: [], digestFrequency: 'WEEKLY' } });
  console.log(`events: duplicate pair score ${s.total} (${JSON.stringify(s.reasons)})`);
}
