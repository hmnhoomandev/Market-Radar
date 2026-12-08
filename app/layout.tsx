import type { Metadata } from 'next';
import './style.css';

export const metadata: Metadata = { title: 'Market Radar · Powercoders', description: 'Swiss labour-market intelligence for Powercoders' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
