import type { Metadata } from 'next';
import { DM_Mono, DM_Sans, Manrope } from 'next/font/google';
import './globals.css';
import { Providers } from '@/components/providers';
import { Shell } from '@/components/shell';
import { THEME_SCRIPT } from '@/lib/theme';

const sans = DM_Sans({ subsets: ['latin', 'latin-ext'], variable: '--font-dm-sans' });
const head = Manrope({ subsets: ['latin', 'latin-ext'], variable: '--font-manrope' });
const mono = DM_Mono({ subsets: ['latin', 'latin-ext'], weight: ['400', '500'], variable: '--font-dm-mono' });

export const metadata: Metadata = { title: 'Baltic Nexus', description: 'Startup, tech and investor events across Lithuania, networking and investor visits.' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${head.variable} ${mono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} /></head>
      <body><Providers><Shell>{children}</Shell></Providers></body>
    </html>
  );
}
