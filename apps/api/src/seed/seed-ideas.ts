import type { Db, Personas } from './seed.js';

/** Fictional ideas for local development: published, private and unpublished, plus one waiting contact request. */
export async function seedIdeas(prisma: Db, people: Personas) {
  const owner2 = await prisma.user.create({ data: { isDemo: true, accountType: 'ENTREPRENEUR', onboardedAt: new Date(), email: 'owner2@demo.baltic-nexus.local', displayName: 'Demo entrepreneur', emailVerifiedAt: new Date() } });
  const now = new Date();
  const base = { country: 'LT' as const, status: 'ACTIVE' as const, publishedAt: now, contactEmail: 'founder@demo.baltic-nexus.local' };
  const grid = await prisma.idea.create({ data: { ...base, authorUserId: people.founder.id, kind: 'PITCH', visibility: 'PUBLIC', sector: 'CLIMATE_ENERGY', sectorTags: ['AI_DATA'], stage: 'SEED',
    summary: 'Software that balances supply and demand on local power grids in real time, cutting peak costs for utilities.', raising: true, amountMinEur: 800_000, amountMaxEur: 1_200_000,
    useOfFunds: 'Two utility pilots and a sales team for the Nordics.', tractionSummary: 'Two paid pilots, 1.4 GWh shifted in six months.', teamSize: 9,
    title: 'Demo GridFlex seed round', fullDescription: 'Fictional demo company. GridFlex forecasts household demand and shifts flexible loads.', companyName: 'Demo GridFlex UAB', website: 'https://gridflex.example', contactPhone: '+370 600 00001' } });
  await prisma.idea.create({ data: { ...base, authorUserId: people.founder.id, kind: 'PITCH', visibility: 'PRIVATE', sector: 'FINTECH', stage: 'PRE_SEED',
    summary: 'Invoice financing for small Baltic manufacturers, decided in minutes from accounting data.', raising: true, amountMinEur: 300_000, amountMaxEur: 500_000, teamSize: 4,
    title: 'Demo PayBridge pre-seed', fullDescription: 'Fictional demo company for private sharing.', companyName: 'Demo PayBridge', contactEmail: 'founder@demo.baltic-nexus.local',
    invites: { create: [{ userId: people.investor.id }] } } });
  await prisma.idea.create({ data: { ...base, authorUserId: owner2.id, kind: 'PATENT', visibility: 'PUBLIC', sector: 'MANUFACTURING_HARDWARE', patentStatus: 'FILED',
    summary: 'A recyclable binder that lets cross-laminated timber panels be separated and reused at end of life.', tractionSummary: 'Lab tests with two Lithuanian timber plants.',
    title: 'Reusable timber panel binder', fullDescription: 'Fictional demo patent application.', patentNumber: 'LT2026-0000', contactEmail: 'owner2@demo.baltic-nexus.local' } });
  await prisma.idea.create({ data: { ...base, authorUserId: owner2.id, kind: 'CONCEPT', visibility: 'PUBLIC', status: 'DRAFT', publishedAt: null, sector: 'FOOD_AGRICULTURE',
    summary: 'A shared cold-storage network for small farms around Vilnius, booked by the shelf.', title: 'Shelf-share cold storage', fullDescription: 'Fictional unpublished concept.', contactEmail: 'owner2@demo.baltic-nexus.local' } });
  await prisma.contactRequest.create({ data: { ideaId: grid.id, requesterId: people.investor.id, note: 'Grid flexibility is core to our thesis. Happy to talk.', expiresAt: new Date(now.getTime() + 14 * 86_400_000) } });
  return { grid: grid.id };
}
