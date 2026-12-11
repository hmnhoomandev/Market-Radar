// The grain world of AI Radar (docs/radar-plan.md E10): places the grains of a figure's jobs by scene and lights
// the jobs that the spoken cues name. Scenes are declarative, as in HackPowercoder's world: every change places
// every grain again, and grains already headed to their spot keep flying. Inside a place the lit grains gather in
// the middle (or at the bottom of a column), so a share reads as a core of the cloud. The labels count grains
// with grainCount, the same count tests/grains.test.ts compares with the tools.

import { grainCount, OTHER_PLACE, type GrainData, type GrainJob } from '../../../lib/radar/grains';
import { clamp, Engine, noise, rgb, type Grain, type RGB, type Timing } from './engine';
import { clusterRadius, columnGrid, packClusters, phyllotaxis, type Box } from './places';

export type Geo = { width: number; height: number; cantons: { code: string; d: string; x: number; y: number; area: number }[]; lakes: string };
type Kind = 'enter' | 'update' | 'resize';
/** Where a place's labels sit (world coordinates): under a cloud, over a column, on a canton. */
type Spot = { x: number; y: number; r: number; top: number; bottom: number; litTop?: number };

const number = (value: number) => new Intl.NumberFormat('en-US').format(value).replace(/,/g, '’');
const short = (text: string, max = 26) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Where jobs without a canton stand on the map (bottom right, outside Switzerland), in map pixels. */
const NO_CANTON = { x: 760, y: 515 };

/** Two clouds with the same spacing, in their order: left and right, or top and bottom when that makes them larger. */
function halves(counts: number[], region: Box, labelGap: number): { c: number; circles: { x: number; y: number; r: number }[] } {
  const roomOf = (cell: { w: number; h: number }) => Math.min(cell.w * 0.9, cell.h - labelGap) / 2;
  const wide = roomOf({ w: region.w / 2, h: region.h }) >= roomOf({ w: region.w, h: region.h / 2 });
  const cell = wide ? { w: region.w / 2, h: region.h } : { w: region.w, h: region.h / 2 };
  const room = roomOf(cell);
  const c = clamp(room / Math.sqrt(Math.max(1, ...counts) + 0.5), 1.4, 9);
  return {
    c,
    circles: counts.map((n, i) => ({
      x: region.x + (wide ? cell.w * (i + 0.5) : cell.w / 2),
      y: region.y + (wide ? 0 : cell.h * i) + (cell.h - labelGap) / 2,
      r: clusterRadius(n, c),
    })),
  };
}

export class GrainWorld {
  engine = new Engine();
  private data: GrainData | null = null;
  private grains: Grain[] = [];
  /** Indices of the lit labels, in the order the cues named them. */
  private lit: number[] = [];
  private spots: Spot[] = [];
  private geo: Geo | null = null;
  private paths: { code: string; path: Path2D }[] = [];
  private lakes: Path2D | null = null;
  private map = { scale: 1, x: 0, y: 0 };
  private changedAt = 0;
  private colors = { grain: rgb('#cf6683'), lit: rgb('#a52442'), quiet: rgb('#b9c0cb'), ink: '#101828', muted: '#475467', accent: '#861c36', line: '#e4e7ec', land: '#f4f5f7', soft: '#fbeef1' };

  attach(canvas: HTMLCanvasElement): void {
    const style = getComputedStyle(canvas);
    const css = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    this.colors = {
      grain: rgb(css('--map-3', '#cf6683')), lit: rgb(css('--accent', '#a52442')), quiet: rgb(css('--bar-other', '#b9c0cb')),
      ink: css('--ink', '#101828'), muted: css('--muted', '#475467'), accent: css('--accent-dark', '#861c36'),
      line: css('--line', '#e4e7ec'), land: css('--card-2', '#f4f5f7'), soft: css('--soft', '#fbeef1'),
    };
    this.engine.surface = css('--card', '#ffffff');
    this.engine.font = style.fontFamily || this.engine.font;
    this.engine.layer = this;
    this.engine.attach(canvas);
  }

  detach(): void {
    this.engine.detach();
  }

  resize(width: number, height: number): void {
    if (this.engine.resize(width, height)) this.layout(this.grains.length ? 'resize' : 'enter');
  }

  setGeo(geo: Geo): void {
    if (this.geo) return;
    this.geo = geo;
    this.paths = geo.cantons.map(canton => ({ code: canton.code, path: new Path2D(canton.d) }));
    this.lakes = new Path2D(geo.lakes);
    if (this.data?.scene === 'map') this.layout('update');
  }

  /** Shows a figure's jobs with these rows lit. A new figure re-places every grain; new rows only re-light them. */
  show(data: GrainData, rows: string[]): void {
    const fresh = data !== this.data;
    const lower = data.labels.map(label => label.toLocaleLowerCase());
    const lit = [...new Set(rows.map(row => lower.indexOf(row.toLocaleLowerCase())).filter(index => index >= 0))];
    if (!fresh && lit.join() === this.lit.join()) return;
    this.data = data;
    this.lit = lit;
    if (fresh) this.grains = this.engine.sync(data.jobs.map(job => job.id), { x: this.engine.width / 2, y: this.engine.height / 2 });
    this.layout(fresh ? 'enter' : 'update');
  }

  /** The job under a point of the canvas and the place it stands in, for the tip and the click. */
  hit(px: number, py: number): { id: string; title: string; place: string } | null {
    const data = this.data;
    const grain = this.engine.hit(px, py);
    if (!data || !grain) return null;
    const index = this.grains.indexOf(grain);
    const job = data.jobs[index];
    if (!job) return null;
    // Where the job stands, or in one cloud the rows it counts under (its skills, beginner status).
    const place = data.places.length > 1 ? data.places[job.at]?.label ?? '' : job.lit.slice(0, 4).map(at => data.labels[at]).join(', ');
    return { id: job.id, title: job.title, place };
  }

  private isLit(job: GrainJob): boolean {
    return this.lit.some(index => job.lit.includes(index));
  }

  private timing(kind: Kind, g: Grain, index: number, count: number): Timing {
    if (kind === 'resize') return { dur: 380, bend: 0.04 };
    if (kind === 'enter') return { dur: 1000 + 550 * noise(g.seed, 11), delay: 420 * (index / Math.max(1, count)) + 140 * noise(g.seed, 12) };
    return { dur: 900 + 380 * noise(g.seed, 13), delay: 220 * noise(g.seed, 14) };
  }

  /** The look of a grain: all in one colour while nothing is lit; then the lit ones darker and the rest quiet. */
  private look(job: GrainJob): { color: RGB; alpha: number } {
    if (!this.lit.length) return { color: this.colors.grain, alpha: 0.92 };
    return this.isLit(job) ? { color: this.colors.lit, alpha: 1 } : { color: this.colors.quiet, alpha: 0.6 };
  }

  /** The jobs of each place, the lit ones first; jobs without a place are left out. */
  private byPlace(): number[][] {
    const data = this.data!;
    const places: number[][] = data.places.map(() => []);
    data.jobs.forEach((job, index) => { if (job.at >= 0 && job.at < places.length) places[job.at].push(index); });
    return places.map(list => [...list.filter(index => this.isLit(data.jobs[index])), ...list.filter(index => !this.isLit(data.jobs[index]))]);
  }

  private layout(kind: Kind): void {
    const data = this.data;
    const e = this.engine;
    if (!data || !e.width) return;
    // Labels fade in once a new scene has landed; a new cue keeps them (their places stay where they were).
    if (kind === 'enter') this.changedAt = performance.now() + 1300;
    const places = this.byPlace();
    const placed = new Set<number>();
    const put = (index: number, x: number, y: number, r: number, order: number, count: number) => {
      placed.add(index);
      const g = this.grains[index];
      e.place(g, { x, y, r, ...this.look(data.jobs[index]) }, this.timing(kind, g, order, count));
    };
    const total = data.jobs.length;
    const W = e.width;
    const H = e.height;

    if (data.scene === 'months') {
      const region: Box = { x: 14, y: 34, w: W - 28, h: H - 72 };
      const tallest = Math.max(1, ...places.map(list => list.length));
      const perRow = clamp(Math.round(Math.sqrt(tallest / 12)), 2, 8);
      const grid = columnGrid(region, places.length, tallest, perRow);
      this.spots = places.map((list, i) => {
        const lit = list.filter(index => this.isLit(data.jobs[index])).length;
        return { x: grid.colX(i), y: grid.baseY, r: grid.colW / 2, top: grid.top(list.length), bottom: grid.baseY, litTop: lit ? grid.top(lit) : undefined };
      });
      let order = 0;
      places.forEach((list, i) => list.forEach((index, k) => {
        const slot = grid.slot(i, k);
        put(index, slot.x, slot.y, grid.pitch * 0.4, order++, total);
      }));
    } else if (data.scene === 'map' && this.geo) {
      const geo = this.geo;
      const scale = Math.min((W - 24) / geo.width, (H - 24) / geo.height);
      this.map = { scale, x: (W - geo.width * scale) / 2, y: (H - geo.height * scale) / 2 };
      const at = (x: number, y: number) => ({ x: this.map.x + x * scale, y: this.map.y + y * scale });
      const largest = Math.max(1, ...places.map(list => list.length));
      // The largest canton's cloud stays within about a tenth of the map's width.
      const c = clamp((geo.width * scale * 0.06) / Math.sqrt(largest), 1.3, 5);
      const position = new Map(geo.cantons.map(canton => [canton.code, at(canton.x, canton.y)]));
      let order = 0;
      this.spots = places.map((list, i) => {
        const key = data.places[i].key;
        const centre = position.get(key) ?? at(NO_CANTON.x, NO_CANTON.y);
        const r = clusterRadius(list.length, c);
        list.forEach((index, k) => {
          const p = phyllotaxis(k, c, centre.x, centre.y);
          put(index, p.x, p.y, c * 0.42, order++, total);
        });
        return { x: centre.x, y: centre.y, r, top: centre.y - r, bottom: centre.y + r };
      });
    } else {
      // all, groups, skill, compare: round clouds, a label under each. Two halves stand in their order (earlier or
      // beginner jobs first), side by side or one above the other on a narrow stage; groups are packed around the middle.
      const region: Box = { x: 12, y: 30, w: W - 24, h: H - 44 };
      const counts = places.map(list => list.length);
      const labelGap = data.scene === 'all' ? 34 : data.sides.length ? 40 + 15 * this.lit.length : 40;
      const pack = data.sides.length === 2 ? halves(counts, region, labelGap) : packClusters(counts, region, { cMax: 9, cMin: 1.4, labelGap });
      let order = 0;
      this.spots = places.map((list, i) => {
        const circle = pack.circles[i];
        list.forEach((index, k) => {
          const p = phyllotaxis(k, pack.c, circle.x, circle.y);
          put(index, p.x, p.y, pack.c * 0.4, order++, total);
        });
        return { x: circle.x, y: circle.y, r: circle.r, top: circle.y - circle.r, bottom: circle.y + circle.r };
      });
    }

    // Jobs the scene leaves out (other months, or the map before its shapes have loaded) fade out where they are.
    this.grains.forEach((g, index) => {
      if (!placed.has(index)) e.place(g, { x: g.x, y: g.y, alpha: 0 }, { dur: 500, delay: 100 * noise(g.seed, 15) });
    });
    e.home();
  }

  /** Labels fade in once the grains have landed. */
  private labelAlpha(now: number): number {
    return clamp((now - this.changedAt) / 450 + 1, 0, 1);
  }

  drawUnder(ctx: CanvasRenderingContext2D): void {
    if (this.data?.scene !== 'map' || !this.geo) return;
    const litCodes = new Set(this.data.places.filter(place => this.lit.includes(this.data!.labels.indexOf(place.label))).map(place => place.key));
    const { scale, x, y } = this.map;
    this.engine.inWorld(ctx, unit => {
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      ctx.lineWidth = unit / scale;
      ctx.strokeStyle = this.colors.line;
      for (const { code, path } of this.paths) {
        ctx.fillStyle = litCodes.has(code) ? this.colors.soft : this.colors.land;
        ctx.fill(path);
        ctx.stroke(path);
      }
      if (this.lakes) {
        ctx.fillStyle = this.colors.line;
        ctx.fill(this.lakes);
      }
    });
  }

  drawOver(ctx: CanvasRenderingContext2D, now: number): void {
    void ctx;
    const data = this.data;
    if (!data) return;
    const e = this.engine;
    const alpha = this.labelAlpha(now);
    const { ink, muted, accent } = this.colors;
    const litNames = this.lit.map(index => data.labels[index]);
    const countAt = (at: number, lit: boolean) => data.jobs.filter(job => job.at === at && (!lit || this.isLit(job))).length;

    if (data.scene === 'months') {
      const step = Math.max(1, Math.ceil(data.places.length / Math.max(1, Math.floor(e.width / 46))));
      data.places.forEach((place, i) => {
        const spot = this.spots[i];
        if (!spot) return;
        if (i % step === 0) e.label(place.label.slice(0, 3) + (i === 0 || place.key.endsWith('-01') ? ` ’${place.key.slice(2, 4)}` : ''), spot.x, spot.bottom, { color: muted, alpha, size: 11, dy: 15 });
        // Each column's jobs over it; with a row lit, that row's jobs over its own grains at the bottom of the column.
        const all = countAt(i, false);
        if (all) e.label(number(all), spot.x, spot.top, { color: this.lit.length ? muted : ink, alpha, size: 11, weight: this.lit.length ? 500 : 600, dy: -5 });
        if (this.lit.length && spot.litTop !== undefined) e.label(number(countAt(i, true)), spot.x, spot.litTop, { color: accent, alpha, size: 11.5, weight: 700, dy: -5 });
      });
    } else if (data.scene === 'map') {
      const largest = Math.max(1, ...data.places.map((_, i) => countAt(i, false)));
      data.places.forEach((place, i) => {
        const spot = this.spots[i];
        if (!spot) return;
        const lit = this.lit.includes(data.labels.indexOf(place.label));
        const count = place.key === OTHER_PLACE ? countAt(i, false) : grainCount(data, place.label);
        if (!lit && count < largest * 0.04) return;
        const name = place.key.length === 2 ? place.key : short(place.label, 14);
        e.label(`${name} ${number(count)}`, spot.x, spot.top, { color: lit ? accent : ink, alpha, size: lit ? 13 : 11, weight: lit ? 700 : 600, dy: -4 });
      });
    } else {
      data.places.forEach((place, i) => {
        const spot = this.spots[i];
        if (!spot) return;
        const own = data.labels.indexOf(place.label);
        const lit = own >= 0 && this.lit.includes(own);
        // A group's number is its row in the figure; a side's or the rest's is the grains standing there.
        const count = data.scene === 'groups' && place.key !== OTHER_PLACE ? grainCount(data, place.label) : countAt(i, false);
        const title = data.scene === 'all' ? `${number(count)} jobs` : `${short(place.label)} · ${number(count)}`;
        e.label(title, spot.x, spot.bottom, { color: lit ? accent : ink, alpha, size: lit ? 13 : 12, weight: lit ? 700 : 600, dy: 16 });
        // In one cloud and in two halves, each lit row's grains as "x of y" under the place.
        if (data.scene !== 'groups') {
          litNames.forEach((name, line) => {
            const where = data.sides.length ? { side: i } : {};
            e.label(`${short(name, 32)}: ${number(grainCount(data, name, where))} of ${number(count)}`, spot.x, spot.bottom,
              { color: accent, alpha, size: 12, weight: 600, dy: 32 + line * 15 });
          });
        }
      });
    }
    // Rows lit across places (a skill in several groups, a role in the months): their count at the top left.
    if (litNames.length && (data.scene === 'groups' || data.scene === 'months' || data.scene === 'map')) {
      const [x0, y0] = [12, 18];
      litNames.forEach((name, line) => {
        const [wx, wy] = this.toWorld(x0, y0 + line * 16);
        e.label(`● ${short(name, 30)}: ${number(grainCount(data, name))} jobs`, wx, wy, { color: accent, alpha, size: 12, weight: 700, align: 'left' });
      });
    }
  }

  private toWorld(sx: number, sy: number): [number, number] {
    const { x, y, s } = this.engine.cam;
    return [(sx - this.engine.width / 2) / s + x, (sy - this.engine.height / 2) / s + y];
  }
}
