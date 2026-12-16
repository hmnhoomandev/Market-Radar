'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { REPORT_NAME_MAX, reportAddress } from '../../lib/reports';
import { Panel } from './panel';

const KEY = 'market-radar-demo-reports';
const EVENT = 'market-radar-demo-reports-change';
type BrowserReport = { id: string; name: string; path: string };

function snapshot() {
  try { return localStorage.getItem(KEY) ?? '[]'; } catch { return '[]'; }
}

function reports(value: string): BrowserReport[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is BrowserReport =>
      item && typeof item.id === 'string' && typeof item.name === 'string' &&
      typeof item.path === 'string' && reportAddress(item.path)?.path === item.path);
  } catch {
    return [];
  }
}

function write(items: BrowserReport[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(update: () => void) {
  window.addEventListener('storage', update);
  window.addEventListener(EVENT, update);
  return () => {
    window.removeEventListener('storage', update);
    window.removeEventListener(EVENT, update);
  };
}

export function saveBrowserReport(path: string, name: string) {
  const target = reportAddress(path);
  const clean = name.trim();
  if (!target || !clean || clean.length > REPORT_NAME_MAX) throw new Error('Enter a valid report name.');
  write([{ id: crypto.randomUUID(), name: clean, path: target.path }, ...reports(snapshot())]);
  return clean;
}

/** `aside`: on the team's page, a panel that shows only when this browser holds reports saved without signing in. */
export function BrowserReports({ aside = false }: { aside?: boolean }) {
  const items = reports(useSyncExternalStore(subscribe, snapshot, () => '[]'));
  const [error, setError] = useState('');
  function change(id: string, newName?: string) {
    const current = reports(snapshot());
    const name = newName?.trim();
    if (name !== undefined && (!name || name.length > REPORT_NAME_MAX)) {
      setError('Enter a valid report name.');
      return;
    }
    try {
      write(name === undefined
        ? current.filter(item => item.id !== id)
        : current.map(item => item.id === id ? { ...item, name } : item));
      setError('');
    } catch {
      setError('Could not update this report in this browser.');
    }
  }
  const content = <>
    <p>{aside ? 'Saved without signing in: only this browser sees them.' : 'Reports are saved in this browser only.'}</p>
    {error && <p role="alert">{error}</p>}
    {items.length ? <ul className="button-list">
      {items.map(item => <li key={item.id} className="button-row">
        <Link className="text-link" href={item.path}>{item.name}</Link>
        <details>
          <summary>Rename</summary>
          <form action={form => change(item.id, String(form.get('name') ?? ''))}>
            <label>New name<input name="name" key={item.name} defaultValue={item.name} maxLength={REPORT_NAME_MAX} required /></label>
            <button type="submit">Save name</button>
          </form>
        </details>
        <button type="button" className="quiet" aria-label={`Delete ${item.name}`}
          onClick={() => change(item.id)}>Delete</button>
      </li>)}
    </ul> : <p className="empty">Use Save in Overview or Builder to keep a view here.</p>}
    {!aside && <p className="button-row"><Link className="button quiet" href="/builder">Open the Builder</Link></p>}
  </>;
  if (!aside) return content;
  return items.length ? <Panel title="Saved in this browser">{content}</Panel> : null;
}
