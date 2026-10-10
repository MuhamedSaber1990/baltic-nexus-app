export interface VisitItem { type: 'EVENT' | 'MEETING'; at: string; endsAt: string | null; title: string; where: string | null; status: string; with: string | null; atEvent: string | null; rating: number | null }
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const defaultRange = () => ({ from: iso(new Date(Date.now() - 90 * 86_400_000)), to: iso(new Date(Date.now() + 90 * 86_400_000)) });
