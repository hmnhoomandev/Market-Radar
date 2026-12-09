'use client';

import Link from "next/link";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main id="content"><section className="panel"><h1>Market Radar could not load this page</h1><p>Try again or return to the overview.</p><div className="actions"><button onClick={reset}>Try again</button><Link href="/">Market overview</Link></div></section></main>;
}
