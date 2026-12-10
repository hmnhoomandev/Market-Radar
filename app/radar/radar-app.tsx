'use client';

// The AI Radar page (docs/radar-plan.md E1–E6, E14): the chat with its mode menu and settings. Answers stream in
// as the model writes them, with the figures they were built from. The conversation lasts for the browser
// session (sessionStorage) and starts again when the data changes (sign-in or sign-out); the mode and the
// settings are kept in localStorage.

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { RADAR_LIMITS, RADAR_PATH, type Figure, type RadarEvent } from '../../lib/radar/types';
import { Icon } from '../components/icons';
import { FigureCard, RichText } from './figures';
import s from './radar.module.css';

/** The page the user came from, whose filter "here" means; `label` says it in words. */
export type Here = { page: string; label: string };
export type Mode = 'tour' | 'grains' | 'chat';
type Settings = { mode: Mode; speak: boolean; highlight: boolean };
type Message = { id: number; role: 'user' | 'assistant'; text: string; draft: string; figures: Figure[]; status: string | null; error: boolean };
type Stored = { data: string; messages: Message[] };

const STORE = 'market-radar-chat';
const SETTINGS = 'market-radar-settings';
const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: 'tour', label: 'Tour', hint: 'Leads you through the site and highlights what it talks about' },
  { key: 'grains', label: 'Grains', hint: 'Tells the answer as a story; each grain is one job' },
  { key: 'chat', label: 'Chat', hint: 'Text answers with small charts' },
];
/** The modes that work in this version; the others are shown as coming. */
const READY = new Set<Mode>(['chat']);
const DEFAULTS: Settings = { mode: 'chat', speak: true, highlight: true };
const EXAMPLES = [
  'What should a beginner learn to get a data job?',
  'Where are the most jobs for our learners?',
  'Which employers in Zürich hire beginners?',
  'Which skills are growing?',
];

function readSettings(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS) ?? 'null') as Partial<Settings> | null;
    const settings = { ...DEFAULTS, ...stored };
    return READY.has(settings.mode) ? settings : { ...settings, mode: DEFAULTS.mode };
  } catch { return DEFAULTS; }
}

export function RadarApp({ data, here }: { data: 'demo' | 'real'; here: Here | null }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [menu, setMenu] = useState(false);
  const [useHere, setUseHere] = useState(true);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  // Stored state is read after the first render, so the server and the browser render the same page.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSettings(readSettings());
    try {
      const stored = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as Stored | null;
      if (stored?.data === data && Array.isArray(stored.messages)) {
        const kept = stored.messages.filter(message => !message.status).map(message => ({ ...message, draft: '' }));
        setMessages(kept);
        nextId.current = Math.max(0, ...kept.map(message => message.id)) + 1;
      }
    } catch { /* a broken entry starts a new conversation */ }
  }, [data]);
  useEffect(() => {
    try { sessionStorage.setItem(STORE, JSON.stringify({ data, messages: messages.slice(-24) } satisfies Stored)); } catch { /* storage full or off */ }
  }, [data, messages]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages]);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent | globalThis.KeyboardEvent) => {
      if (event instanceof globalThis.KeyboardEvent ? event.key === 'Escape' : !menuBox.current?.contains(event.target as Node)) setMenu(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);

  const change = (next: Partial<Settings>) => setSettings(current => {
    const settled = { ...current, ...next };
    try { localStorage.setItem(SETTINGS, JSON.stringify(settled)); } catch { /* storage off */ }
    return settled;
  });
  const update = (id: number, edit: (message: Message) => Message) =>
    setMessages(current => current.map(message => (message.id === id ? edit(message) : message)));

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const history = messages.filter(message => !message.error && !message.status && message.text)
      .map(message => ({ role: message.role, text: message.text })).slice(-RADAR_LIMITS.history);
    const asked: Message = { id: nextId.current++, role: 'user', text, draft: '', figures: [], status: null, error: false };
    const answer: Message = { id: nextId.current++, role: 'assistant', text: '', draft: '', figures: [], status: 'Reading the question…', error: false };
    setMessages(current => [...current, asked, answer]);
    setDraft('');
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const fail = (error: string) => update(answer.id, message => ({ ...message, text: error, draft: '', status: null, error: true }));
    try {
      const response = await fetch(RADAR_PATH, {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text, history, page: here && useHere ? here.page : '/' }),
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
          else if (event.type === 'delta') update(answer.id, message => ({ ...message, draft: message.draft + event.text, status: null }));
          else if (event.type === 'reset') update(answer.id, message => ({ ...message, draft: '' }));
          else if (event.type === 'figure') update(answer.id, message => ({ ...message, figures: [...message.figures, event.figure] }));
          else if (event.type === 'answer') { answered = true; update(answer.id, message => ({ ...message, text: event.text, draft: '', status: null })); }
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
  const noop = () => {};

  return <div className={s.layout} data-mode={settings.mode}>
    <section className={s.chat} aria-label="AI Radar chat">
      <div className={s.toolbar}>
        <div className={s.modes} role="group" aria-label="Mode">
          {MODES.map(mode => <button type="button" key={mode.key} aria-pressed={settings.mode === mode.key} disabled={!READY.has(mode.key)}
            title={READY.has(mode.key) ? mode.hint : `${mode.hint}. Coming soon.`} onClick={() => change({ mode: mode.key })}>{mode.label}</button>)}
        </div>
        <div className={s.menuBox} ref={menuBox}>
          <button type="button" className="icon-button" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-haspopup="true" aria-label="AI Radar settings" title="Settings">
            <Icon name="settings" size={16} /></button>
          {menu && <div className={s.menu} role="group" aria-label="Settings">
            <label><input type="checkbox" checked={settings.speak} disabled onChange={() => change({ speak: !settings.speak })} />Speak the answers<small>Voice comes in the next version</small></label>
            <label><input type="checkbox" checked={settings.highlight} onChange={() => change({ highlight: !settings.highlight })} />Highlight while speaking<small>In Tour and Grains</small></label>
            <span className={s.menuNote}>Kept in this browser</span>
          </div>}
        </div>
        <button type="button" className="icon-button" onClick={restart} title="New conversation" aria-label="New conversation" disabled={!messages.length}>
          <Icon name="plus" size={16} /></button>
      </div>

      <div className={s.messages} aria-live="polite">
        {!messages.length && <div className={s.welcome}>
          <p>Ask about the Swiss IT job market in your language. I answer from the {data === 'demo' ? 'demo' : 'real'} job data on this site and show the charts behind each answer.</p>
          <div className={s.examples}>
            {EXAMPLES.map(example => <button type="button" key={example} className={s.example} onClick={() => void ask(example)}>{example}</button>)}
          </div>
        </div>}
        {messages.map(message => message.role === 'user'
          ? <p key={message.id} className={s.question}>{message.text}</p>
          : <div key={message.id} className={s.answer} data-error={message.error || undefined}>
            {message.status && <p className={s.status}><i aria-hidden="true" />{message.status}</p>}
            {(message.text || message.draft) && <RichText text={message.text || message.draft} />}
            {message.figures.map(figure => <FigureCard key={figure.id} figure={figure} onFollow={noop} />)}
          </div>)}
        <div ref={end} />
      </div>

      <form className={s.ask} onSubmit={submit}>
        {here && useHere && <span className={s.here}>Here: {here.label}
          <button type="button" onClick={() => setUseHere(false)} aria-label="Ask without the filter of that page" title="Ask without this filter"><Icon name="close" size={12} /></button></span>}
        <div className={s.inputRow}>
          <textarea ref={input} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={keys} rows={2}
            maxLength={RADAR_LIMITS.question} placeholder="Ask a question…" aria-label="Your question" />
          <button type="submit" disabled={busy || !draft.trim()} aria-label="Ask" title="Ask"><Icon name="send" size={16} /></button>
        </div>
        <p className={s.foot}>AI can be wrong: check the numbers in the charts and the links under each answer.</p>
      </form>
    </section>
  </div>;
}
