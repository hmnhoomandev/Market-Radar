// Layout helpers for the grains (docs/radar-plan.md E10), from HackPowercoder's grain world (client/world/layout.ts).
// Pure functions, no canvas.

export type Box = { x: number; y: number; w: number; h: number };

export const GOLDEN_ANGLE = 2.39996;

/** Point k of a round cluster: angle = k * golden angle, radius = c * sqrt(k + 0.5). Low k sit in the middle. */
export function phyllotaxis(k: number, c: number, cx: number, cy: number): { x: number; y: number } {
  const angle = k * GOLDEN_ANGLE;
  const r = c * Math.sqrt(k + 0.5);
  return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
}

export const clusterRadius = (n: number, c: number) => c * Math.sqrt(Math.max(n, 1) + 0.5);

export type Packed = { c: number; circles: { x: number; y: number; r: number }[] };

/**
 * Round clusters of the sizes `counts`, with room for a label under each, packed around the middle and fitted into
 * `region`: the spacing `c` goes down from `cMax` to `cMin` until they fit (scaled down as a last resort).
 */
export function packClusters(counts: number[], region: Box, opts: { cMax: number; cMin: number; labelGap: number }): Packed {
  const steps = 12;
  let best: { c: number; centres: { x: number; y: number }[]; box: Box } | null = null;
  for (let step = 0; step <= steps; step++) {
    const c = opts.cMax - ((opts.cMax - opts.cMin) * step) / steps;
    best = { c, ...packOnce(counts, c, opts.labelGap, c * 2.2, region.w / Math.max(region.h, 1)) };
    if (best.box.w <= region.w && best.box.h <= region.h) break;
  }
  const { c, centres, box } = best!;
  const scale = Math.min(1, region.w / Math.max(box.w, 1), region.h / Math.max(box.h, 1));
  const ox = region.x + region.w / 2;
  const oy = region.y + region.h / 2;
  const bx = box.x + box.w / 2;
  const by = box.y + box.h / 2;
  return {
    c: c * scale,
    circles: centres.map((p, i) => ({ x: ox + (p.x - bx) * scale, y: oy + (p.y - by) * scale, r: clusterRadius(counts[i], c * scale) })),
  };
}

function packOnce(counts: number[], c: number, labelGap: number, pad: number, aspect: number) {
  // A cluster's footprint is its circle grown downwards by the label gap; the largest are placed first, nearest the middle.
  const foot = counts.map(n => clusterRadius(n, c) + labelGap / 2);
  const order = counts.map((_, i) => i).sort((a, b) => foot[b] - foot[a] || a - b);
  const placed: { i: number; x: number; y: number }[] = [];
  const ax = Math.sqrt(Math.max(0.3, Math.min(aspect, 4)));
  const ay = 1 / ax;
  const step = Math.max(c * 0.6, 0.5);
  for (const i of order) {
    let x = 0;
    let y = 0;
    for (let t = 0; t < 6000; t++) {
      const angle = t * 0.45;
      const rad = step * t * 0.12;
      x = Math.cos(angle) * rad * ax;
      y = Math.sin(angle) * rad * ay;
      if (placed.every(p => Math.hypot(p.x - x, p.y - y) >= foot[p.i] + foot[i] + pad)) break;
    }
    placed.push({ i, x, y });
  }
  const centres = counts.map(() => ({ x: 0, y: 0 }));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of placed) {
    const cy = p.y - labelGap / 2;
    centres[p.i] = { x: p.x, y: cy };
    const r = clusterRadius(counts[p.i], c);
    minX = Math.min(minX, p.x - r);
    maxX = Math.max(maxX, p.x + r);
    minY = Math.min(minY, cy - r);
    maxY = Math.max(maxY, cy + r + labelGap);
  }
  return { centres, box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } };
}

/** Columns of `perRow` grains for `columns` places, growing up from a base line, fitted into the region. */
export function columnGrid(region: Box, columns: number, tallest: number, perRow = 4) {
  const colW = region.w / Math.max(columns, 1);
  const rows = Math.max(1, Math.ceil(tallest / perRow));
  const pitch = Math.max(1.2, Math.min((colW * 0.78) / perRow, region.h / rows));
  const baseY = region.y + region.h;
  const colX = (i: number) => region.x + colW * (i + 0.5);
  /** Slot k of column i, counted from the bottom, left to right. */
  const slot = (i: number, k: number) => ({ x: colX(i) + ((k % perRow) - (perRow - 1) / 2) * pitch, y: baseY - (Math.floor(k / perRow) + 0.5) * pitch });
  /** The top of a column of n grains. */
  const top = (n: number) => baseY - Math.ceil(Math.max(n, 1) / perRow) * pitch;
  return { colW, pitch, baseY, colX, slot, top };
}

type Ring = [number, number][];

/** The rings of a path made of absolute M, L and Z commands, as the canton shapes are. */
const rings = (d: string): Ring[] => d.split('M').filter(Boolean)
  .map(part => part.replace(/Z/g, '').split('L').map(pair => pair.split(',').map(Number) as [number, number]));

/** Whether a point lies inside the shape (even-odd, so holes are outside). */
function inShape(shape: Ring[], x: number, y: number) {
  let inside = false;
  for (const ring of shape) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/**
 * Places for `count` grains inside a shape (docs/radar-refine-plan.md F9), `maxStep` apart or closer when they do
 * not fit, nearest the centre first: with a large `maxStep` the grains spread over the whole canton.
 */
export function fillShape(d: string, centre: { x: number; y: number }, count: number, maxStep: number): { step: number; points: { x: number; y: number }[] } {
  const shape = rings(d);
  const xs = shape.flatMap(ring => ring.map(point => point[0]));
  const ys = shape.flatMap(ring => ring.map(point => point[1]));
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  let step = maxStep;
  let points: { x: number; y: number }[] = [];
  for (;;) {
    points = [];
    const row = step * 0.87;
    for (let j = 0, y = top + row / 2; y < bottom; j++, y += row) {
      for (let x = left + step / 2 + (j % 2) * (step / 2); x < right; x += step) if (inShape(shape, x, y)) points.push({ x, y });
    }
    if (points.length >= count || step < 0.8) break;
    step *= 0.9;
  }
  const away = (point: { x: number; y: number }) => Math.hypot(point.x - centre.x, point.y - centre.y);
  points.sort((a, b) => away(a) - away(b));
  while (points.length < count) points.push(points[points.length % Math.max(1, points.length)] ?? { ...centre });
  return { step, points: points.slice(0, count) };
}
