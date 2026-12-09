import type { ReactNode } from 'react';
import { DataBanner } from '../components/data-banner';

/** Market pages show which data they use above their content. */
export default function MarketLayout({ children }: { children: ReactNode }) {
  return <><DataBanner /><main id="content">{children}</main></>;
}
