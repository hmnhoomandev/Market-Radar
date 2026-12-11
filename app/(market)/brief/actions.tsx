'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../components/icons';

/** Print the sheet, or copy it as plain text with the page address, for a message to a learner or a colleague. */
export function BriefActions({ text }: { text: string }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  return <>
    <button type="button" className="quiet" onClick={() => window.print()}><Icon name="print" size={15} />Print coaching sheet</button>
    <button type="button" className="quiet" onClick={async () => {
      try {
        await navigator.clipboard.writeText(`${text}\n\n${window.location.href}`);
        setCopied('yes');
      } catch {
        setCopied('no');
      }
      setTimeout(() => setCopied(null), 1800);
    }}><Icon name="copy" size={15} />{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : 'Copy as text'}</button>
    <span className="sr-only" role="status">{copied === 'yes' ? 'The brief was copied as text.' : copied === 'no' ? 'The brief could not be copied.' : ''}</span>
  </>;
}

/**
 * The month of the brief. Each choice is the page's own address with that month, so the rest of the filter stays;
 * without JavaScript the same addresses are listed as links.
 */
export function MonthSelect({ value, options }: { value: string; options: { href: string; label: string; value: string }[] }) {
  const router = useRouter();
  const current = options.find(option => option.value === value);
  return <select aria-label="Month of the brief" value={current?.href ?? ''}
    onChange={event => router.push(event.currentTarget.value, { scroll: false })}>
    {!current && <option value="" disabled>{value}</option>}
    {options.map(option => <option key={option.value} value={option.href}>{option.label}</option>)}
  </select>;
}
