import type { ReactNode } from 'react';

/** Market pages: each one says which data it shows in its own head (components/page-head.tsx). */
export default function MarketLayout({ children }: { children: ReactNode }) {
  return <main id="content">{children}</main>;
}
