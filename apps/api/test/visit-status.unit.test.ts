import { describe, expect, it } from 'vitest';

const load = () => import('../dist/govilnius/visits.status.js');

describe('Visit status changes', () => {
  it('moves forward in the order, also over a step', async () => {
    const { canMoveVisit } = await load();
    expect(canMoveVisit('RFI_RECEIVED', 'PLANNED')).toBe(true);
    expect(canMoveVisit('PLANNED', 'IN_PROGRESS')).toBe(true);
    expect(canMoveVisit('PLANNED', 'COMPLETED')).toBe(true);
  });

  it('never moves back', async () => {
    const { canMoveVisit } = await load();
    expect(canMoveVisit('IN_PROGRESS', 'PLANNED')).toBe(false);
    expect(canMoveVisit('AWAITING_FEEDBACK', 'RFI_RECEIVED')).toBe(false);
  });

  it('can be cancelled only while it is open', async () => {
    const { canMoveVisit } = await load();
    expect(canMoveVisit('RFI_RECEIVED', 'CANCELLED')).toBe(true);
    expect(canMoveVisit('AWAITING_FEEDBACK', 'CANCELLED')).toBe(true);
    expect(canMoveVisit('COMPLETED', 'CANCELLED')).toBe(false);
    expect(canMoveVisit('CANCELLED', 'PLANNED')).toBe(false);
  });

  it('refuses a status that does not exist', async () => {
    const { canMoveVisit } = await load();
    expect(canMoveVisit('PLANNED', 'DONE')).toBe(false);
    expect(canMoveVisit('DONE', 'PLANNED')).toBe(false);
  });
});
