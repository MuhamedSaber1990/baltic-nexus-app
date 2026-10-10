import type { PrismaService } from '../prisma.service.js';

/** Legal-form words that differ between listings of the same organization. */
const LEGAL = /\b(uab|ab|mb|vsi|všį|iį|oü|ou|as|sia|ltd|llc|inc|gmbh|plc|co|company|corp|group)\b/g;

/** A comparable form of an organization name: lower-case, no accents, legal forms or punctuation. */
export function normalizeOrgName(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(LEGAL, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** The registrable part of a website address, without "www.", or null. */
export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, '') || null; } catch { return null; }
}

/** Hosts that belong to event platforms or social networks, never to the organizer itself. */
const PLATFORM_HOSTS = /(^|\.)(eventbrite\.[a-z.]+|lu\.ma|luma\.com|meetup\.com|facebook\.com|linkedin\.com|instagram\.com|x\.com|twitter\.com|youtube\.com|google\.com|ticketmaster\.[a-z.]+|bilietai\.lt|kakava\.lt)$/;
export const organizerHost = (url: string | null | undefined) => { const h = hostOf(url); return h && !PLATFORM_HOSTS.test(h) ? h : null; };

export type OrgRef = { id: string; slug: string; name: string; kind: string };

/** An existing active organization that is the same organizer: same website, else the same normalized name. */
export async function findOrganizer(prisma: PrismaService, name: string | null | undefined, url: string | null | undefined): Promise<OrgRef | null> {
  const select = { id: true, slug: true, name: true, kind: true } as const;
  const host = organizerHost(url);
  if (host) {
    const byHost = await prisma.organization.findFirst({ where: { status: 'ACTIVE', website: { contains: host, mode: 'insensitive' } }, select: { ...select, website: true } });
    if (byHost && hostOf(byHost.website) === host) return { id: byHost.id, slug: byHost.slug, name: byHost.name, kind: byHost.kind };
  }
  const key = name ? normalizeOrgName(name) : '';
  if (key.length < 3) return null;
  const firstWord = key.split(' ')[0]!;
  const candidates = await prisma.organization.findMany({ where: { status: 'ACTIVE', name: { contains: firstWord, mode: 'insensitive' } }, select, take: 50 });
  return candidates.find((o) => normalizeOrgName(o.name) === key) ?? null;
}
