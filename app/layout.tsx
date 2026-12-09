import type { Metadata } from 'next';
import './style.css';
import { Shell } from './components/shell';

export const metadata: Metadata = { title: 'Market Radar · Powercoders', description: 'The Swiss IT job market for Powercoders' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Shell>{children}</Shell></body></html>;
}
