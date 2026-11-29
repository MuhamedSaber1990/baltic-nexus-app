import type { MetadataRoute } from 'next';
import { site } from '@/lib/site';

/** Public pages may be indexed. Pages that need an account, private links and the admin area may not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/events', '/help', '/about', '/privacy', '/terms'],
      disallow: ['/admin', '/dashboard', '/account', '/messages', '/notifications', '/network', '/people', '/organizations', '/ideas', '/visits', '/govilnius', '/calendar', '/feedback', '/invite', '/v/', '/login', '/onboarding', '/set-password'],
    },
    sitemap: `${site.url}/sitemap.xml`,
  };
}
