/** The order of a visit's life. A visit only moves forward in it; skipping a step is allowed. */
export const VISIT_ORDER = ['RFI_RECEIVED', 'PLANNED', 'IN_PROGRESS', 'AWAITING_FEEDBACK', 'COMPLETED'] as const;

/**
 * Allowed status changes: forward in the order, or to CANCELLED from any status that is still open.
 * COMPLETED and CANCELLED are final.
 */
export function canMoveVisit(from: string, to: string): boolean {
  if (from === 'COMPLETED' || from === 'CANCELLED') return false;
  if (to === 'CANCELLED') return true;
  const a = VISIT_ORDER.indexOf(from as (typeof VISIT_ORDER)[number]), b = VISIT_ORDER.indexOf(to as (typeof VISIT_ORDER)[number]);
  return a >= 0 && b > a;
}
