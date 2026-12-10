'use client';

import Link from 'next/link';

/** A page that failed to render: one card with a way to try again (docs/redesign-plan.md step 6). */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main id="content">
    <div className="state">
      <section className="panel card" aria-label="Error">
        <header className="panel-head"><h2>This page could not load</h2></header>
        <p className="empty">Something went wrong on the server. Try again, or go back to the overview.</p>
        <p className="button-row"><button type="button" onClick={reset}>Try again</button><Link className="button quiet" href="/">Overview</Link></p>
      </section>
    </div>
  </main>;
}
