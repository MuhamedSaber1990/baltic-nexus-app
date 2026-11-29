import type { MetadataRoute } from 'next';
import { site } from '@/lib/site';

export const revalidate = 3600;

/** The public pages and every published event. If the API does not answer, the fixed pages are still listed. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = ['', '/events', '/help', '/about', '/privacy', '/terms'].map((path) => ({ url: `${site.url}${path}`, changeFrequency: path === '/events' ? 'daily' : 'monthly' }));
  const api = process.env.NEXT_PUBLIC_API_URL || process.env.API_INTERNAL_URL || 'http://localhost:4000';
  try {
    const res = await fetch(`${api}/api/events`, { next: { revalidate } });
    if (!res.ok) return fixed;
    const events = (await res.json()) as { id: string }[];
    return [...fixed, ...events.map((e) => ({ url: `${site.url}/events/${e.id}`, changeFrequency: 'weekly' as const }))];
  } catch {
    return fixed;
  }
}
