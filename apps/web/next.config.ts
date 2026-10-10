import type { NextConfig } from 'next';

// Development: the browser calls /api on this origin and Next.js proxies it to the local API.
// Production: NEXT_PUBLIC_API_URL is set and the browser calls the API directly, so no proxy is configured.
const publicApi = process.env.NEXT_PUBLIC_API_URL;
const devApi = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // The camera is used only by the organizers' ticket scanner on this site.
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  async rewrites() {
    return publicApi ? [] : [{ source: '/api/:path*', destination: `${devApi}/api/:path*` }];
  },
  // The deal flow became the Idea Panel; keep old links working.
  async redirects() {
    return [{ source: '/deals', destination: '/ideas', permanent: true }, { source: '/deals/:path*', destination: '/ideas', permanent: true },
      // Business Pages became Organizations.
      { source: '/pages', destination: '/organizations', permanent: true }, { source: '/pages/:slug*', destination: '/organizations/:slug*', permanent: true },
      // Creating and submitting events became one page.
      { source: '/events/submit', destination: '/events/new', permanent: true }];
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  poweredByHeader: false,
  agentRules: false,
};

export default nextConfig;
