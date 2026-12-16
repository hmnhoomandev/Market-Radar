'use client';

// The AI Radar page (docs/radar-plan.md E1–E6, E8, E9, E11, E12, E14; docs/radar-refine-plan.md F3, F4, F10): the
// chat on the right, with its mode menu and settings, and the stage on the left. Answers stream in as text and are
// spoken with the word being said highlighted; the chat holds text only. In Chat the stage shows the figures the
// answer was built from. In Tour it shows the site's own pages while the answer is spoken. Questions can be typed or dictated: the text appears while the user speaks and
// is sent by them (docs/radar-refine-plan.md F1, F2). The conversation lasts for the browser session
// (sessionStorage) and starts again when the data changes (sign-in or sign-out); the mode and the settings are kept
// in localStorage, with the voice picked from lib/voice/voices.ts (each has a short sample to hear first). Audio stays
// in memory only.

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { phaseAfter } from '../../lib/radar/phases';
import { shownDraft, type ScriptStep } from '../../lib/radar/script';
import { speechPlan } from '../../lib/radar/speech';
import { estimatedTimes, frameAt, tourFrames, type TourFrame, type TourView } from '../../lib/radar/tour';
import { RADAR_LIMITS, RADAR_PATH, RECORDING_SECONDS, TOKEN_PATH, type Figure, type RadarEvent } from '../../lib/radar/types';
import { dictation, realtimeUrl, toPcm16, type DictationSocket } from '../../lib/voice/realtime';
import { VOICES, voiceByKey, voiceSample } from '../../lib/voice/voices';
import { Icon } from '../components/icons';
import { RichText } from './figures';
import { pageGrains } from '../../lib/radar/grains';
import { GrainStage } from './grain-stage';
import { Stage } from './stage';
import { rememberWait, RadarWait } from './wait';
import { RadarSpinner } from '../components/radar-spinner';
import { openMicrophone } from './_voice/microphone';
import s from './radar.module.css';

/** The page the user came from, whose filter "here" means; `label` says it in words. */
export type Here = { page: string; label: string };
export type Mode = 'tour' | 'grains' | 'chat';
/** `voice`: the key of the picked voice; null is the server's default. */
type Settings = { mode: Mode; speak: boolean; highlight: boolean; voice: string | null };
/**
 * `voice`: the spoken answer is being made, ready to play, or not there (`note` says why). `script`: the steps of a
 * shown answer (Tour and Grains); `frames`: what the Tour's stage shows while it is spoken; `followUps`: questions
 * to ask next.
 */
type Message = {
  id: number; role: 'user' | 'assistant'; text: string; draft: string; figures: Figure[]; status: string | null; error: boolean;
  voice: 'waiting' | 'ready' | 'none' | null; note: string | null; script: ScriptStep[] | null; frames: TourFrame[]; followUps: string[];
  /** While waiting: the phase of the answer (lib/radar/phases.ts) and when it was asked. */
  phase?: number; started?: number;
};
type Stored = { data: string; messages: Message[] };
/** The audio of an answer and its word times; without audio (voice off or failed) the times are estimated (E8). */
type Speech = { audio: string | null; words: [number, number][] };

const STORE = 'market-radar-chat';
/** The voice of the latest answers is kept in the tab as well, so that "Show again" has its sound after the page is left or reloaded. */
const VOICE_STORE = 'market-radar-chat-voice';
const VOICE_KEPT = 4;
type StoredVoice = { data: string; list: [number, Speech][] };
const readVoices = (data: string): [number, Speech][] => {
  try {
    const stored = JSON.parse(sessionStorage.getItem(VOICE_STORE) ?? 'null') as StoredVoice | null;
    return stored?.data === data && Array.isArray(stored.list) ? stored.list : [];
  } catch { return []; }
};
function rememberVoice(data: string, id: number, speech: Speech) {
  const list = [...readVoices(data).filter(([other]) => other !== id), [id, speech] as [number, Speech]].slice(-VOICE_KEPT);
  // Too big for the tab's storage: keep fewer of the older ones.
  for (let keep = list.length; keep > 0; keep--) {
    try { sessionStorage.setItem(VOICE_STORE, JSON.stringify({ data, list: list.slice(-keep) } satisfies StoredVoice)); return; } catch { /* try fewer */ }
  }
}
const SETTINGS = 'market-radar-settings';
const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: 'tour', label: 'Tour', hint: 'Leads you through the site and highlights what it talks about' },
  { key: 'grains', label: 'Grains', hint: 'Tells the answer as a story; each grain is one job' },
];
/** The modes that work in this version; the others are shown as coming. */
const READY = new Set<Mode>(['tour', 'grains']);
const DEFAULTS: Settings = { mode: 'tour', speak: true, highlight: true, voice: null };
const GENDERS = [{ key: 'female', label: 'Female voices' }, { key: 'male', label: 'Male voices' }] as const;
const EXAMPLES = [
  'What should a beginner learn to get a data job?',
  'Where are the most jobs open to beginners?',
  'Which employers in Zürich hire beginners?',
  'Which skills are growing?',
];
/** "Tell me about this selection" (E12) in the browser's language: about the page's filter, or about all jobs. */
const TELL: Record<string, [string, string]> = {
  en: ['Tell me about this selection: what stands out?', 'Tell me about the Swiss IT job market: what stands out?'],
  de: ['Erzähl mir von dieser Auswahl: Was fällt auf?', 'Erzähl mir vom Schweizer IT-Stellenmarkt: Was fällt auf?'],
  fr: ['Parle-moi de cette sélection : qu’est-ce qui ressort ?', 'Parle-moi du marché suisse de l’emploi IT : qu’est-ce qui ressort ?'],
  it: ['Raccontami di questa selezione: cosa emerge?', 'Raccontami del mercato svizzero del lavoro IT: cosa emerge?'],
  ru: ['Расскажи об этой выборке: что в ней главное?', 'Расскажи о рынке IT-вакансий в Швейцарии: что в нём главное?'],
};

function readSettings(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(SETTINGS) ?? 'null') as Partial<Settings> | null;
    const settings = { ...DEFAULTS, ...stored };
    settings.voice = voiceByKey(settings.voice)?.key ?? null;
    return READY.has(settings.mode) ? settings : { ...settings, mode: DEFAULTS.mode };
  } catch { return DEFAULTS; }
}

/** `defaultVoice`: the key of the server's voice when it is one of the list. */
export function RadarApp({ data, here, voice, defaultVoice }: { data: 'demo' | 'open' | 'real'; here: Here | null; voice: boolean; defaultVoice: string | null }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [menu, setMenu] = useState(false);
  const [useHere, setUseHere] = useState(true);
  const [playing, setPlaying] = useState<number | null>(null);
  /** The answer being spoken is held: voice, highlighted word and stage wait where they are. */
  const [paused, setPaused] = useState(false);
  const [spoken, setSpoken] = useState<{ id: number; word: number } | null>(null);
  /** Live dictation: the microphone is being opened, is heard, or the last words are on their way. */
  const [mic, setMic] = useState<'off' | 'starting' | 'listening' | 'finishing'>('off');
  /** Whether the question in the box was dictated and is waiting to be checked and sent. */
  const [dictated, setDictated] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sample, setSample] = useState<string | null>(null);
  /** The answer whose figures the Chat stage shows; null is the latest one. */
  const [chartsOf, setChartsOf] = useState<number | null>(null);
  /** What the Tour's stage shows; the page stays after the answer ends. */
  const [frame, setFrame] = useState<TourFrame | null>(null);
  const abort = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const layout = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);
  const speeches = useRef(new Map<number, Speech>());
  const audio = useRef<{ context: AudioContext | null; source: AudioBufferSourceNode | null; frame: number }>({ context: null, source: null, frame: 0 });
  const session = useRef<{ stop: () => void; cancel: () => void } | null>(null);
  /** Holds or continues the clock of what is playing. */
  const hold = useRef<((on: boolean) => void) | null>(null);
  const wave = useRef<HTMLSpanElement>(null);
  const sampler = useRef<HTMLAudioElement | null>(null);
  const speak = voice && settings.speak;
  const chosen = settings.voice ?? defaultVoice;

  // Stored state is read after the first render, so the server and the browser render the same page.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSettings(readSettings());
    try {
      const stored = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as Stored | null;
      if (stored?.data === data && Array.isArray(stored.messages)) {
        const voices = new Map(readVoices(data));
        for (const [id, speech] of voices) speeches.current.set(id, speech);
        const kept = stored.messages.filter(message => !message.status).map(message => ({
          ...message, draft: '', voice: voices.has(message.id) ? 'ready' as const : null, note: null, script: message.script ?? null, frames: message.frames ?? [], followUps: message.followUps ?? [],
        }));
        setMessages(kept);
        nextId.current = Math.max(0, ...kept.map(message => message.id)) + 1;
      }
    } catch { /* a broken entry starts a new conversation */ }
  }, [data]);
  useEffect(() => {
    try { sessionStorage.setItem(STORE, JSON.stringify({ data, messages: messages.slice(-24) } satisfies Stored)); } catch { /* storage full or off */ }
  }, [data, messages]);
  // Only the messages scroll, never the page: on a phone the page holds the stage above the chat, which must stay in view.
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [messages]);
  // While an answer is spoken, the word being said stays in view (the figures below it may push it out).
  useEffect(() => {
    const list = box.current;
    const mark = list?.querySelector('mark');
    if (!list || !mark) return;
    const [outer, inner] = [list.getBoundingClientRect(), mark.getBoundingClientRect()];
    if (inner.top < outer.top || inner.bottom > outer.bottom) list.scrollBy({ top: inner.top - outer.top - outer.height / 3, behavior: 'smooth' });
  }, [spoken]);
  // The question box takes the focus with a mouse; on a touch screen that would open the keyboard over the page.
  useEffect(() => { if (window.matchMedia('(pointer: fine)').matches) input.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent | globalThis.KeyboardEvent) => {
      if (event instanceof globalThis.KeyboardEvent ? event.key === 'Escape' : !menuBox.current?.contains(event.target as Node)) {
        setMenu(false);
        sampler.current?.pause();
        sampler.current = null;
        setSample(null);
      }
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [menu]);
  // Leaving the page stops the voice and the microphone.
  useEffect(() => {
    const sound = audio.current, listening = session, voiceSampler = sampler;
    return () => {
      voiceSampler.current?.pause();
      cancelAnimationFrame(sound.frame);
      try { sound.source?.stop(); } catch { /* already stopped */ }
      void sound.context?.close().catch(() => {});
      listening.current?.cancel();
    };
  }, []);

  const change = (next: Partial<Settings>) => setSettings(current => {
    const settled = { ...current, ...next };
    try { localStorage.setItem(SETTINGS, JSON.stringify(settled)); } catch { /* storage off */ }
    return settled;
  });
  const update = (id: number, edit: (message: Message) => Message) =>
    setMessages(current => current.map(message => (message.id === id ? edit(message) : message)));

  /** Browsers play sound only after a click or a key: the audio is opened in that moment and reused later. */
  function openAudio() {
    audio.current.context ??= new AudioContext();
    void audio.current.context.resume().catch(() => {});
    return audio.current.context;
  }
  function stopVoice() {
    sampler.current?.pause();
    sampler.current = null;
    setSample(null);
    const sound = audio.current;
    cancelAnimationFrame(sound.frame);
    if (sound.source) {
      sound.source.onended = null;
      try { sound.source.stop(); } catch { /* already stopped */ }
      sound.source = null;
    }
    hold.current = null;
    setPaused(false);
    setPlaying(null);
    setSpoken(null);
    // Nothing stays lit once the speaking is over (docs/radar-refine-plan.md F6); the page stays.
    setFrame(current => (current?.rows.length ? { ...current, rows: [] } : current));
  }
  /**
   * Plays an answer: its audio, or without audio its estimated word times (E8). The word being said is highlighted,
   * and in Tour the stage follows the answer's frames (`frames`, from the message).
   */
  async function play(id: number, frames: TourFrame[] = []) {
    const speech = speeches.current.get(id);
    if (!speech) return;
    stopVoice();
    let clock: () => number;
    let ends = Infinity;
    if (speech.audio) {
      const context = openAudio();
      let buffer: AudioBuffer;
      try {
        buffer = await context.decodeAudioData(Uint8Array.from(atob(speech.audio), char => char.charCodeAt(0)).buffer);
      } catch {
        update(id, message => ({ ...message, voice: 'none', note: 'This browser could not play the voice.' }));
        return;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const start = context.currentTime + 0.05;
      source.onended = () => { if (audio.current.source === source) stopVoice(); };
      source.start(start);
      audio.current.source = source;
      // A suspended context stops the sound and its time together.
      clock = () => context.currentTime - start;
      hold.current = on => { void (on ? context.suspend() : context.resume()).catch(() => {}); };
    } else {
      let start = performance.now();
      let held: number | null = null;
      clock = () => ((held ?? performance.now()) - start) / 1000;
      hold.current = on => {
        if (on) held ??= performance.now();
        else if (held !== null) { start += performance.now() - held; held = null; }
      };
      ends = (speech.words.at(-1)?.[1] ?? 0) + 0.8;
    }
    setPlaying(id);
    if (frames.length) setFrame(frames[0]);
    // The word being spoken: the last one whose start has passed.
    let word = -1;
    let shown = frames[0] ?? null;
    const tick = () => {
      const time = clock();
      if (time > ends) { stopVoice(); return; }
      let next = word;
      while (next + 1 < speech.words.length && speech.words[next + 1][0] <= time) next++;
      if (next !== word) {
        word = next;
        setSpoken({ id, word });
        const current = frameAt(frames, word);
        if (current && current !== shown) { shown = current; setFrame(current); }
      }
      audio.current.frame = requestAnimationFrame(tick);
    };
    audio.current.frame = requestAnimationFrame(tick);
  }
  function togglePause() {
    hold.current?.(!paused);
    setPaused(!paused);
  }
  /** The Tour without a voice: the stage follows the answer at a reading pace. */
  function playSilently(message: Pick<Message, 'id' | 'text' | 'frames'>) {
    if (!speeches.current.has(message.id)) speeches.current.set(message.id, { audio: null, words: estimatedTimes(speechPlan(message.text)) });
    void play(message.id, message.frames);
  }

  /** Plays the short sample of a voice from public/voices (made by scripts/voice-samples.ts); a second click stops it. */
  function playSample(key: string) {
    const again = sample === key;
    stopVoice();
    if (again) return;
    const player = new Audio(voiceSample(key));
    const done = () => { if (sampler.current === player) { sampler.current = null; setSample(null); } };
    player.onended = done;
    player.onerror = done;
    sampler.current = player;
    setSample(key);
    void player.play().catch(done);
  }

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    session.current?.cancel();
    stopVoice();
    setNotice(null);
    setDictated(false);
    if (speak) openAudio();
    const history = messages.filter(message => !message.error && !message.status && message.text)
      .map(message => ({ role: message.role, text: message.text })).slice(-RADAR_LIMITS.history);
    const blank = { draft: '', error: false, voice: null, note: null, script: null, frames: [], followUps: [] };
    const touring = settings.mode !== 'chat';
    const got: Figure[] = [];
    let steps: ScriptStep[] | null = null;
    let frames: TourFrame[] = [];
    let written = '';
    const asked: Message = { ...blank, id: nextId.current++, role: 'user', text, figures: [], status: null };
    const answer: Message = { ...blank, id: nextId.current++, role: 'assistant', text: '', figures: [], status: 'Reading the question…', phase: 0, started: Date.now() };
    setMessages(current => [...current, asked, answer]);
    setDraft('');
    setChartsOf(null);
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const fail = (error: string) => update(answer.id, message => ({ ...message, text: error, draft: '', status: null, error: true, voice: null }));
    try {
      const response = await fetch(RADAR_PATH, {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text, history, page: here && useHere ? here.page : '/', voice: speak, speaker: settings.voice, mode: settings.mode }),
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
          update(answer.id, message => ({ ...message, phase: phaseAfter(message.phase ?? 0, event.type) }));
          if (event.type === 'status') update(answer.id, message => ({ ...message, status: event.text }));
          else if (event.type === 'delta') update(answer.id, message => ({ ...message, draft: message.draft + event.text, status: null }));
          else if (event.type === 'reset') update(answer.id, message => ({ ...message, draft: '' }));
          else if (event.type === 'figure') { got.push(event.figure); update(answer.id, message => ({ ...message, figures: [...message.figures, event.figure] })); }
          else if (event.type === 'script') { steps = event.steps; update(answer.id, message => ({ ...message, script: event.steps })); }
          else if (event.type === 'followUps') update(answer.id, message => ({ ...message, followUps: event.questions }));
          else if (event.type === 'answer') {
            answered = true;
            rememberWait(Math.round((Date.now() - (answer.started ?? Date.now())) / 1000));
            // The Tour's frames: the stage shows the first page at once and follows the answer once it is spoken.
            written = event.text;
            frames = touring ? tourFrames(event.text, steps, got) : [];
            update(answer.id, message => ({ ...message, text: event.text, draft: '', status: null, voice: speak ? 'waiting' : null, frames }));
            if (frames.length) setFrame(frames[0]);
            // On a phone the stage is above the chat: it comes back into view, whole, for the answer.
            if (window.matchMedia('(max-width: 900px)').matches) {
              input.current?.blur();
              layout.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            if (frames.length && !speak) playSilently({ id: answer.id, text: event.text, frames });
          } else if (event.type === 'speech') {
            if (event.audio) {
              speeches.current.set(answer.id, { audio: event.audio, words: event.words });
              rememberVoice(data, answer.id, { audio: event.audio, words: event.words });
              update(answer.id, message => ({ ...message, voice: 'ready' }));
              void play(answer.id, frames);
            } else {
              update(answer.id, message => ({ ...message, voice: 'none', note: event.note ?? null }));
              if (frames.length) playSilently({ id: answer.id, text: written, frames });
            }
          } else { answered = true; fail(event.text); }
        }
        if (done) break;
      }
      if (!answered) fail('The answer was cut off. Please try again.');
      update(answer.id, message => (message.voice === 'waiting' ? { ...message, voice: 'none', note: 'The voice is not available just now.' } : message));
    } catch (error) {
      if ((error as Error).name !== 'AbortError') fail('AI Radar could not be reached. Check the connection and try again.');
      // Stopped: what was written so far stays; the voice is not made.
      else update(answer.id, message => (message.text || shownDraft(message.draft)
        ? { ...message, text: message.text || shownDraft(message.draft), draft: '', status: null, voice: null, note: 'Stopped.' }
        : { ...message, text: 'Stopped.', status: null, error: true, voice: null }));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }

  // Live dictation (docs/radar-refine-plan.md F1, F2): click to start, click to stop, at most 30 seconds. The text
  // appears in the box while the user speaks; they check it and send it.
  async function startDictation() {
    stopVoice();
    setNotice(null);
    setDictated(false);
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') { setNotice('This browser cannot record. Please type the question.'); return; }
    const before = draft.trim();
    const write = (heard: string) => setDraft([before, heard].filter(Boolean).join(' ').slice(0, RADAR_LIMITS.question));
    let link: ReturnType<typeof dictation> | null = null;
    let closeMic: (() => void) | null = null;
    let limit = 0;
    let stopped = false;
    // Sound heard before the connection is there is kept and sent first, so the first words are not lost.
    const early: Uint8Array[] = [];
    const silence = () => { stopped = true; window.clearTimeout(limit); closeMic?.(); closeMic = null; };
    const release = () => { silence(); session.current = null; setMic('off'); };
    const own = {
      stop: () => {
        if (!link) { own.cancel(); return; }
        silence();
        setMic('finishing');
        link.finish();
      },
      cancel: () => { link?.cancel(); release(); },
    };
    session.current = own;
    setMic('starting');
    const failed = (message: string) => { if (session.current !== own) return; own.cancel(); setNotice(message); };
    try {
      closeMic = await openMicrophone((samples, rate) => {
        if (stopped) return;
        const sound = toPcm16(samples, rate);
        if (link) link.audio(sound); else early.push(sound);
        // The bars beside the microphone move with the voice.
        const level = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / Math.max(1, samples.length));
        wave.current?.style.setProperty('--level', String(Math.min(1, level * 9)));
      });
    } catch {
      failed('The microphone is blocked. Allow it for this site in the browser, or type the question.');
      return;
    }
    if (session.current !== own) { silence(); return; }
    setMic('listening');
    limit = window.setTimeout(() => own.stop(), RECORDING_SECONDS * 1000);
    try {
      const response = await fetch(TOKEN_PATH, { method: 'POST' });
      const body = await response.json().catch(() => null) as { token?: string; error?: string } | null;
      if (session.current !== own) return;
      if (!response.ok || !body?.token) { failed(body?.error ?? 'Voice questions are not available just now. Please type the question.'); return; }
      link = dictation(new WebSocket(realtimeUrl(body.token)) as unknown as DictationSocket, {
        onText: write,
        onDone: heard => {
          release();
          if (!heard) { setNotice('I could not make out a question. Please try again, or type it.'); return; }
          write(heard);
          setDictated(true);
          input.current?.focus();
        },
        onError: () => { release(); setNotice('The voice could not be turned into text. Please try again, or type the question.'); },
      });
      for (const sound of early.splice(0)) link.audio(sound);
    } catch {
      failed('AI Radar could not be reached. Check the connection and try again.');
    }
  }

  const submit = (event: FormEvent) => { event.preventDefault(); void ask(draft); };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While the microphone is on, Enter switches it off; the next Enter sends.
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (mic === 'off') void ask(draft); else session.current?.stop();
    }
  };
  const stop = () => { abort.current?.abort(); stopVoice(); };
  const restart = () => { abort.current?.abort(); session.current?.cancel(); setDictated(false); setDraft(''); stopVoice(); speeches.current.clear(); try { sessionStorage.removeItem(VOICE_STORE); } catch { /* storage off */ } setMessages([]); setBusy(false); setNotice(null); setFrame(null); setChartsOf(null); input.current?.focus(); };
  const selection = Boolean(here && useHere);
  const tell = () => {
    const language = navigator.language.slice(0, 2).toLowerCase();
    const [about, market] = TELL[language] ?? TELL.en;
    void ask(selection ? about : market);
  };
  const mark = (message: Message): [number, number] | null => {
    if (!settings.highlight || spoken?.id !== message.id || spoken.word < 0) return null;
    const word = speechPlan(message.text).words[spoken.word];
    return word ? [word.from, word.to] : null;
  };
  const active = busy || playing !== null;
  // The Tour's stage: the answer's page, or before any answer the page the user came from (or the Overview).
  const home: TourView = selection && here ? { href: here.page, target: '', title: `Here: ${here.label}` } : { href: '/', target: '', title: 'Overview: all IT jobs' };
  const latest = messages.findLast(message => message.frames.length > 0);
  const preload = [...new Set((latest?.frames ?? []).flatMap(item => (item.view ? [item.view.href] : [])))];
  // The Grains stage: the answer's figure, or before any answer the jobs of the page the user came from.
  const homeGrains = pageGrains(home.href);
  const grainPreload = [...new Set((latest?.frames ?? []).flatMap(item => (item.view?.grains ? [item.view.grains] : [])))];

  return <div className={s.layout} data-mode={settings.mode} ref={layout}>
    {settings.mode === 'tour' && <Stage view={frame?.view ?? home} rows={settings.highlight ? frame?.rows ?? [] : []} preload={preload} turn={latest?.id} />}
    {settings.mode === 'grains' && <GrainStage href={frame?.view?.grains ?? homeGrains} title={frame?.view?.grains ? frame.view.title : home.title}
      rows={settings.highlight && frame?.view?.grains ? frame.rows : []} preload={grainPreload} />}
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
            <label><input type="checkbox" checked={speak} disabled={!voice} onChange={() => { change({ speak: !settings.speak }); if (settings.speak) stopVoice(); }} />Speak the answers
              <small>{voice ? 'Read aloud by ElevenLabs' : 'The voice is not set up on this server'}</small></label>
            <label><input type="checkbox" checked={settings.highlight} onChange={() => change({ highlight: !settings.highlight })} />Highlight while speaking
              <small>The word being said; in Tour and Grains, also what it names</small></label>
            {voice && <fieldset className={s.voices} disabled={!speak}>
              <legend>Voice <small>New answers use it</small></legend>
              {GENDERS.map(gender => <div key={gender.key} role="radiogroup" aria-label={gender.label}>
                <span className={s.gender}>{gender.label}</span>
                {VOICES.filter(item => item.gender === gender.key).map(item => <div key={item.key} className={s.voice}>
                  <label><input type="radio" name="radar-voice" checked={chosen === item.key} onChange={() => change({ voice: item.key })} />
                    {item.name}<small>{item.note}</small></label>
                  <button type="button" className={s.sample} onClick={() => playSample(item.key)} aria-pressed={sample === item.key}
                    aria-label={`${sample === item.key ? 'Stop' : 'Hear'} the voice of ${item.name}`} title={sample === item.key ? 'Stop' : 'Hear a sample'}>
                    <Icon name={sample === item.key ? 'stop' : 'play'} size={12} /></button>
                </div>)}
              </div>)}
            </fieldset>}
            <span className={s.menuNote}>Kept in this browser{voice && '. Spoken questions go to ElevenLabs, which keeps them by its own rules.'}</span>
          </div>}
        </div>
        <button type="button" className={s.listen} onClick={restart} title="Clear this conversation and start again" disabled={!messages.length}>
          <Icon name="plus" size={14} />New chat</button>
      </div>

      <div className={s.messages} aria-live="polite" ref={box}>
        {!messages.length && <div className={s.welcome}>
          <p>Ask about the Swiss IT job market in your language.</p>
          <div className={s.examples}>
            {EXAMPLES.map(example => <button type="button" key={example} className={s.example} onClick={() => void ask(example)}>{example}</button>)}
          </div>
        </div>}
        {messages.map(message => message.role === 'user'
          ? <p key={message.id} className={s.question}>{message.text}</p>
          : <div key={message.id} className={s.answer} data-error={message.error || undefined}>
            {message.status && <RadarWait phase={message.phase ?? 0} detail={message.status} started={message.started ?? 0} onStop={stop} />}
            {(message.text || shownDraft(message.draft)) && <RichText text={message.text || shownDraft(message.draft)} mark={mark(message)} />}
            {message.voice === 'waiting' && <p className={s.status}><RadarSpinner size="sm" />Preparing the voice…</p>}
            {message.voice === 'ready' && <button type="button" className={s.listen} onClick={() => (playing === message.id ? stopVoice() : void play(message.id, message.frames))}
              aria-pressed={playing === message.id}><Icon name={playing === message.id ? 'stop' : 'speaker'} size={14} />{playing === message.id ? 'Stop' : message.frames.length && settings.mode !== 'chat' ? 'Show again' : 'Listen'}</button>}
            {settings.mode !== 'chat' && message.frames.length > 0 && message.voice !== 'ready' && message.voice !== 'waiting' && <button type="button" className={s.listen}
              onClick={() => (playing === message.id ? stopVoice() : playSilently(message))} aria-pressed={playing === message.id}>
              <Icon name={playing === message.id ? 'stop' : 'play'} size={14} />{playing === message.id ? 'Stop' : 'Show again'}</button>}
            {message.note && <p className={s.note}>{message.note}</p>}
            {message.id === messages.at(-1)?.id && !busy && message.followUps.length > 0 && <div className={s.followUps} role="group" aria-label="Ask next">
              {message.followUps.map(question => <button type="button" key={question} className={s.followUp} onClick={() => void ask(question)}>
                <Icon name="arrow" size={12} />{question}</button>)}
            </div>}
          </div>)}
      </div>

      <form className={s.ask} onSubmit={submit}>
        <div className={s.context}>
          {here && useHere && <span className={s.here}>Here: {here.label}
            <button type="button" onClick={() => setUseHere(false)} aria-label="Ask without the filter of that page" title="Ask without this filter"><Icon name="close" size={12} /></button></span>}
          {playing !== null && <button type="button" className={s.pause} onClick={togglePause}>
            <Icon name={paused ? 'play' : 'pause'} size={14} />{paused ? 'Resume' : 'Pause'}</button>}
          {!busy && playing === null && mic === 'off' && <button type="button" className={s.tell} onClick={tell}
            title={selection ? 'A short story about the jobs of this selection' : 'A short story about all IT jobs'}>
            <Icon name="radar" size={13} />{selection ? 'Tell me about this selection' : 'Tell me about the market'}</button>}
        </div>
        {notice && <p className={s.notice} role="status">{notice}</p>}
        <div className={s.inputRow}>
          <textarea ref={input} value={draft} onChange={event => { setDraft(event.target.value); if (!event.target.value) setDictated(false); }}
            readOnly={mic !== 'off'} data-live={mic !== 'off' || undefined} onKeyDown={keys} rows={2}
            maxLength={RADAR_LIMITS.question} aria-label="Your question"
            placeholder={mic === 'off' ? 'Type your question here' : 'Speak: your words appear here'} />
          {mic !== 'off' && <span className={s.wave} ref={wave} data-waiting={mic !== 'listening' || undefined} aria-hidden="true"><i /><i /><i /><i /><i /></span>}
          {voice && <button type="button" className={s.mic} data-on={mic !== 'off' || undefined} disabled={busy || mic === 'finishing'}
            onClick={() => (mic === 'off' ? void startDictation() : session.current?.stop())}
            aria-label={mic === 'off' ? 'Ask by voice' : 'Stop listening'} aria-pressed={mic !== 'off'}
            title={mic === 'off' ? 'Ask by voice (up to 30 seconds). ElevenLabs turns your voice into text and keeps it by its own rules.' : 'Stop listening'}>
            <Icon name={mic === 'off' ? 'mic' : 'stop'} size={16} /></button>}
          {active
            ? <button type="button" onClick={stop} aria-label="Stop" title="Stop the answer"><Icon name="stop" size={16} /></button>
            : <button type="submit" disabled={!draft.trim() || mic !== 'off'} aria-label="Ask" title="Ask"><Icon name="send" size={16} /></button>}
        </div>
        {voice && (mic !== 'off' || dictated) && <p className={s.foot} role="status">{mic !== 'off' ? 'Listening… press the microphone when you are done.'
          : dictated ? 'Check the text, then press Enter to send.' : ''}</p>}
      </form>
    </section>
  </div>;
}
