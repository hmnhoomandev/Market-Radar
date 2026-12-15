/* Smart filters shared by builder.html and jobs.html (needs data.js).
   Counts on every option follow the other filters; options that would give 0 are disabled; state lives in the URL hash.
   const F = MRF.create({ host, hide: () => ['role'], extraKeys: ['tab'], onChange }); */
window.MRF = (function () {
  const { JOBS, CANT, ROLES, MFULL, ASOF } = MR;
  const FD = {
    canton: { label: 'Canton', all: 'All cantons', noun: 'cantons', multi: true, opts: Object.keys(CANT).map(k => [k, k]), of: j => j.cantons, help: 'Where the job is. A job in several cantons counts in each.' },
    role: { label: 'Role', all: 'All roles', noun: 'roles', multi: true, opts: Object.keys(ROLES).map(k => [k, k]), of: j => [j.role], help: 'The kind of job, taken from the job title.' },
    exp: { label: 'Experience', all: 'Any experience', noun: 'levels', multi: false, opts: [['beg', 'Open to beginners'], ['1', '1–3 years'], ['2', '3–5 years'], ['3', '5+ years']], of: j => [...(j.beg ? ['beg'] : []), String(j.exp)], help: 'Years of experience the job asks for.', helpSel: { beg: 'Open to beginners: asks for up to 1 year of experience, or says juniors are welcome.' } },
    ctype: { label: 'Company type', all: 'All company types', noun: 'company types', multi: false, opts: MR.CTYPES.map(k => [k, k]), of: j => [j.companyType], help: 'What kind of company posted the job, for example an agency or a public body.' },
    month: { label: 'Posted in', all: 'Any month', noun: 'months', multi: false, opts: MFULL.map((m, i) => [String(i), m + ' 2026' + (i === 6 ? ' (so far)' : '')]), of: j => [String(j.month)], help: 'The month the posting was created.' },
  };
  const LINK_ONLY = { skill: 'Skill', co: 'Employer' };            // filters that come from links, shown as chips
  const KEYS = ['canton', 'role', 'exp', 'ctype', 'month', 'skill', 'co', 'from', 'q'];
  const css = document.createElement('style');
  css.textContent = `
  .mr-filters{display:grid;grid-template-columns:repeat(var(--cols,5),minmax(0,1fr));gap:var(--sp-2) var(--sp-3);align-items:start}
  .mr-filters .dd,.mr-filters select{max-width:none;min-width:0}.mr-filters .field .help{max-width:none}
  .mr-fbtn{display:none}
  .mr-sum{display:flex;align-items:center;gap:var(--sp-2) var(--sp-3);flex-wrap:wrap;margin:var(--sp-3) 0 var(--sp-4);min-height:var(--h-md)}
  .mr-sum .n{font-size:var(--fs-md);color:var(--ink-2);white-space:nowrap}.mr-sum .n b{font-size:var(--fs-xl);letter-spacing:-.02em;color:var(--ink);font-variant-numeric:tabular-nums}
  .mr-sum .all{font-size:var(--fs-sm);color:var(--faint)}
  .sheet.mr-sheet{position:fixed}
  @container app (max-width:1100px){.mr-filters{grid-template-columns:repeat(3,minmax(0,1fr))}}
  @container app (max-width:760px){.mr-filters{display:none}.mr-fbtn{display:flex;margin-top:var(--sp-3)}.mr-fbtn .btn{flex:1;height:var(--h-touch)}}`;
  document.head.appendChild(css);

  function create(o) {
    const host = o.host, dims = o.dims || ['canton', 'role', 'exp', 'ctype', 'month'], extraKeys = o.extraKeys || [], hide = o.hide || (() => []);
    const F = { S: blank(), extra: {}, FD };
    const U = { open: null, q: {}, sheet: false, focus: null };
    function blank() { return { canton: [], role: [], exp: '', ctype: '', month: '', skill: '', co: '', from: '', q: '' }; }
    const known = (d, v) => FD[d].opts.some(x => x[0] === v);
    const active = () => dims.filter(d => !hide().includes(d));
    const sel = d => FD[d].multi ? F.S[d] : (F.S[d] ? [F.S[d]] : []);
    const label = (d, k) => (FD[d].opts.find(x => x[0] === k) || [k, k])[1];
    // ----- state in the hash -----
    F.read = () => {
      const p = new URLSearchParams(location.hash.slice(1)), n = blank();
      for (const d of dims) { const v = p.get(d) || ''; if (FD[d].multi) n[d] = v.split(',').filter(x => known(d, x)); else n[d] = known(d, v) ? v : ''; }
      for (const k of ['skill', 'co', 'q']) n[k] = p.get(k) || '';
      n.from = /^[0-6]$/.test(p.get('from') || '') ? p.get('from') : '';
      F.S = n; F.extra = {}; for (const k of extraKeys) if (p.get(k)) F.extra[k] = p.get(k);
      // hidden dimensions are ignored and dropped
      for (const d of hide()) F.S[d] = FD[d].multi ? [] : '';
    };
    F.params = (over = {}) => {
      const p = new URLSearchParams(), S = { ...F.S, ...over };
      for (const k of KEYS) { const v = Array.isArray(S[k]) ? S[k].join(',') : S[k]; if (v) p.set(k, v); }
      return p;
    };
    F.href = (page, over = {}, extra = {}) => { const p = F.params(over); for (const [k, v] of Object.entries(extra)) if (v) p.set(k, v); const s = p.toString(); return page + (s ? '#' + s : ''); };
    F.write = () => { const p = F.params(); for (const [k, v] of Object.entries(F.extra)) if (v) p.set(k, v); const s = p.toString(); history.replaceState(null, '', location.pathname + (s ? '#' + s : '')); };
    // ----- matching and counts -----
    F.match = (j, skip = []) => {
      const S = F.S;
      if (!active().every(d => skip.includes(d) || !sel(d).length || sel(d).some(v => FD[d].of(j).includes(v)))) return false;
      if (S.skill && !j.skills.includes(S.skill)) return false;
      if (S.co && j.co !== S.co && j.employer !== S.co) return false;
      if (S.from !== '' && j.month < +S.from) return false;
      if (S.q) { const t = (j.title + ' ' + j.employer + ' ' + j.skills.join(' ') + ' ' + j.cantons.join(' ')).toLowerCase(); if (!S.q.toLowerCase().split(/\s+/).every(w => t.includes(w))) return false; }
      return true;
    };
    F.rows = () => JOBS.filter(j => F.match(j));
    const facet = d => { const m = new Map(); JOBS.forEach(j => { if (F.match(j, [d])) new Set(FD[d].of(j)).forEach(k => m.set(k, (m.get(k) || 0) + 1)); }); return m; };
    const total = d => JOBS.filter(j => F.match(j, [d])).length;
    const chipsList = () => [
      ...active().flatMap(d => sel(d).map(v => ({ d, v, text: label(d, v) }))),
      ...Object.keys(LINK_ONLY).filter(k => F.S[k]).map(k => ({ d: k, v: F.S[k], text: `${LINK_ONLY[k]}: ${F.S[k]}` })),
      ...(F.S.from !== '' ? [{ d: 'from', v: F.S.from, text: `Since ${MR.MON[+F.S.from]}` }] : []),
      ...(F.S.q ? [{ d: 'q', v: F.S.q, text: `“${F.S.q}”` }] : []),
    ];
    F.activeCount = () => chipsList().length;
    F.describe = () => chipsList().map(c => c.text).join(' · ');
    F.clear = () => { F.S = blank(); U.q = {}; F.write(); F.render(); o.onChange && o.onChange(); };
    F.set = patch => { Object.assign(F.S, patch); for (const d of hide()) F.S[d] = FD[d].multi ? [] : ''; F.write(); F.render(); o.onChange && o.onChange(); };
    F.setExtra = patch => { Object.assign(F.extra, patch); F.write(); };
    // ----- UI -----
    const helpOf = d => (FD[d].helpSel && FD[d].helpSel[F.S[d]]) || FD[d].help;
    const opts = d => {
      const f = facet(d), q = (U.q[d] || '').toLowerCase(), multi = FD[d].multi, cur = sel(d), rows = [];
      if (!multi) rows.push(['', FD[d].all, total(d)]);
      FD[d].opts.filter(([k, l]) => l.toLowerCase().includes(q)).forEach(([k, l]) => rows.push([k, l, f.get(k) || 0]));
      return rows.map(([k, l, n]) => { const on = multi ? cur.includes(k) : F.S[d] === k, zero = n === 0 && !on;
        return `<label class="opt ${zero ? 'zero' : ''}"><input type="${multi ? 'checkbox' : 'radio'}" name="${d}-${U.sheet ? 's' : 'p'}" data-${multi ? 'cb' : 'rad'}="${d}" value="${k}" ${on ? 'checked' : ''} ${zero ? 'disabled' : ''}><span>${l}</span><b>${n}</b></label>`; }).join('') || '<div class="empty-q">Nothing matches your search.</div>';
    };
    const search = (d, s) => FD[d].multi ? `<input type="search" data-search="${d}" data-scope="${s}" placeholder="Search ${FD[d].noun}" value="${U.q[d] || ''}" aria-label="Search ${FD[d].noun}">` : '';
    const ddLabel = d => { const c = sel(d); return c.length ? `${label(d, c[0])}${c.length > 1 ? ` +${c.length - 1}` : ''}` : FD[d].all; };
    const field = d => {
      const D = FD[d], c = sel(d);
      if (D.multi) return `<div class="field"><button type="button" class="dd ${c.length ? 'set' : ''}" data-dd="${d}" aria-expanded="${U.open === d}" aria-haspopup="true" aria-label="${D.label}: ${ddLabel(d)}">${ddLabel(d)}</button>${U.open === d ? `<div class="pop" role="group" aria-label="${D.label}">${search(d, 'pop')}<div class="opts">${opts(d)}</div></div>` : ''}<small class="help">${helpOf(d)}</small></div>`;
      const f = facet(d);
      return `<div class="field"><select data-sel="${d}" class="${F.S[d] ? 'set' : ''}" aria-label="${D.label}"><option value="">${D.all} (${total(d)})</option>${D.opts.map(([k, l]) => { const n = f.get(k) || 0; return `<option value="${k}" ${F.S[d] === k ? 'selected' : ''} ${n === 0 && F.S[d] !== k ? 'disabled' : ''}>${l} (${n})</option>`; }).join('')}</select><small class="help">${helpOf(d)}</small></div>`;
    };
    let layer = null;
    F.render = () => {
      const N = F.rows().length, A = F.activeCount(), cs = chipsList(), vis = active();
      host.innerHTML = `<div class="mr-filters" style="--cols:${vis.length}" role="group" aria-label="Filters">${vis.map(field).join('')}</div>
        <div class="mr-fbtn"><button type="button" class="btn secondary" data-sheet-open ${A ? 'style="border-color:var(--accent-line);background:var(--soft);color:var(--accent-dark)"' : ''}>${o.fbLabel || 'Filters'}${A ? ` (${A})` : ''}</button></div>
        <div class="mr-sum"><span class="n"><b>${N}</b> ${N === 1 ? 'job' : 'jobs'}</span><div class="chips">${cs.map(c => `<span class="chip">${c.text}<button type="button" data-rm="${c.d}|${c.v}" aria-label="Remove ${c.text}">✕</button></span>`).join('') || '<span class="all">All IT jobs</span>'}${A ? '<button type="button" class="btn quiet sm" data-clear>Clear all</button>' : ''}</div></div>`;
      if (!layer) { layer = document.createElement('div'); document.body.appendChild(layer); layer.addEventListener('click', onClick); layer.addEventListener('change', onChange); layer.addEventListener('input', onInput); }
      layer.innerHTML = U.sheet ? `<div class="sheet mr-sheet"><div role="dialog" aria-label="${o.fbLabel || 'Filters'}"><header><b>${o.fbLabel || 'Filters'}${A ? ` (${A})` : ''}</b><button type="button" class="btn quiet sm" data-clear ${A ? '' : 'hidden'}>Clear all</button></header><div class="body">${vis.map(d => `<section><h4>${FD[d].label}</h4><small>${helpOf(d)}</small>${search(d, 'sheet')}<div class="opts">${opts(d)}</div></section>`).join('')}</div><footer><button type="button" class="btn primary" data-sheet-close>Show ${N} ${N === 1 ? 'job' : 'jobs'}</button></footer></div></div>` : '';
      if (U.focus) { const el = document.querySelector(`[data-search="${U.focus.d}"][data-scope="${U.focus.s}"]`); if (el) { el.focus(); el.setSelectionRange(U.focus.p, U.focus.p); } U.focus = null; }
    };
    function onClick(e) {
      const T = e.target.closest('[data-dd],[data-rm],[data-clear],[data-sheet-open],[data-sheet-close],.mr-sheet'); if (!T) return; const a = T.dataset;
      if ('dd' in a) { U.open = U.open === a.dd ? null : a.dd; F.render(); }
      else if (a.rm) { const [d, v] = a.rm.split('|'); F.set({ [d]: FD[d] && FD[d].multi ? F.S[d].filter(x => x !== v) : (d === 'from' ? '' : '') }); }
      else if ('clear' in a) F.clear();
      else if ('sheetOpen' in a) { U.sheet = true; F.render(); }
      else if ('sheetClose' in a || (T.classList.contains('mr-sheet') && e.target === T)) { U.sheet = false; F.render(); }
    }
    function onChange(e) { const t = e.target, a = t.dataset;
      if (a.cb) F.set({ [a.cb]: t.checked ? [...F.S[a.cb], t.value] : F.S[a.cb].filter(x => x !== t.value) });
      else if (a.rad) F.set({ [a.rad]: t.value }); else if (a.sel) F.set({ [a.sel]: t.value }); }
    function onInput(e) { const t = e.target; if (t.dataset.search) { U.q[t.dataset.search] = t.value; U.focus = { d: t.dataset.search, s: t.dataset.scope, p: t.selectionStart }; F.render(); } }
    host.addEventListener('click', onClick); host.addEventListener('change', onChange); host.addEventListener('input', onInput);
    document.addEventListener('click', e => { if (U.open && !e.target.closest('.field')) { U.open = null; F.render(); } }, true);
    addEventListener('keydown', e => { if (e.key === 'Escape' && (U.open || U.sheet)) { U.open = null; U.sheet = false; F.render(); } });
    addEventListener('hashchange', () => { F.read(); F.render(); o.onChange && o.onChange(); });
    F.read();
    return F;
  }
  return { create, FD };
})();
