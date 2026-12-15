import { Suspense } from 'react';
import { NavRadar } from './components/nav-radar';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './style.css';
import { Shell } from './components/shell';

export const metadata: Metadata = { title: 'Market Radar · Powercoders', description: 'The Swiss IT job market for Powercoders' };

/** Inter, served from the app itself: browsers make no request to Google (docs/redesign-plan.md V1). */
const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-inter', display: 'swap' });

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={inter.variable}><body><Shell>{children}<Suspense><NavRadar /></Suspense></Shell></body></html>;
}
