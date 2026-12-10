'use client';

// "Save" on the Overview and the Builder (docs/insights-plan.md I10): names the current address and stores it for
// the team. Shown to signed-in staff only; the server action checks the session again.

import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import { saveReportAction, type SaveState } from '../(data)/reports/actions';
import { REPORT_NAME_MAX, REPORTS_PATH } from '../../lib/reports';
import { Icon } from './icons';
import s from './save-report.module.css';

export function SaveReport({ path, suggested }: { path: string; suggested: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<SaveState, FormData>(saveReportAction, null);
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
    {open && <form action={action} className={s.pop}>
      <input type="hidden" name="path" value={path} />
      <label htmlFor="report-name">Save this view for the team</label>
      <input id="report-name" name="name" defaultValue={suggested.slice(0, REPORT_NAME_MAX)} maxLength={REPORT_NAME_MAX} required autoFocus />
      <div className={s.row}>
        <button disabled={pending}>{pending ? 'Saving…' : 'Save'}</button>
        <Link href={REPORTS_PATH} prefetch={false} className={s.list}>All reports</Link>
      </div>
      {state && 'error' in state && <p className={s.error} role="alert">{state.error}</p>}
      {state && 'saved' in state && <p className={s.saved} role="status">Saved as “{state.name}”.</p>}
    </form>}
  </div>;
}
