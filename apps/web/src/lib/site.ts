/**
 * Public details shown in the footer, privacy notice and terms. Set them per deployment:
 * NEXT_PUBLIC_CONTROLLER_NAME (who is responsible for the data), NEXT_PUBLIC_CONTACT_EMAIL,
 * NEXT_PUBLIC_SITE_URL (the public address, used in robots.txt and the sitemap).
 */
export const site = {
  name: 'Baltic Nexus',
  url: (process.env.NEXT_PUBLIC_SITE_URL || 'https://balticnexus.dpdns.org').replace(/\/+$/, ''),
  controller: process.env.NEXT_PUBLIC_CONTROLLER_NAME || 'the Baltic Nexus team',
  contactEmail: process.env.NEXT_PUBLIC_CONTACT_EMAIL || 'hello@example.com',
  country: 'Lithuania',
  updated: '13 October 2026',
};
