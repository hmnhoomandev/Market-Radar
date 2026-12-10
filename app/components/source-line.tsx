import { dayLabel, jobsLabel } from '../../lib/format';
import type { Source } from '../../lib/metrics';

/** The one line under a chart: which data, as of when, and how many jobs it counts (docs/redesign-plan.md V2). */
export const SourceLine = ({ source, base, extra }: { source: Source; base?: number; extra?: string }) =>
  <>Source: {source.label} · {dayLabel(source.asOf)}{base !== undefined && <> · {jobsLabel(base)}</>}{extra && <> · {extra}</>}</>;
