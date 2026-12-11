// The grain engine (docs/radar-plan.md E10), adapted from HackPowercoder's grain world (client/world/engine.ts):
// one canvas, one grain per job and a camera. Scenes never draw grains themselves: they `place` them, so every
// change of scene is the same grains flying to new places. A grain keeps its job id, so grains of jobs that stay
// in the next figure fly over, new ones fade in and the others fade out. What the hackathon engine had for money
// (banknotes, sparks, hand zoom) is left out; the arcs, calm easings, camera, resting drift and labels that never
// overlap are kept, and a grain can be found under the pointer.

import type { Box } from './places';

export type RGB = readonly [number, number, number];

export const rgb = (color: string): RGB => {
  const hex = color.trim().replace('#', '');
  const full = hex.length === 3 ? hex.split('').map(ch => ch + ch).join('') : hex;
  const n = parseInt(full, 16);
  return Number.isNaN(n) ? [128, 128, 128] : [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const fillOf = (c: readonly number[]) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const same = (a: RGB, b: RGB) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const TAU = Math.PI * 2;

/** Deterministic noise in [0, 1) per number and salt: the same grain always wobbles the same way. */
export function noise(id: number, salt = 0): number {
  let h = Math.imul(id ^ 0x5bd1e995, 0x85ebca6b) ^ Math.imul(salt + 0x27d4eb2f, 0xc2b2ae35);
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** A stable number for a job id (its grain's noise seed). */
export function hashKey(key: string): number {
  let h = 0x811c9dc5;
  for (const ch of key) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h;
}

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export type Grain = {
  /** The job's id. */
  id: string;
  seed: number;
  jx: number;
  jy: number;
  // now (written every frame)
  x: number; y: number; a: number; r: number; color: [number, number, number]; fill: string;
  // the flight
  sx: number; sy: number; cx: number; cy: number; tx: number; ty: number; t0: number; dur: number; moving: boolean; flights: number;
  c0: RGB; c1: RGB; a0: number; a1: number; r0: number; r1: number;
  /** Removed from the scene: fades out, then is dropped. */
  gone: boolean;
};

export type Place = { x: number; y: number; color?: RGB; alpha?: number; r?: number };
export type Timing = { dur: number; delay?: number; bend?: number };

export interface SceneLayer {
  drawUnder?(ctx: CanvasRenderingContext2D, now: number): void;
  drawOver?(ctx: CanvasRenderingContext2D, now: number): void;
}

type LabelItem = { text: string; x: number; y: number; key: string; color: string; alpha: number; size: number; weight: number; align: CanvasTextAlign; font: string };
/** Pixels a label may move down (+) or up (-) to find a free spot, nearest first. */
const LABEL_SHIFTS = [0, 13, -13, 26, -26, 39, -39];

export class Engine {
  grains: Grain[] = [];
  width = 0;
  height = 0;
  cam = { x: 0, y: 0, s: 1 };
  camTo = { x: 0, y: 0, s: 1 };
  layer: SceneLayer | null = null;
  reduced = false;
  font = 'Inter, system-ui, sans-serif';
  /** The stage colour behind the labels' halo. */
  surface = '#ffffff';
  private labels: LabelItem[] = [];
  private widths = new Map<string, number>();
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private raf = 0;
  private dpr = 1;
  private last = 0;
  private motion: MediaQueryList | null = null;

  /**
   * The grains for these jobs, in this order: a job that has a grain keeps it; a new one starts invisible near
   * `from` (or anywhere); grains of jobs not listed fade out where they are and are dropped once gone.
   */
  sync(ids: string[], from?: { x: number; y: number }): Grain[] {
    const byId = new Map(this.grains.map(grain => [grain.id, grain]));
    const wanted = new Set(ids);
    const list = ids.map(id => {
      const old = byId.get(id);
      if (old) {
        old.gone = false;
        return old;
      }
      const seed = hashKey(id);
      const x = from ? from.x + (noise(seed, 1) - 0.5) * 60 : noise(seed, 1) * (this.width || 300);
      const y = from ? from.y + (noise(seed, 2) - 0.5) * 60 : noise(seed, 2) * (this.height || 200);
      const blank: RGB = [200, 200, 200];
      return {
        id, seed, jx: noise(seed, 3) * 2 - 1, jy: noise(seed, 4) * 2 - 1,
        x, y, a: 0, r: 2, color: [...blank] as [number, number, number], fill: fillOf(blank),
        sx: x, sy: y, cx: x, cy: y, tx: x, ty: y, t0: 0, dur: 1, moving: false, flights: 0,
        c0: blank, c1: blank, a0: 0, a1: 0, r0: 2, r1: 2, gone: false,
      } satisfies Grain;
    });
    for (const grain of this.grains) {
      if (wanted.has(grain.id) || grain.gone) continue;
      grain.gone = true;
      this.place(grain, { x: grain.x, y: grain.y, alpha: 0 }, { dur: 600, delay: 200 * noise(grain.seed, 15) });
    }
    this.grains = [...list, ...this.grains.filter(grain => grain.gone && !wanted.has(grain.id))];
    return list;
  }

  attach(canvas: HTMLCanvasElement): void {
    if (this.canvas === canvas && this.raf) return;
    this.detach();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.motion = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
    this.reduced = Boolean(this.motion?.matches);
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      this.tick(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  detach(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.canvas = null;
    this.ctx = null;
  }

  /** Returns true when the size changed. */
  resize(width: number, height: number): boolean {
    if (!this.canvas || width <= 0 || height <= 0) return false;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    const first = this.width === 0;
    const changed = width !== this.width || height !== this.height;
    this.width = width;
    this.height = height;
    if (first) this.cam = { ...(this.camTo = { x: width / 2, y: height / 2, s: 1 }) };
    return changed;
  }

  /** Moves a grain from wherever it is now (mid-flight included). Nothing happens when it is already headed there. */
  place(g: Grain, p: Place, t: Timing): void {
    const color = p.color ?? g.c1;
    const alpha = p.alpha ?? g.a1;
    const r = p.r ?? g.r1;
    if (near(g.tx, p.x) && near(g.ty, p.y) && same(g.c1, color) && Math.abs(g.a1 - alpha) < 0.01 && Math.abs(g.r1 - r) < 0.02) return;
    const now = performance.now();
    g.sx = g.x;
    g.sy = g.y;
    g.c0 = [g.color[0], g.color[1], g.color[2]];
    g.a0 = g.a;
    g.r0 = g.r;
    g.c1 = color;
    g.a1 = alpha;
    g.r1 = r;
    g.tx = p.x;
    g.ty = p.y;
    g.t0 = now + (this.reduced ? 0 : t.delay ?? 0);
    g.dur = Math.max(1, t.dur * (this.reduced ? 0.2 : 1));
    g.flights++;
    // A sideways bow, different for each grain and flight, so a crowd does not move in straight lines.
    const bend = (t.bend ?? 0.22) * (noise(g.seed, 100 + g.flights) * 2 - 1);
    const dx = p.x - g.x;
    const dy = p.y - g.y;
    g.cx = (g.x + p.x) / 2 - dy * bend;
    g.cy = (g.y + p.y) / 2 + dx * bend;
    g.moving = true;
  }

  /** Points the camera at a world point with zoom `s` (1 to 2.4). */
  lookAt(x: number, y: number, s: number): void {
    const zoom = clamp(s, 1, 2.4);
    const slack = 1 - 1 / zoom;
    const w2 = this.width / 2;
    const h2 = this.height / 2;
    this.camTo = { x: clamp(x, w2 - w2 * slack * 1.2, w2 + w2 * slack * 1.2), y: clamp(y, h2 - h2 * slack * 1.2, h2 + h2 * slack * 1.2), s: zoom };
  }

  /** Fits a world box into the view; `soften` keeps that share of the zoom above 1. */
  frame(box: Box, soften = 0.5): void {
    const s = Math.min((this.width * 0.8) / Math.max(box.w, 1), (this.height * 0.8) / Math.max(box.h, 1));
    this.lookAt(box.x + box.w / 2, box.y + box.h / 2, 1 + (clamp(s, 1, 2.4) - 1) * soften);
  }

  home(): void {
    this.lookAt(this.width / 2, this.height / 2, 1);
  }

  toScreen(x: number, y: number): [number, number] {
    const { x: cx, y: cy, s } = this.cam;
    return [(x - cx) * s + this.width / 2, (y - cy) * s + this.height / 2];
  }

  /** Draws in world coordinates; `unit` is one screen pixel in world units. */
  inWorld(ctx: CanvasRenderingContext2D, draw: (unit: number) => void): void {
    const { x, y, s } = this.cam;
    const d = this.dpr;
    ctx.save();
    ctx.setTransform(d * s, 0, 0, d * s, d * (this.width / 2 - x * s), d * (this.height / 2 - y * s));
    draw(1 / s);
    ctx.restore();
  }

  /** The visible grain under a point of the canvas (CSS pixels), the nearest within a few pixels. */
  hit(px: number, py: number): Grain | null {
    let best: Grain | null = null;
    let bestD = Infinity;
    for (const g of this.grains) {
      if (g.gone || g.a1 < 0.3) continue;
      const [x, y] = this.toScreen(g.x, g.y);
      const d = Math.hypot(x - px, y - py);
      const reach = Math.max(6, g.r * this.cam.s + 3);
      if (d < reach && d < bestD) {
        best = g;
        bestD = d;
      }
    }
    return best;
  }

  /**
   * Queues a label at a world point for this frame. flushLabels() places them together: the most important first,
   * each moved up or down to the nearest free spot inside the canvas, with a halo that keeps them readable.
   */
  label(text: string, x: number, y: number, o: { color: string; alpha?: number; size?: number; weight?: number; align?: CanvasTextAlign; dy?: number }): void {
    const alpha = o.alpha ?? 1;
    if (alpha < 0.01 || !text) return;
    const [sx, sy] = this.toScreen(x, y);
    const size = o.size ?? 12;
    const weight = o.weight ?? 500;
    const align = o.align ?? 'center';
    this.labels.push({
      text, x: sx, y: sy + (o.dy ?? 0), key: `${Math.round(sx)}:${Math.round(sy)}:${align}`,
      color: o.color, alpha, size, weight, align, font: `${weight} ${size}px ${this.font}`,
    });
  }

  private textWidth(ctx: CanvasRenderingContext2D, item: LabelItem): number {
    const key = `${item.font}|${item.text}`;
    let w = this.widths.get(key);
    if (w === undefined) {
      ctx.font = item.font;
      w = ctx.measureText(item.text).width;
      if (this.widths.size > 400) this.widths.clear();
      this.widths.set(key, w);
    }
    return w;
  }

  private labelBox(ctx: CanvasRenderingContext2D, item: LabelItem, shift: number): Box {
    const w = this.textWidth(ctx, item);
    const x = item.align === 'center' ? item.x - w / 2 : item.align === 'right' || item.align === 'end' ? item.x - w : item.x;
    return { x, y: item.y + shift - item.size, w, h: item.size * 1.25 };
  }

  private flushLabels(ctx: CanvasRenderingContext2D): void {
    const items = this.labels;
    this.labels = [];
    if (!items.length) return;
    const groups = new Map<string, LabelItem[]>();
    for (const item of items) groups.set(item.key, [...(groups.get(item.key) ?? []), item]);
    const rank = (group: LabelItem[]) => Math.max(...group.map(item => item.weight / 100 + item.alpha * 5));
    const order = [...groups.values()].sort((a, b) => rank(b) - rank(a));
    const pad = 3;
    const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
    const inside = (b: Box) => b.y >= 2 && b.y + b.h <= this.height - 2;
    const placed: Box[] = [];
    const [sr, sg, sb] = rgb(this.surface);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.textBaseline = 'alphabetic';
    for (const group of order) {
      const free = LABEL_SHIFTS.find(d => group.every(item => {
        const box = this.labelBox(ctx, item, d);
        return inside(box) && !placed.some(p => overlaps(box, p));
      }));
      // No free spot: the less important label stays out rather than covering another.
      if (free === undefined && placed.length) continue;
      const shift = free ?? 0;
      for (const item of group) {
        const box = this.labelBox(ctx, item, shift);
        const dx = box.x < 4 ? 4 - box.x : box.x + box.w > this.width - 4 ? this.width - 4 - (box.x + box.w) : 0;
        placed.push({ ...box, x: box.x + dx });
        ctx.font = item.font;
        ctx.textAlign = item.align;
        ctx.globalAlpha = item.alpha;
        ctx.strokeStyle = `rgba(${sr},${sg},${sb},0.92)`;
        ctx.lineWidth = 3.4;
        ctx.strokeText(item.text, item.x + dx, item.y + shift);
        ctx.fillStyle = item.color;
        ctx.fillText(item.text, item.x + dx, item.y + shift);
      }
    }
    ctx.globalAlpha = 1;
  }

  private tick(now: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.width) return;
    const dt = Math.min(64, now - this.last);
    this.last = now;
    this.reduced = Boolean(this.motion?.matches);
    const reduced = this.reduced;

    const k = 1 - Math.exp(-dt / (reduced ? 60 : 320));
    this.cam.x += (this.camTo.x - this.cam.x) * k;
    this.cam.y += (this.camTo.y - this.cam.y) * k;
    this.cam.s += (this.camTo.s - this.cam.s) * k;

    let dropped = false;
    for (const g of this.grains) {
      if (!g.moving) continue;
      const p = (now - g.t0) / g.dur;
      if (p <= 0) {
        g.x = g.sx;
        g.y = g.sy;
      } else if (p >= 1) {
        g.moving = false;
        g.x = g.tx;
        g.y = g.ty;
        g.a = g.a1;
        g.r = g.r1;
        g.color[0] = g.c1[0];
        g.color[1] = g.c1[1];
        g.color[2] = g.c1[2];
        g.fill = fillOf(g.color);
        if (g.gone) dropped = true;
      } else {
        const e = easeInOutCubic(p);
        const u = 1 - e;
        g.x = u * u * g.sx + 2 * u * e * g.cx + e * e * g.tx;
        g.y = u * u * g.sy + 2 * u * e * g.cy + e * e * g.ty;
        g.a = g.a0 + (g.a1 - g.a0) * e;
        g.r = g.r0 + (g.r1 - g.r0) * e;
        if (!same(g.c0, g.c1)) {
          const ce = clamp((e - 0.2) / 0.8, 0, 1);
          g.color[0] = g.c0[0] + (g.c1[0] - g.c0[0]) * ce;
          g.color[1] = g.c0[1] + (g.c1[1] - g.c0[1]) * ce;
          g.color[2] = g.c0[2] + (g.c1[2] - g.c0[2]) * ce;
          g.fill = fillOf(g.color);
        }
      }
    }
    if (dropped) this.grains = this.grains.filter(g => !(g.gone && !g.moving));

    const { width: w, height: h } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.layer?.drawUnder?.(ctx, now);
    const { x: cx, y: cy, s } = this.cam;
    const ox = w / 2 - cx * s;
    const oy = h / 2 - cy * s;
    // The resting drift: a very slow breathing of the whole field, a fraction of a grain wide.
    const t1 = now * 0.00057;
    const t2 = now * 0.00049;
    let fill = '';
    for (let i = 0; i < this.grains.length; i++) {
      const g = this.grains[i];
      if (g.a < 0.01) continue;
      let gx = g.x;
      let gy = g.y;
      if (!reduced && !g.moving) {
        const amp = g.r * 0.3;
        gx += Math.sin(t1 + g.jx * 3.1 + (g.seed % 97) * 0.37) * amp;
        gy += Math.cos(t2 + g.jy * 3.1 + (g.seed % 89) * 0.23) * amp;
      }
      const r = g.r * s;
      const x = gx * s + ox;
      const y = gy * s + oy;
      if (x < -r || y < -r || x > w + r || y > h + r) continue;
      if (g.fill !== fill) ctx.fillStyle = fill = g.fill;
      ctx.globalAlpha = g.a;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    this.layer?.drawOver?.(ctx, now);
    this.flushLabels(ctx);
  }
}
