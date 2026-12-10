'use client';

import { useState } from 'react';
import { Icon } from './icons';

/** A select that applies its form as soon as it changes; the form's Apply button stays for keyboards and no-JS. */
export function AutoSelect({ name, defaultValue, options, label }: {
  name: string; defaultValue: string; label: string; options: { value: string; label: string }[];
}) {
  return <select name={name} defaultValue={defaultValue} aria-label={label} onChange={event => event.currentTarget.form?.requestSubmit()}>
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}

/** Copies the page address, which holds the whole question (filters, dimensions, view). */
export function CopyLink() {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="quiet" onClick={async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }}><Icon name="link" size={15} />{copied ? 'Link copied' : 'Copy link'}</button>;
}
