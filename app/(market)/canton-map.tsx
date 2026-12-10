import geo from '../../lib/geo/cantons.json';
import s from './overview.module.css';
import { MapFrame } from './map-frame';
import { jobsLabel, number, percent } from '../../lib/format';

/** One canton as the map needs it: its count, its share text and the link that toggles it as a filter. */
export type MapCanton = { code: string; label: string; count: number; share: number | null; href: string; selected: boolean };

const STEPS = 5;
/** Cantons this large (in map pixels) show their code and job count; smaller ones their code; the smallest neither. */
const AREA_COUNT = 4000;
const AREA_CODE = 1400;

/**
 * M2 on the map (docs/redesign-plan.md V5): real canton boundaries (BFS GEOSTAT), darker for more jobs on a
 * square-root scale so that small cantons stay apart. A selected canton is outlined and the others dimmed.
 */
export function CantonMap({ cantons, base }: { cantons: MapCanton[]; base: number }) {
  const byCode = new Map(cantons.map(canton => [canton.code, canton]));
  const max = Math.max(1, ...cantons.map(canton => canton.count));
  const step = (count: number) => (count ? Math.min(STEPS, Math.max(1, Math.ceil(STEPS * Math.sqrt(count / max)))) : 0);
  const anySelected = cantons.some(canton => canton.selected);
  const viewBox = `0 0 ${geo.width} ${geo.height}`;
  return <div className={s.map}>
    <MapFrame viewBox={viewBox}>
      <svg className={s.mapSvg} viewBox={viewBox} data-selection={String(anySelected)} role="group" aria-label="Map of the Swiss cantons: darker means more jobs">
        <g>
          {geo.cantons.map(shape => {
            const canton = byCode.get(shape.code);
            const count = canton?.count ?? 0;
            const text = `${jobsLabel(count)}${canton && canton.share !== null ? ` · ${percent(canton.share, base)}` : ''}`;
            return <a key={shape.code} href={canton?.href} className={s.canton} data-step={step(count)} data-selected={String(Boolean(canton?.selected))}
              data-title={canton?.label ?? shape.code} data-text={text} data-radar-row={canton?.label ?? shape.code} aria-label={`${canton?.label ?? shape.code}: ${text}${canton?.selected ? ' (selected)' : ''}`}>
              <path d={shape.d} />
            </a>;
          })}
        </g>
        <path className={s.lakes} d={geo.lakes} aria-hidden="true" />
        <g className={s.selectedOutline} aria-hidden="true">
          {geo.cantons.filter(shape => byCode.get(shape.code)?.selected).map(shape => <path key={shape.code} d={shape.d} />)}
        </g>
        <g className={s.mapLabels} aria-hidden="true">
          {geo.cantons.filter(shape => shape.area >= AREA_CODE).map(shape => {
            const count = byCode.get(shape.code)?.count ?? 0;
            const light = step(count) >= 3 ? s.light : undefined;
            return shape.area >= AREA_COUNT
              ? <text key={shape.code} className={light} x={shape.x} y={shape.y - 6}><tspan x={shape.x}>{shape.code}</tspan>
                <tspan x={shape.x} dy="13" className={s.count}>{number(count)}</tspan></text>
              : <text key={shape.code} className={light} x={shape.x} y={shape.y}>{shape.code}</text>;
          })}
        </g>
      </svg>
    </MapFrame>
    <div className={s.legend} aria-hidden="true">
      <span className={s.legendTitle}>Jobs</span>
      <span><i data-step="0" />none</span>
      <span className={s.ramp}>{Array.from({ length: STEPS }, (_, index) => <i key={index} data-step={index + 1} />)}</span>
      <span>1 to {number(max)}</span>
    </div>
  </div>;
}
