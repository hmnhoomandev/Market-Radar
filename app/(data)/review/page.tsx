// The spot check of 20 postings had its own page; checking is now part of the Quality tab (docs/guided-data-plan.md §5).

import { redirect } from 'next/navigation';

export default function Review() {
  redirect('/quality?tab=quality');
}
