'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import { saveReportAction, type SaveState } from '../(data)/reports/actions';
import { REPORT_NAME_MAX, REPORTS_PATH } from '../../lib/reports';
import { saveBrowserReport } from './browser-reports';
import { Icon } from './icons';
import s from './save-report.module.css';

export function SaveReport({ path, suggested, team }: { path: string; suggested: string; team: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', escape); };
  }, [open]);

  return <div className={s.save} ref={box}>
    <button type="button" className="button quiet" onClick={() => setOpen(!open)} aria-expanded={open}>
      <Icon name="bookmark" size={15} />Save</button>
    {open && <SaveForm key={path} path={path} suggested={suggested} team={team} />}
  </div>;
}

/** The result lives with the open form: closing it or changing the view forgets an earlier "Saved". */
function SaveForm({ path, suggested, team }: { path: string; suggested: string; team: boolean }) {
  const [state, action, pending] = useActionState<SaveState, FormData>(saveReportAction, null);
  const [browserState, setBrowserState] = useState<SaveState>(null);
  const result = team ? state : browserState;
  function saveLocally(form: FormData) {
    try {
      const name = saveBrowserReport(path, String(form.get('name') ?? ''));
      setBrowserState({ saved: true, name });
    } catch {
      setBrowserState({ error: 'Could not save this report in this browser.' });
    }
  }
  return <form action={team ? action : saveLocally} className={s.pop}>
      <input type="hidden" name="path" value={path} />
      <label htmlFor="report-name">{team ? 'Save this view for the team' : 'Save this view in this browser'}</label>
      <input id="report-name" name="name" defaultValue={suggested.slice(0, REPORT_NAME_MAX)} maxLength={REPORT_NAME_MAX} required autoFocus />
      <div className={s.row}>
        <button disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
        <Link href={REPORTS_PATH} prefetch={false} className={s.list}>All reports</Link>
      </div>
      {result && 'error' in result && <p className={s.error} role="alert">{result.error}</p>}
      {result && 'saved' in result && <p className={s.saved} role="status">Saved as “{result.name}”.</p>}
  </form>;
}
