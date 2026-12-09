import type { ReactNode } from 'react';

export default function DataLayout({ children }: { children: ReactNode }) {
  return <main id="content">{children}</main>;
}
