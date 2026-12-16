'use client';

// The Grains stage (docs/radar-plan.md E2, E5, E10, E12): one grain per job of the figure the answer talks about
// (in bars, one per job in each bar),
// rearranged while it is spoken, with the rows its cue words name lit. A grain shows its job on hover and opens it
// in a new tab on click. The jobs of the answer's other figures load ahead, so a new step moves at once.

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { grainCount, jobHref, type GrainData } from '../../lib/radar/grains';
import type { Geo } from './_grains/world';
import { GrainWorld } from './_grains/world';
import { RadarSpinner } from '../components/radar-spinner';
import s from './radar.module.css';

/** At most this many figures' jobs are kept loaded. */
const KEEP = 6;
const loaded = new Map<string, Promise<GrainData>>();

function load(href: string): Promise<GrainData> {
  let found = loaded.get(href);
  if (!found) {
    found = fetch(href, { headers: { Accept: 'application/json' } }).then(async response => {
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || 'error' in body) throw new Error(body?.error ?? 'The jobs could not be loaded.');
      return body as GrainData;
    });
    found.catch(() => loaded.delete(href));
    loaded.set(href, found);
    while (loaded.size > KEEP) loaded.delete(loaded.keys().next().value!);
  }
  return found;
}

const number = (value: number) => new Intl.NumberFormat('en-US').format(value).replace(/,/g, '’');

export function GrainStage({ href, title, rows, preload }: { href: string; title: string; rows: string[]; preload: string[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const world = useRef<GrainWorld | null>(null);
  const [data, setData] = useState<GrainData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tip, setTip] = useState<{ left: number; top: number; title: string; place: string } | null>(null);
  const lit = rows.join('\n');

  // The world lives as long as the stage, sized to its box.
  useEffect(() => {
    const element = canvas.current;
    const frame = box.current;
    if (!element || !frame) return;
    const grains = new GrainWorld();
    world.current = grains;
    grains.attach(element);
    const observer = new ResizeObserver(([entry]) => grains.resize(entry.contentRect.width, entry.contentRect.height));
    observer.observe(frame);
    return () => {
      observer.disconnect();
      grains.detach();
      world.current = null;
    };
  }, []);

  useEffect(() => {
    let live = true;
    load(href).then(next => { if (live) { setData(next); setError(null); } }, (reason: Error) => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [href]);

  // The other figures of the answer, as one value so they load again only when they change.
  const ahead = preload.join('\n');
  useEffect(() => { for (const next of ahead ? ahead.split('\n') : []) void load(next).catch(() => undefined); }, [ahead]);

  // The map's shapes load only when a map is shown.
  const scene = data?.scene;
  useEffect(() => {
    if (scene !== 'map') return;
    void import('../../lib/geo/cantons.json').then(geo => world.current?.setGeo(geo.default as Geo));
  }, [scene]);

  useEffect(() => {
    if (data) world.current?.show(data, lit ? lit.split('\n') : []);
  }, [data, lit]);

  const point = (event: MouseEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width };
  };
  const hover = (event: MouseEvent<HTMLCanvasElement>) => {
    const { x, y, width } = point(event);
    const found = world.current?.hit(x, y);
    setTip(found && (found.title || found.place) ? { left: Math.min(x + 12, Math.max(0, width - 240)), top: y + 14, title: found.title, place: found.place } : null);
  };
  const open = (event: MouseEvent<HTMLCanvasElement>) => {
    const { x, y } = point(event);
    const found = world.current?.hit(x, y);
    if (found && !data?.closed) window.open(jobHref(found.id), '_blank', 'noopener');
  };

  // What the canvas shows, in words: the scene and each lit row's jobs (in each period of a comparison).
  const shown = lit ? lit.split('\n') : [];
  const sceneWords = (grains: GrainData) => grains.sides.length ? `${grains.sides.join(' and ')} as bars`
    : grains.scene === 'all' ? 'in one cloud' : grains.scene === 'map' ? 'on a map by canton' : grains.scene === 'months' ? 'by month' : 'in bars';
  const count = (grains: GrainData, row: string) => grains.sides.length
    ? grains.sides.map((side, index) => `${number(grainCount(grains, row, { side: index }))} of ${number(grains.totals?.[index] ?? 0)} ${side}`).join(', ')
    : number(grainCount(grains, row));
  const summary = data
    ? `Jobs as grains, ${sceneWords(data)}${shown.map(row => `; ${row}: ${count(data, row)}`).join('')}`
    : 'Gathering the jobs';
  const note = (grains: GrainData) => grains.repeats ? `${number(grains.base ?? 0)} jobs · a job has a grain in each of its bars`
    : grains.scene === 'compare' ? 'one grain per job · length shows the share'
    : `${number(grains.base ?? grains.jobs.length)} jobs · one grain each${grains.more ? ` (and ${number(grains.more)} more)` : ''}`;

  return <section className={s.stage} aria-label="Grains: one grain per job">
    <div className={s.stageBar}>
      <span className={s.stageTitle}>{title}</span>
      {data && <span className={s.stageNote}>{note(data)}</span>}
    </div>
    <div className={s.grains} ref={box}>
      <canvas ref={canvas} role="img" aria-label={summary} data-pointing={tip && !data?.closed ? '' : undefined}
        onPointerMove={hover} onPointerLeave={() => setTip(null)} onClick={open} />
      {tip && <div className={s.grainTip} style={{ left: tip.left, top: tip.top }} aria-hidden="true">
        {tip.title && <strong>{tip.title}</strong>}{tip.place && <span>{tip.place}</span>}{!data?.closed && <em>Click to open the job</em>}
      </div>}
      {!data && !error && <p className={s.stageWait}><RadarSpinner />Gathering the jobs…</p>}
      {error && <p className={s.stageWait}>{error}</p>}
    </div>
  </section>;
}
