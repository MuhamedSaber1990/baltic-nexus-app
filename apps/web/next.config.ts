import type { NextConfig } from 'next';

const api = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  // The browser only talks to this origin; /api is proxied to the NestJS API so session cookies stay first-party.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
  poweredByHeader: false,
  agentRules: false,
};

export default nextConfig;
