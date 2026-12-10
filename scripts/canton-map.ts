// Builds lib/geo/cantons.json, the canton map of the Overview (docs/redesign-plan.md V5), from the swiss-maps TopoJSON:
// one SVG path per canton, one for the large lakes, and a label point and area per canton.
//
// Source: generalized boundaries 2026, Bundesamt für Statistik (BFS), GEOSTAT, through the swiss-maps package 4.7.0
// (Interactive Things). The geodata may be used for non-commercial purposes with that attribution.
//
// Get the input without installing the package:
//   npm pack swiss-maps@4.7.0 && tar -xzf swiss-maps-4.7.0.tgz package/2026/ch-combined.json
// Then: npx tsx scripts/canton-map.ts package/2026/ch-combined.json

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Point = [number, number];
type Geometry = { type: 'Polygon'; id: number; arcs: number[][] } | { type: 'MultiPolygon'; id: number; arcs: number[][][] };
type Topology = {
  transform: { scale: Point; translate: Point };
  arcs: Point[][];
  objects: { cantons: { geometries: Geometry[] }; lakes: { geometries: Geometry[] } };
};

const input = process.argv[2];
if (!input) throw new Error('Usage: npx tsx scripts/canton-map.ts <ch-combined.json>');
const topo = JSON.parse(readFileSync(input, 'utf8')) as Topology;

/** BFS canton numbers 1–26 in their official order. */
const codes = ['ZH', 'BE', 'LU', 'UR', 'SZ', 'OW', 'NW', 'GL', 'ZG', 'FR', 'SO', 'BS', 'BL', 'SH', 'AR', 'AI', 'SG', 'GR', 'AG', 'TG', 'TI', 'VD', 'VS', 'NE', 'GE', 'JU'];
/** Label points moved by hand where the centroid falls on a neighbour, a lake or a crowded corner. */
const nudge: Record<string, Point> = { AR: [-8, -6], AI: [3, 4], BL: [-4, 8], VD: [8, -16], LU: [-4, 4], SZ: [4, 2], FR: [-2, 6], GE: [4, 0], SH: [0, 2] };
const WIDTH = 800;
/** Points closer than this (in map pixels) to the last kept point are dropped. */
const MIN_STEP = 0.9;

const [sx, sy] = topo.transform.scale;
const [tx, ty] = topo.transform.translate;
const arcs: Point[][] = topo.arcs.map(arc => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]): Point => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; });
});

// Equirectangular with the cosine of Switzerland's middle latitude: close enough at this scale.
const k = Math.cos((46.8 * Math.PI) / 180);
const all = arcs.flat();
const minLon = Math.min(...all.map(p => p[0]));
const maxLon = Math.max(...all.map(p => p[0]));
const minLat = Math.min(...all.map(p => p[1]));
const maxLat = Math.max(...all.map(p => p[1]));
const scale = WIDTH / ((maxLon - minLon) * k);
const HEIGHT = Math.ceil((maxLat - minLat) * scale);
const project = ([lon, lat]: Point): Point => [(lon - minLon) * k * scale, (maxLat - lat) * scale];

function ring(indexes: number[]) {
  const points: Point[] = [];
  for (const index of indexes) {
    const arc = index < 0 ? [...arcs[~index]].reverse() : arcs[index];
    arc.forEach((point, n) => { if (n > 0 || points.length === 0) points.push(project(point)); });
  }
  return points;
}
function thin(points: Point[]) {
  const kept = [points[0]];
  for (const point of points.slice(1)) {
    const last = kept[kept.length - 1];
    if (Math.hypot(point[0] - last[0], point[1] - last[1]) >= MIN_STEP) kept.push(point);
  }
  return kept;
}
const path = (rings: Point[][]) => rings.map(r => 'M' + thin(r).map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L') + 'Z').join('');
const polygons = (g: Geometry) => (g.type === 'Polygon' ? [g.arcs] : g.arcs);
const area = (r: Point[]) => r.reduce((sum, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return sum + x * y2 - x2 * y; }, 0) / 2;
function centroid(r: Point[]): Point {
  const a = area(r);
  let cx = 0;
  let cy = 0;
  r.forEach(([x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; const f = x * y2 - x2 * y; cx += (x + x2) * f; cy += (y + y2) * f; });
  return [cx / (6 * a), cy / (6 * a)];
}

const cantons = topo.objects.cantons.geometries.map(g => {
  const code = codes[g.id - 1];
  const outer = polygons(g).map(polygon => ring(polygon[0]));
  const largest = outer.reduce((a, b) => (Math.abs(area(b)) > Math.abs(area(a)) ? b : a));
  const [cx, cy] = centroid(largest);
  const [dx, dy] = nudge[code] ?? [0, 0];
  return {
    code,
    d: path(polygons(g).flatMap(polygon => polygon.map(ring))),
    x: +(cx + dx).toFixed(1),
    y: +(cy + dy).toFixed(1),
    area: Math.round(outer.reduce((sum, r) => sum + Math.abs(area(r)), 0)),
  };
}).sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code));
const lakes = path(topo.objects.lakes.geometries.flatMap(g => polygons(g).flatMap(polygon => polygon.map(ring))));

const out = resolve('lib/geo/cantons.json');
writeFileSync(out, JSON.stringify({
  source: 'Generalized boundaries 2026: Bundesamt für Statistik (BFS), GEOSTAT, via swiss-maps 4.7.0. Non-commercial use with attribution.',
  width: WIDTH, height: HEIGHT, cantons, lakes,
}) + '\n');
console.log(`${out}: ${cantons.length} cantons, ${WIDTH}×${HEIGHT}, ${Math.round(readFileSync(out).length / 1024)} KB`);
