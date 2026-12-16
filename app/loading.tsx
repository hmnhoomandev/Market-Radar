import { RadarSpinner } from './components/radar-spinner';

/** While a page loads: grey placeholders in the shape of a page, so the layout does not jump (docs/redesign-plan.md step 6). */
export default function Loading() {
  return <main id="content" aria-busy="true">
    <p className="radar-busy" role="status"><RadarSpinner /><span className="label">Loading…</span></p>
    <div className="skeleton" aria-hidden="true">
      <i className="skeleton-title" />
      <div className="skeleton-row">{Array.from({ length: 5 }, (_, index) => <i key={index} className="skeleton-card" />)}</div>
      <i className="skeleton-panel" />
      <div className="skeleton-pair"><i className="skeleton-panel" /><i className="skeleton-panel" /></div>
    </div>
  </main>;
}
