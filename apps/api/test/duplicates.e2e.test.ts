import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bootApp, persona, RUN } from './helpers.js';

let app: INestApplication;
let prisma: any;
let admin: Awaited<ReturnType<typeof persona>>;
const soon = (h: number) => new Date(Date.now() + h * 3_600_000);

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  admin = await persona(app, prisma, 'dup-admin', { platformRole: 'ADMIN' });
});
afterAll(async () => { await app.close(); });

/** Two listings of one event from two sources, put up for review as a pair. */
async function pair(tag: string, second: Record<string, unknown> = {}) {
  const base = { startsAt: soon(70), endsAt: soon(72), city: 'Vilnius', country: 'Lithuania', venueName: `Hall ${RUN}` };
  const a = await prisma.event.create({ data: { ...base, title: `Robotics day ${tag} ${RUN}`, status: 'PUBLISHED' } });
  const b = await prisma.event.create({ data: { ...base, title: `Robotics Day Vilnius ${tag} ${RUN}`, status: 'PUBLISHED', ...second } });
  const src = await prisma.eventSource.create({ data: { name: `Dup source ${tag} ${RUN}`, type: 'RSS', status: 'APPROVED' } });
  const link = await prisma.eventSourceLink.create({ data: { eventId: b.id, sourceId: src.id, sourceUrl: `https://example.test/${tag}/${RUN}` } });
  const [x, y] = [a.id, b.id].sort();
  const candidate = await prisma.duplicateCandidate.create({ data: { eventAId: x, eventBId: y, score: 0.82, matchReasons: {} } });
  return { a, b, link, candidate };
}

describe('Duplicate review by an administrator', () => {
  it('undoes a merge: the dropped event, its source link and its attendee come back', async () => {
    const { a, b, link, candidate } = await pair('undo');
    const guest = await persona(app, prisma, 'dup-guest');
    await prisma.eventAttendance.create({ data: { eventId: b.id, userId: guest.user.id, status: 'GOING', source: 'SELF_DECLARED' } });

    const merged = (await admin.agent.post(`/api/admin/events/duplicates/${candidate.id}/merge`).expect(201)).body;
    expect(merged).toEqual({ keep: a.id, dropped: b.id });
    expect(await prisma.event.findUnique({ where: { id: b.id } })).toMatchObject({ status: 'UNPUBLISHED', mergedIntoId: a.id });
    expect((await prisma.eventSourceLink.findUnique({ where: { id: link.id } })).eventId).toBe(a.id);
    expect(await prisma.eventAttendance.count({ where: { eventId: a.id, userId: guest.user.id } })).toBe(1);

    await admin.agent.post('/api/admin/events/merges/undo').send({ keepId: a.id, dropId: b.id }).expect(201);
    expect(await prisma.event.findUnique({ where: { id: b.id } })).toMatchObject({ status: 'PUBLISHED', mergedIntoId: null });
    expect((await prisma.eventSourceLink.findUnique({ where: { id: link.id } })).eventId).toBe(b.id);
    expect(await prisma.eventAttendance.count({ where: { eventId: b.id, userId: guest.user.id } })).toBe(1);
    expect(await prisma.eventAttendance.count({ where: { eventId: a.id, userId: guest.user.id } })).toBe(0);
    // The pair is remembered as two events, so it is not put up for review again.
    expect((await prisma.duplicateCandidate.findUnique({ where: { id: candidate.id } })).status).toBe('NOT_DUPLICATE');
    expect(await prisma.auditEvent.count({ where: { action: 'event.merge_undone', recordId: a.id } })).toBe(1);
  });

  it('keeps a pair separate: both events stay, and one that waited for the decision is published', async () => {
    const { a, b, candidate } = await pair('keep', { status: 'PENDING_REVIEW' });
    const kept = (await admin.agent.post(`/api/admin/events/duplicates/${candidate.id}/keep`).expect(201)).body;
    expect(kept).toMatchObject({ status: 'NOT_DUPLICATE', reviewedByUserId: admin.user.id });
    expect(await prisma.event.findUnique({ where: { id: a.id } })).toMatchObject({ status: 'PUBLISHED', mergedIntoId: null });
    expect(await prisma.event.findUnique({ where: { id: b.id } })).toMatchObject({ status: 'PUBLISHED', mergedIntoId: null });
    // A decided pair cannot be merged afterwards.
    expect((await admin.agent.post(`/api/admin/events/duplicates/${candidate.id}/merge`)).status).toBe(404);
  });

  it('is closed to people who are not administrators', async () => {
    const { candidate } = await pair('closed');
    const user = await persona(app, prisma, 'dup-user');
    expect((await user.agent.post(`/api/admin/events/duplicates/${candidate.id}/merge`)).status).toBe(403);
    expect((await user.agent.post(`/api/admin/events/duplicates/${candidate.id}/keep`)).status).toBe(403);
  });
});
