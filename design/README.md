# Design work (branch design/builder-ux)

- `prototype/` — clickable static prototype of the redesigned Market Radar (no build step).
  Run: `cd design/prototype && python3 -m http.server 8765`, open http://localhost:8765/overview.html
  Data is generated demo data, not the real dataset. Builder saves charts in the browser (localStorage).
  `brief.html`, `soon.html` (People & policy, Review, Data quality) are placeholders owned by teammates.
- `reports/` — UX critique, filters audit, design-debt audit and first-time-user walkthrough that led to it.
