'use client';

// One filter as a button that opens a list with a search field and checkboxes. It is a <details> around a GET form, so
// it also works without JavaScript; the script adds the search, "Clear" and closing on Escape or a click outside.

import Form from 'next/form';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import s from './filters.module.css';

export type MenuOption = { name: string; value: string; label: string; checked: boolean; title?: string };
export type MenuGroup = { label?: string; options: MenuOption[] };

/** Long lists get a search field; short ones do not need it. */
const SEARCH_FROM = 8;

/** Lower case without accents, so that "zurich" finds "Zürich". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** A menu closes on Escape or a click outside it. */
function useClosing() {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
      const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, []);
  return box;
}

/** The period's two selects behind one button; `on` marks that a period is chosen. */
export function PeriodMenu({ on, children }: { on: boolean; children: ReactNode }) {
  const box = useClosing();
  return <details ref={box} className={s.menu}>
    <summary data-on={on || undefined}>Period</summary>
    <div className={s.pop} data-period>{children}</div>
  </details>;
}

export function FilterMenu({ label, action, groups, children }: {
  label: string; action: string; groups: MenuGroup[];
  /** Hidden inputs that carry the rest of the query. */
  children: ReactNode;
}) {
  const box = useClosing();
  const [words, setWords] = useState('');
  const options = groups.flatMap(group => group.options);
  const count = options.filter(option => option.checked).length;
  const close = () => { if (box.current) box.current.open = false; };

  const wanted = plain(words.trim());
  const matches = (option: MenuOption) => !wanted || plain(option.label).includes(wanted);

  return <details ref={box} className={s.menu} onToggle={event => {
    const menu = event.currentTarget;
    if (!menu.open) return setWords('');
    // Near the right edge the list opens to the left.
    menu.dataset.align = menu.getBoundingClientRect().left > window.innerWidth - 300 ? 'end' : 'start';
    menu.querySelector<HTMLInputElement>('input[type=search]')?.focus();
  }}>
    <summary data-on={count > 0 || undefined}>{label}{count > 0 && <b>{count}</b>}</summary>
    <Form action={action} scroll={false} prefetch={false} className={s.pop} onSubmit={event => event.currentTarget.closest('details')?.removeAttribute('open')}>
      {children}
      {options.length >= SEARCH_FROM && <input type="search" className={s.search} placeholder="Search…" aria-label={`Search in ${label}`}
        value={words} onChange={event => setWords(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />}
      <div className={s.options}>
        {groups.map(group => <fieldset key={group.label ?? ''} hidden={!group.options.some(matches)}>
          {group.label && <legend>{group.label}</legend>}
          {group.options.map(option => <label key={`${option.name}=${option.value}`} hidden={!matches(option)} title={option.title}>
            <input type="checkbox" name={option.name} value={option.value} defaultChecked={option.checked} />
            <span>{option.label}</span>
          </label>)}
        </fieldset>)}
        {!options.some(matches) && <p>Nothing found</p>}
      </div>
      <div className={s.popFoot}>
        <button type="button" className={s.clear} onClick={event => {
          event.currentTarget.form?.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach(input => { input.checked = false; });
        }}>Clear</button>
        <button type="submit" className="button">Apply</button>
      </div>
    </Form>
  </details>;
}
