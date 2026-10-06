/**
 * Production seed: the event source register and the Go Vilnius host organization.
 * Never deletes anything, creates no fictional records, and is safe to run repeatedly.
 * Refuses to run against a database that contains demo personas.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import type { Prisma } from '../generated/prisma/client.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ASSUMED = 'No terms of use published. Permission assumed for the hackathon pilot; written permission requested. Remove on request.';

const SOURCES: Prisma.EventSourceCreateInput[] = [
  { name: 'Startup Lithuania events feed', type: 'RSS', adapter: 'startup-lithuania', url: 'https://www.startuplithuania.com/events/feed/', termsUrl: 'https://www.startuplithuania.com/',
    status: 'APPROVED', termsCheckedAt: new Date(), approvedAt: new Date(), termsNote: ASSUMED, attributionText: 'Source: Startup Lithuania (Innovation Agency Lithuania)', fetchIntervalMinutes: 720 },
  { name: 'Organizer submissions', type: 'ORGANIZER_SUBMISSION', status: 'APPROVED', termsCheckedAt: new Date(), approvedAt: new Date(),
    termsNote: 'Organizers confirm they may submit. Every submission is reviewed by an admin.' },
  { name: 'Startup Estonia events feed', type: 'RSS', adapter: 'generic-rss', url: 'https://startupestonia.ee/events/feed/', termsUrl: 'https://startupestonia.ee/',
    status: 'CANDIDATE', attributionText: 'Source: Startup Estonia',
    termsNote: 'No terms of use found. Ask for permission before approving. The feed and pages give only the posting date, not the event date, so every item is held for an admin to date by hand.' },
  { name: 'LIAA (Investment and Development Agency of Latvia) events feed', type: 'RSS', adapter: 'generic-rss', url: 'https://www.liaa.gov.lv/en/rss/events', termsUrl: 'https://www.liaa.gov.lv/en',
    status: 'REJECTED', attributionText: 'Source: LIAA',
    termsNote: 'Checked 6 Oct 2026: the feed carries news about Latvian delegations to trade fairs abroad, not Baltic events. Footer says all rights reserved.' },
  { name: 'Vilnius Founders (Luma calendar)', type: 'ICAL', adapter: 'ical', url: 'https://api.lu.ma/ics/get?entity=calendar&id=cal-iVB97cIEYEuArQ4', termsUrl: 'https://luma.com/terms',
    status: 'CANDIDATE', attributionText: 'Source: Vilnius Founders on Luma', fetchIntervalMinutes: 720,
    termsNote: 'Public calendar export of a community organizer. Ask the organizer for permission before approving. Events abroad (for example in London) are held automatically.' },
  { name: 'Ticketing platform API', type: 'API', status: 'CANDIDATE', termsUrl: 'https://www.eventbrite.com/help/en-us/articles/833731/eventbrite-api-terms-of-use/',
    termsNote: 'Clause 3.6(9) on competing products needs written confirmation. Public search is not available.' },
  { name: 'Social network events (Facebook, LinkedIn)', type: 'MANUAL', status: 'REJECTED',
    termsNote: 'Terms forbid automated collection. Organizers may paste their own event links in a submission.' },
];

async function main() {
  const demo = await prisma.user.count({ where: { authProvider: 'DEMO' } });
  if (demo) throw new Error(`This database contains ${demo} demo personas. The production seed only runs on a clean production database.`);

  for (const s of SOURCES) {
    const existing = await prisma.eventSource.findFirst({ where: { name: s.name } });
    if (existing) { console.log(`source exists, unchanged: ${s.name}`); continue; }
    await prisma.eventSource.create({ data: s });
    console.log(`source created: ${s.name} (${s.status})`);
  }
  if (!(await prisma.hostOrganization.findFirst({ where: { name: 'Go Vilnius' } }))) {
    await prisma.hostOrganization.create({ data: { name: 'Go Vilnius' } });
    console.log('host organization created: Go Vilnius (add coordinators in Admin > Hosts)');
  }
  console.log('Production seed complete.');
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
