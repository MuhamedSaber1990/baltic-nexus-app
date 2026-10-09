/**
 * One-off clean-up for the move to Vilnius-only listings. Unpublishes events outside Vilnius and rejects
 * the Startup Estonia feed. Every change is recorded in the audit log, and nothing is deleted, so an admin
 * can still see and restore an event. Safe to run more than once.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const ACTOR = 'system:vilnius-only';

async function main() {
  const outside = await prisma.event.findMany({
    where: { status: { in: ['PUBLISHED', 'PENDING_REVIEW'] }, city: { not: 'Vilnius' } },
    select: { id: true, title: true, city: true, status: true },
  });
  for (const e of outside) {
    await prisma.$transaction([
      prisma.event.update({ where: { id: e.id }, data: { status: 'UNPUBLISHED' } }),
      prisma.auditEvent.create({ data: { actor: ACTOR, action: 'event.unpublish_outside_vilnius', recordType: 'Event', recordId: e.id, context: { city: e.city, from: e.status } } }),
    ]);
    console.log(`unpublished: ${e.title} (${e.city})`);
  }
  const estonia = await prisma.eventSource.findFirst({ where: { name: 'Startup Estonia events feed', status: { not: 'REJECTED' } } });
  if (estonia) {
    await prisma.$transaction([
      prisma.eventSource.update({ where: { id: estonia.id }, data: { status: 'REJECTED', termsNote: 'Not used: Baltic Nexus lists Vilnius events only. The feed also gives only posting dates, not event dates.' } }),
      prisma.auditEvent.create({ data: { actor: ACTOR, action: 'source.status', recordType: 'EventSource', recordId: estonia.id, context: { from: estonia.status, to: 'REJECTED' } } }),
    ]);
    console.log('rejected source: Startup Estonia events feed');
  }
  console.log(`Done: ${outside.length} event(s) unpublished.`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
