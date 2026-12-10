'use client';

import { useState } from 'react';
import { Icon } from './icons';

type Option = { value: string; label: string };

/**
 * A select that applies its form as soon as it changes; the form's Apply button stays for keyboards and no-JS.
 * A placeholder ("+ Canton") is shown first and cannot be picked again; groups become optgroups.
 */
export function AutoSelect({ name, defaultValue, options = [], groups = [], label, placeholder, className }: {
  name: string; defaultValue: string; label: string; options?: Option[]; groups?: { label: string; options: Option[] }[];
  placeholder?: string; className?: string;
}) {
  return <select name={name} defaultValue={defaultValue} aria-label={label} className={className}
    onChange={event => event.currentTarget.form?.requestSubmit()}>
    {placeholder && <option value="" disabled>{placeholder}</option>}
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    {groups.map(group => <optgroup key={group.label} label={group.label}>
      {group.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </optgroup>)}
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
