import Link from 'next/link';

/** An unknown posting id. A link to a real posting also lands here for guests, who only see the demo data. */
export default function PostingNotFound() {
  return <section className="panel">
    <h2>Posting not found</h2>
    <p>There is no posting with this address in the data you can see. Real postings open only for signed-in staff;
      guests see the invented demo postings.</p>
    <p><Link className="text-link" href="/jobs">All jobs</Link> · <Link className="text-link" href="/signin">Sign in</Link></p>
  </section>;
}
