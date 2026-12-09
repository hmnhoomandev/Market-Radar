import { dayLabel, jobsLabel } from '../../lib/format';
import type { Source } from '../../lib/metrics';

/** The footer line of a chart: which data, as of when, and how many jobs it counts. */
export const SourceLine = ({ source, base }: { source: Source; base?: number }) =>
  <span>Source: {source.label} · as of {dayLabel(source.asOf)}{base !== undefined && <> · base {jobsLabel(base)}</>}</span>;
