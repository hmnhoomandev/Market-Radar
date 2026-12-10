'use client';

// The AI Radar panel (docs/insights-plan.md I15, I19, I20): a button on every page opens a chat on the right.
// Each answer comes with the figures it was built from and links to check them. The conversation stays while
// the user moves between pages, and for the browser session; a change of data (sign-in) starts a new one.

import Link from 'next/link';
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { number, percent, shortMonth } from '../../lib/format';
import { RADAR_LIMITS, RADAR_PATH, type Figure, type RadarEvent } from '../../lib/radar/types';
import { Icon } from './icons';
import s from './radar.module.css';

type Message = { id: number; role: 'user' | 'assistant'; text: string; figures: Figure[]; status: string | null; error: boolean };
type Stored = { data: string; messages: Message[] };

const STORE = 'market-radar-chat';
const EXAMPLES = [
  'What should a beginner learn to get a data job?',
  'Where are the most jobs for our learners?',
  'Which employers in Zürich hire beginners?',
  'Which skills are growing?',
];
/** The Builder's four validated series colours, for a trend with several lines. */
const LINES = ['#a52442', '#257de0', '#e0a100', '#00a888'];

export function RadarPanel({ data }: { data: 'demo' | 'real' }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  // The conversation of this browser session, unless it was about the other data.
  useEffect(() => {
    try {
      const stored = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as Stored | null;
      if (stored?.data === data && Array.isArray(stored.messages)) {
        const kept = stored.messages.filter(message => !message.status);
        // Restoring stored state after the first render, so server and client render the same page.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMessages(kept);
        nextId.current = Math.max(0, ...kept.map(message => message.id)) + 1;
      }
    } catch { /* a broken entry starts a new conversation */ }
  }, [data]);
  useEffect(() => {
    try { sessionStorage.setItem(STORE, JSON.stringify({ data, messages: messages.slice(-24) } satisfies Stored)); } catch { /* storage full or off */ }
  }, [data, messages]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages, open]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const update = (id: number, change: (message: Message) => Message) =>
    setMessages(current => current.map(message => (message.id === id ? change(message) : message)));

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const history = messages.filter(message => !message.error && !message.status && message.text)
      .map(message => ({ role: message.role, text: message.text })).slice(-RADAR_LIMITS.history);
    const asked: Message = { id: nextId.current++, role: 'user', text, figures: [], status: null, error: false };
    const answer: Message = { id: nextId.current++, role: 'assistant', text: '', figures: [], status: 'Reading the question…', error: false };
    setMessages(current => [...current, asked, answer]);
    setDraft('');
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const fail = (error: string) => update(answer.id, message => ({ ...message, text: error, status: null, error: true }));
    try {
      const response = await fetch(RADAR_PATH, {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text, history, page: window.location.pathname + window.location.search }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        fail(body?.error ?? 'AI Radar could not answer just now. Please try again in a minute.');
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let answered = false;
      for (;;) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const lines = buffer.split('\n');
        buffer = done ? '' : lines.pop() ?? '';
        for (const line of lines.filter(Boolean)) {
          const event = JSON.parse(line) as RadarEvent;
          if (event.type === 'status') update(answer.id, message => ({ ...message, status: event.text }));
          else if (event.type === 'figure') update(answer.id, message => ({ ...message, figures: [...message.figures, event.figure] }));
          else if (event.type === 'answer') { answered = true; update(answer.id, message => ({ ...message, text: event.text, status: null })); }
          else { answered = true; fail(event.text); }
        }
        if (done) break;
      }
      if (!answered) fail('The answer was cut off. Please try again.');
    } catch (error) {
      if ((error as Error).name === 'AbortError') setMessages(current => current.filter(message => message.id !== answer.id));
      else fail('AI Radar could not be reached. Check the connection and try again.');
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  const submit = (event: FormEvent) => { event.preventDefault(); void ask(draft); };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void ask(draft); }
  };
  const restart = () => { abort.current?.abort(); setMessages([]); setBusy(false); input.current?.focus(); };
  // On a phone the panel covers the page, so a link closes it to show where it leads.
  const followed = () => { if (window.matchMedia('(max-width: 900px)').matches) setOpen(false); };

  return <>
    <button type="button" className={s.launcher} onClick={() => setOpen(true)} hidden={open} aria-haspopup="dialog" aria-expanded={open} data-radar-launcher>
      <Icon name="radar" size={18} /><span>AI Radar</span>
    </button>
    <section className={s.panel} role="dialog" aria-modal="false" aria-label="AI Radar" hidden={!open} data-print="hide">
      <header className={s.head}>
        <span className={s.mark}><Icon name="radar" size={18} /></span>
        <div className={s.title}><b>AI Radar</b>
          <span className={s.data} data-kind={data}>{data === 'demo' ? 'Answers from demo data' : 'Answers from real data'}</span></div>
        <button type="button" className="icon-button" onClick={restart} title="New conversation" aria-label="New conversation" disabled={!messages.length}>
          <Icon name="plus" size={16} /></button>
        <button type="button" className="icon-button" onClick={() => setOpen(false)} title="Close" aria-label="Close AI Radar">
          <Icon name="close" size={16} /></button>
      </header>

      <div className={s.messages} aria-live="polite">
        {!messages.length && <div className={s.welcome}>
          <p>Ask about the Swiss IT job market in your language. I answer from the {data === 'demo' ? 'demo' : 'real'} job data on this site and show the charts behind each answer.</p>
          <p className={s.hint}>Questions about &quot;this selection&quot; use the filter of the page you are on.</p>
          <div className={s.examples}>
            {EXAMPLES.map(example => <button type="button" key={example} className={s.example} onClick={() => void ask(example)}>{example}</button>)}
          </div>
        </div>}
        {messages.map(message => message.role === 'user'
          ? <p key={message.id} className={s.question}>{message.text}</p>
          : <div key={message.id} className={s.answer} data-error={message.error || undefined}>
            {message.status && <p className={s.status}><i aria-hidden="true" />{message.status}</p>}
            {message.text && <RichText text={message.text} />}
            {message.figures.map(figure => <FigureCard key={figure.id} figure={figure} onFollow={followed} />)}
          </div>)}
        <div ref={end} />
      </div>

      <form className={s.ask} onSubmit={submit}>
        <textarea ref={input} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={keys} rows={2}
          maxLength={RADAR_LIMITS.question} placeholder="Ask a question…" aria-label="Your question" />
        <button type="submit" disabled={busy || !draft.trim()} aria-label="Ask" title="Ask"><Icon name="send" size={16} /></button>
      </form>
      <p className={s.foot}>AI can be wrong: check the numbers in the charts and the links under each answer.</p>
    </section>
  </>;
}

/** The answer's text: paragraphs, lists and **bold**; nothing else is interpreted. */
function RichText({ text }: { text: string }) {
  const inline = (line: string) => line.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <b key={index}>{part.slice(2, -2)}</b> : <Fragment key={index}>{part}</Fragment>);
  const blocks: ReactNode[] = [];
  for (const [index, block] of text.split(/\n\s*\n/).entries()) {
    const lines = block.split('\n').map(line => line.trim()).filter(Boolean);
    const item = /^([-*•]|\d+[.)])\s+/;
    if (lines.length && lines.every(line => item.test(line))) {
      const Tag = /^\d/.test(lines[0]) ? 'ol' : 'ul';
      blocks.push(<Tag key={index}>{lines.map((line, row) => <li key={row}>{inline(line.replace(item, ''))}</li>)}</Tag>);
    } else {
      blocks.push(<p key={index}>{lines.map((line, row) => <Fragment key={row}>{row > 0 && <br />}{inline(line.replace(/^#+\s*/, ''))}</Fragment>)}</p>);
    }
  }
  return <div className={s.text}>{blocks}</div>;
}

function FigureCard({ figure, onFollow }: { figure: Figure; onFollow: () => void }) {
  return <figure className={s.figure}>
    <figcaption><b>{figure.title}</b><span>{figure.note}</span></figcaption>
    {figure.kind === 'bars' && <Bars figure={figure} onFollow={onFollow} />}
    {figure.kind === 'numbers' && <dl className={s.numbers}>
      {figure.numbers.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd><small>{item.detail}</small></div>)}
    </dl>}
    {figure.kind === 'trend' && <Trend figure={figure} />}
    {figure.kind === 'table' && <Table figure={figure} onFollow={onFollow} />}
    <div className={s.links}>
      {figure.links.map(link => <Link key={link.label} href={link.href} prefetch={false} onClick={onFollow}>{link.label}<Icon name="arrow" size={13} className="go" /></Link>)}
    </div>
  </figure>;
}

function Bars({ figure, onFollow }: { figure: Extract<Figure, { kind: 'bars' }>; onFollow: () => void }) {
  const max = Math.max(...figure.rows.map(row => Math.abs(row.value)), 1e-9);
  const value = (row: (typeof figure.rows)[number]) => figure.unit === 'points'
    ? `${row.value > 0 ? '+' : row.value < 0 ? '−' : ''}${Math.abs(row.value).toFixed(1)} pp`
    : figure.unit === 'share' ? percent(row.share, 10) : number(row.value);
  return <ol className={s.bars}>
    {figure.rows.map(row => {
      const body = <>
        <span className={s.barLabel} title={row.label}>{row.label}</span>
        <span className={s.track}><i style={{ width: `${Math.max(2, (Math.abs(row.value) / max) * 100)}%` }} data-negative={row.value < 0 || undefined} /></span>
        <span className={s.barValue} data-tone={figure.unit === 'points' ? (row.value < 0 ? 'down' : 'up') : undefined}>{value(row)}</span>
        {figure.unit === 'jobs' && <span className={s.barShare}>{percent(row.share, 10)}</span>}
      </>;
      return <li key={row.label}>{row.href
        ? <Link href={row.href} prefetch={false} onClick={onFollow} className={s.bar} title={`${row.label}: show the jobs`}>{body}</Link>
        : <div className={s.bar}>{body}</div>}</li>;
    })}
    {figure.more > 0 && <li className={s.more}>and {number(figure.more)} more</li>}
  </ol>;
}

function Trend({ figure }: { figure: Extract<Figure, { kind: 'trend' }> }) {
  const [width, height, left, bottom, top] = [340, 120, 30, 18, 8];
  const max = Math.max(1, ...figure.series.flatMap(series => series.counts));
  const x = (index: number) => left + (index * (width - left - 6)) / Math.max(1, figure.months.length - 1);
  const y = (count: number) => top + (1 - count / max) * (height - top - bottom);
  return <div className={s.trend}>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${figure.title}: ${figure.series.map(series => `${series.label} ${series.counts.join(', ')}`).join('; ')}`}>
      <line x1={left} x2={width - 6} y1={y(0)} y2={y(0)} className={s.axis} />
      <line x1={left} x2={width - 6} y1={y(max)} y2={y(max)} className={s.grid} />
      <text x={left - 6} y={y(max) + 4} textAnchor="end">{number(max)}</text>
      <text x={left - 6} y={y(0) + 4} textAnchor="end">0</text>
      {figure.months.length > 0 && <>
        <text x={x(0)} y={height - 3} textAnchor="start">{shortMonth(figure.months[0])}</text>
        <text x={x(figure.months.length - 1)} y={height - 3} textAnchor="end">{shortMonth(figure.months.at(-1)!)}</text>
      </>}
      {figure.series.map((series, index) => <g key={series.label} style={{ color: LINES[index % LINES.length] }}>
        <polyline points={series.counts.map((count, month) => `${x(month)},${y(count)}`).join(' ')} className={s.line} />
        {series.counts.map((count, month) => <circle key={month} cx={x(month)} cy={y(count)} r={6} className={s.hit}>
          <title>{`${series.label} · ${shortMonth(figure.months[month])}: ${number(count)}`}</title></circle>)}
      </g>)}
    </svg>
    {figure.series.length > 1 && <ul className={s.legend}>
      {figure.series.map((series, index) => <li key={series.label}><i style={{ background: LINES[index % LINES.length] }} aria-hidden="true" />{series.label}</li>)}
    </ul>}
  </div>;
}

function Table({ figure, onFollow }: { figure: Extract<Figure, { kind: 'table' }>; onFollow: () => void }) {
  const max = Math.max(1e-9, ...figure.rows.flatMap(row => row.cells.map(cell => cell.share ?? 0)));
  return <div className={s.tableWrap}><table className={s.table}>
    <thead><tr><th scope="col"><span className="sr-only">Group</span></th>{figure.columns.map(column => <th key={column} scope="col" title={column}>{column}</th>)}</tr></thead>
    <tbody>{figure.rows.map(row => <tr key={row.label}>
      <th scope="row" title={row.label}>{row.label}</th>
      {row.cells.map((cell, index) => {
        const step = cell.share === null || !cell.jobs ? 0 : Math.min(5, 1 + Math.floor((cell.share / max) * 4.999));
        const label = cell.share === null ? number(cell.jobs) : percent(cell.share, 10);
        return <td key={index} data-step={step} title={`${number(cell.jobs)} jobs`}>
          {cell.href ? <Link href={cell.href} prefetch={false} onClick={onFollow}>{label}</Link> : label}</td>;
      })}
    </tr>)}</tbody>
  </table><p className={s.tableNote}>Share of each row&apos;s jobs</p></div>;
}
