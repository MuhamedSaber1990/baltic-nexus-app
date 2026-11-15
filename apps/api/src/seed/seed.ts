/**
 * Demo seed. Wipes ALL data, then creates demo personas, the source register and fictional demo records.
 * Real Startup Lithuania events come from the live import (admin "Fetch now"), never from this file.
 * Refuses to run when NODE_ENV=production.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { PrismaClient } from '../generated/prisma/client.js';
import { seedEvents } from './seed-events.js';
import { seedIdeas } from './seed-ideas.js';
import { seedFeedback } from './seed-feedback.js';
import { seedGovilnius } from './seed-govilnius.js';
import { seedShowcase } from './seed-showcase.js';

if (process.env.NODE_ENV === 'production') throw new Error('Refusing to seed in production');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

export type Db = typeof prisma;
/** n days from today at hh:mm Vilnius local time (correct across daylight-saving changes). */
export const day = (n: number, hh = 18, mm = 0) => {
  const d = new Date(); d.setUTCDate(d.getUTCDate() + n);
  const ymd = formatInTimeZone(d, 'Europe/Vilnius', 'yyyy-MM-dd');
  return fromZonedTime(`${ymd}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`, 'Europe/Vilnius');
};

async function wipe() {
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} CASCADE`);
}

async function personas() {
  const type: Record<string, 'GENERAL' | 'INVESTOR' | 'BUSINESS' | 'STARTUP'> = { admin: 'INVESTOR', coordinator: 'BUSINESS', founder: 'STARTUP', investor: 'INVESTOR', seeker: 'GENERAL' };
  const profiles: Record<string, { headline: string; interests: string[]; goals: string[]; industry: string }> = {
    admin: { headline: 'Runs Baltic Nexus (demo)', interests: ['Community and networking', 'Policy and ecosystem'], goals: ['PARTNERSHIPS', 'LEARN'], industry: 'Ecosystem' },
    coordinator: { headline: 'Investor relations at a city agency (demo)', interests: ['Fundraising and investment', 'Policy and ecosystem'], goals: ['PARTNERSHIPS', 'OFFER_PILOTS'], industry: 'Public sector' },
    founder: { headline: 'Founder of a grid-balancing startup (demo)', interests: ['Climate, energy, and sustainability', 'AI and data'], goals: ['RAISE_FUNDING', 'FIND_PILOT_PARTNERS'], industry: 'Energy' },
    investor: { headline: 'Partner at a seed fund (demo)', interests: ['Climate, energy, and sustainability', 'Software and SaaS', 'Fintech'], goals: ['INVEST', 'MENTOR'], industry: 'Venture capital' },
    seeker: { headline: 'Product designer exploring startups (demo)', interests: ['Software and SaaS', 'Community and networking'], goals: ['FIND_JOB', 'LEARN'], industry: 'Design' },
  };
  const p = (key: string, name: string, email: string, admin = false) => prisma.user.create({ data: {
    isDemo: true, displayName: name, email, emailVerifiedAt: new Date(), onboardedAt: new Date(), accountType: type[key] ?? 'GENERAL', platformRole: admin ? 'ADMIN' : 'USER',
    profile: { create: { city: 'Vilnius', country: 'Lithuania', ...profiles[key]! } } } });
  return {
    admin: await p('admin', 'Rasa (Baltic Nexus admin)', 'admin@demo.baltic-nexus.local', true),
    coordinator: await p('coordinator', 'Lina (partner institution coordinator)', 'coordinator@demo.baltic-nexus.local'),
    founder: await p('founder', 'Tomas (founder, Demo GridFlex)', 'founder@demo.baltic-nexus.local'),
    investor: await p('investor', 'Morgan Lee (North Shore Ventures)', 'morgan@demo.baltic-nexus.local'),
    seeker: await p('seeker', 'Event seeker', 'seeker@demo.baltic-nexus.local'),
  };
}
export type Personas = Awaited<ReturnType<typeof personas>>;

async function main() {
  await wipe();
  const people = await personas();
  await seedEvents(prisma, people);
  await seedIdeas(prisma, people);
  await seedFeedback(prisma, people);
  await seedGovilnius(prisma);
  await seedShowcase(prisma);
  console.log('Seed complete. Demo personas:', Object.keys(people).join(', '));
}

main().finally(() => prisma.$disconnect());
