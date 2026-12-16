'use client';

// One filter as a button that opens a list with a search field and checkboxes. It is a <details> around a GET form, so
// it also works without JavaScript; the script adds the search, "Clear" and closing on Escape or a click outside.

import Form from 'next/form';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import s from './filters.module.css';

export type MenuOption = { name: string; value: string; label: string; checked: boolean; title?: string; count?: number; depth?: number };
/** `head`: a choice that holds all the group's options, so that one tick takes them all. */
export type MenuGroup = { head?: MenuOption; options: MenuOption[] };

/** Long lists get a search field; short ones do not need it. */
const SEARCH_FROM = 8;

/** Lower case without accents, so that "zurich" finds "Zürich". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const idOf = (option: MenuOption) => `${option.name}=${option.value}`;

/** A group's rows with their depth: whether a ticked row above holds each one, and whether the search shows it. */
function rowsOf(group: MenuGroup, picked: Set<string>, matches: (option: MenuOption) => boolean) {
  const list = [
    ...(group.head ? [{ option: group.head, depth: 0 }] : []),
    ...group.options.map(option => ({ option, depth: group.head ? option.depth ?? 1 : 0 })),
  ];
  return list.map((row, index) => {
    // Above: the nearest row of each smaller depth. Below: the following rows of a greater depth.
    let depth = row.depth;
    const above: MenuOption[] = [];
    for (let i = index - 1; i >= 0 && depth > 0; i--) if (list[i].depth < depth) { above.push(list[i].option); depth = list[i].depth; }
    const end = list.findIndex((other, i) => i > index && other.depth <= row.depth);
    const below = list.slice(index + 1, end < 0 ? list.length : end);
    return {
      ...row, covered: above.some(option => picked.has(idOf(option))),
      shown: matches(row.option) || below.some(other => matches(other.option)) || Boolean(group.head && matches(group.head)),
    };
  });
}

/** A menu closes on Escape or a click outside it. */
function useClosing() {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => { if (box.current) box.current.open = false; };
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
  const options = groups.flatMap(group => (group.head ? [group.head, ...group.options] : group.options));
  const count = options.filter(option => option.checked).length;
  const [picked, setPicked] = useState(() => new Set(options.filter(option => option.checked).map(idOf)));
  const pick = (id: string, on: boolean) => setPicked(current => {
    const next = new Set(current);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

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
        {groups.map(group => {
          const rows = rowsOf(group, picked, matches);
          return <fieldset key={group.head?.value ?? ''} aria-label={group.head?.label ?? label} hidden={!rows.some(row => row.shown)}>
            {rows.map(({ option, depth, covered, shown }) =>
              <label key={idOf(option)} hidden={!shown} title={option.title} data-depth={depth} data-head={option === group.head || undefined}>
                {/* A row under a ticked one is part of it: shown ticked, and left out of the address. */}
                <input type="checkbox" name={option.name} value={option.value} checked={covered || picked.has(idOf(option))} disabled={covered}
                  onChange={event => pick(idOf(option), event.target.checked)} />
                <span>{option.label}</span>
                {option.count !== undefined && <small>{option.count}</small>}
              </label>)}
          </fieldset>;
        })}
        {!options.some(matches) && <p>Nothing found</p>}
      </div>
      <div className={s.popFoot}>
        <button type="button" className={s.clear} onClick={() => setPicked(new Set())}>Clear</button>
        <button type="submit" className="button">Apply</button>
      </div>
    </Form>
  </details>;
}
