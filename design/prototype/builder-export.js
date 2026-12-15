/* Chart downloads for builder.html: PNG, SVG and CSV, all built from the same data model (R) as the on-screen chart.
   No libraries, no network: the SVG is generated as text, the PNG is that SVG drawn onto a canvas. */
(function () {
  const W = 1600, PAD = 48, IN = W - PAD * 2, FONT = "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif";
  const INK = '#101828', MUTED = '#475467', FAINT = '#667085', LINE = '#eaecf0', TRK = '#f2f4f7';
  const RAMP = ['#eef0f3', '#f6d3db', '#e8a0b1', '#cf6683', '#a8304f', '#771733'];
  const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cut = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const T = (tx, px, py, o = {}) => `<text x="${px}" y="${py}" font-size="${o.size || 20}" fill="${o.fill || INK}" font-weight="${o.weight || 400}" text-anchor="${o.anchor || 'start'}">${x(tx)}</text>`;
  const wrap = (s, max) => { const out = []; let cur = ''; String(s).split(' ').forEach(w => { if ((cur + ' ' + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }); if (cur) out.push(cur); return out; };
  const showFmt = (v, show) => fmt(v, show);
  const col = (s, sp, v) => sp.show === 'change' && v !== null ? (v >= 0 ? '#067647' : '#b42318') : s.color;

  // one horizontal track with a bar (also handles negative values for "change")
  function track(px, py, w, v, lo, hi, color) {
    let g = `<rect x="${px}" y="${py}" width="${w}" height="18" rx="4" fill="${TRK}"/>`;
    if (v === null) return g;
    const span = (hi - lo) || 1, z = -lo / span * w, a = Math.min(z, (v - lo) / span * w), bw = Math.max(Math.abs(v) / span * w, 2);
    if (lo < 0) g += `<rect x="${px + z}" y="${py - 3}" width="1.5" height="24" fill="#cdd2d9"/>`;
    return g + `<rect x="${px + a}" y="${py}" width="${bw}" height="18" rx="4" fill="${color}"/>`;
  }
  function bars(R, x0, y0, w, cap) {
    const sp = R.sp, [lo, hi] = ranges(R), G = R.groups.slice(0, cap), LB = 330, VW = 110, tx = x0 + LB, tw = w - LB - VW;
    let y = y0, s = '';
    if (!R.split) G.forEach(r => { s += T(cut(r.label, 30), x0, y + 27, { weight: 600 }) + track(tx, y + 11, tw, r.vals[0], lo, hi, col(R.series[0], sp, r.vals[0])) + T(showFmt(r.vals[0], sp.show), x0 + w, y + 27, { anchor: 'end', weight: 600 }) + `<rect x="${x0}" y="${y + 39}" width="${w}" height="1" fill="${LINE}"/>`; y += 40; });
    else G.forEach(r => { s += T(cut(r.label, 60), x0, y + 24, { size: 22, weight: 700 }); y += 36;
      R.series.forEach((se, i) => { s += `<rect x="${x0}" y="${y + 9}" width="14" height="14" rx="3" fill="${se.color}"/>` + T(cut(se.label, 26), x0 + 24, y + 22, { size: 18 }) + track(tx, y + 7, tw, r.vals[i], lo, hi, col(se, sp, r.vals[i])) + T(showFmt(r.vals[i], sp.show), x0 + w, y + 22, { anchor: 'end', size: 18, weight: 600 }); y += 30; });
      s += `<rect x="${x0}" y="${y + 8}" width="${w}" height="1" fill="${LINE}"/>`; y += 24; });
    return { svg: s, h: y - y0 };
  }
  function stack(R, x0, y0, w, cap) {
    const sp = R.sp, G = R.groups.slice(0, cap), mx = Math.max(...G.map(sumOf), 1), LB = 330, VW = 110, tx = x0 + LB, tw = w - LB - VW; let y = y0, s = '';
    G.forEach(r => { s += T(cut(r.label, 30), x0, y + 27, { weight: 600 }); let cx = tx; R.series.forEach((se, i) => { const v = r.vals[i]; if (v > 0) { const bw = v / mx * tw; s += `<rect x="${cx}" y="${y + 6}" width="${Math.max(bw, 1)}" height="28" fill="${se.color}"/>`; cx += bw; } });
      s += T(sp.show === 'count' ? r.jobs : '', x0 + w, y + 27, { anchor: 'end', weight: 600 }) + `<rect x="${x0}" y="${y + 39}" width="${w}" height="1" fill="${LINE}"/>`; y += 40; });
    return { svg: s, h: y - y0 };
  }
  function line(R, x0, y0, w) {
    const sp = R.sp, H = 520, L = 64, Rg = 24, Tp = 16, Bm = 44, vs = R.groups.flatMap(g => g.vals).filter(v => v !== null);
    const lo = Math.min(0, ...vs), hi = Math.max(1, ...vs) * 1.1, n = R.groups.length;
    const X = i => x0 + L + (n < 2 ? 0 : i * (w - L - Rg) / (n - 1)), Y = v => y0 + Tp + (hi - v) / ((hi - lo) || 1) * (H - Tp - Bm);
    let s = [lo, (lo + hi) / 2, hi].map(v => Math.round(v)).map(v => `<rect x="${x0 + L}" y="${Y(v)}" width="${w - L - Rg}" height="1" fill="${LINE}"/>` + T(sp.show === 'count' ? v : v + '%', x0 + L - 10, Y(v) + 6, { anchor: 'end', size: 18, fill: FAINT })).join('');
    if (lo < 0) s += `<rect x="${x0 + L}" y="${Y(0)}" width="${w - L - Rg}" height="1.5" fill="#cdd2d9"/>`;
    const lastFull = sp.by === 'month' && sp.show !== 'change' ? 5 : n;
    R.series.forEach((se, si) => { const c = R.split ? se.color : PAL[0]; let d = '', dd = '';
      R.groups.forEach((g, i) => { const v = g.vals[si]; if (v === null) return; if (i <= lastFull) d += (d && R.groups[i - 1] && R.groups[i - 1].vals[si] !== null && i - 1 <= lastFull ? 'L' : 'M') + X(i) + ',' + Y(v); });
      s += `<path d="${d}" fill="none" stroke="${c}" stroke-width="4" stroke-linejoin="round"/>`;
      if (lastFull < n - 1 && R.groups[lastFull + 1] && R.groups[lastFull + 1].vals[si] !== null && R.groups[lastFull].vals[si] !== null) s += `<path d="M${X(lastFull)},${Y(R.groups[lastFull].vals[si])}L${X(lastFull + 1)},${Y(R.groups[lastFull + 1].vals[si])}" fill="none" stroke="${c}" stroke-width="4" stroke-dasharray="6 8"/>`;
      R.groups.forEach((g, i) => { const v = g.vals[si]; if (v !== null) s += `<circle cx="${X(i)}" cy="${Y(v)}" r="7" fill="#fff" stroke="${c}" stroke-width="3"/>`; if (!R.split && v !== null) s += T(showFmt(v, sp.show), X(i), Y(v) - 16, { anchor: 'middle', size: 18, weight: 600 }); }); });
    s += R.groups.map((g, i) => T(g.short, X(i), y0 + H - 12, { anchor: 'middle', size: 18, fill: FAINT })).join('');
    return { svg: s, h: H };
  }
  function table(R, x0, y0, w, cap) {
    const sp = R.sp, G = R.groups.slice(0, cap), tcol = sp.show === 'count' && R.split, heads = ['#', AX[sp.by].label, ...R.series.map(se => R.split ? se.label : SHOW[sp.show][0]), ...(tcol ? ['Jobs'] : [])];
    const nv = heads.length - 2, c0 = 56, c1 = 340, cw = (w - c0 - c1) / Math.max(nv, 1), maxc = Math.max(8, Math.floor(cw / 10));
    const hl = heads.slice(2).map(h => wrap(h, maxc)), hh = Math.max(...hl.map(l => l.length), 1) * 22 + 20; let s = '', y = y0;
    s += T('#', x0, y + hh - 12, { size: 18, weight: 700, fill: FAINT }) + T(heads[1], x0 + c0, y + hh - 12, { size: 18, weight: 700, fill: FAINT });
    hl.forEach((ls, i) => ls.forEach((l, k) => { s += T(l, x0 + c0 + c1 + (i + 1) * cw - 8, y + hh - 12 - (ls.length - 1 - k) * 22, { size: 18, weight: 700, fill: FAINT, anchor: 'end' }); }));
    y += hh; s += `<rect x="${x0}" y="${y}" width="${w}" height="2" fill="${INK}"/>`;
    G.forEach((r, i) => { const vals = [...r.vals.map(v => showFmt(v, sp.show)), ...(tcol ? [String(r.jobs)] : [])];
      s += T(i + 1, x0, y + 27, { size: 18, fill: FAINT }) + T(cut(r.label, 30), x0 + c0, y + 27, { weight: 600 }) + vals.map((v, k) => T(v, x0 + c0 + c1 + (k + 1) * cw - 8, y + 27, { anchor: 'end' })).join('') + `<rect x="${x0}" y="${y + 39}" width="${w}" height="1" fill="${LINE}"/>`; y += 40; });
    return { svg: s, h: y - y0 };
  }
  function map(R, x0, y0, w) {
    const G = MR_GEO, mw = 800, k = mw / G.width, mh = G.height * k, counts = new Map(R.groups.map(g => [g.key, g.vals[0]])), N = MR.NAME, max = Math.max(1, ...counts.values());
    const step = n => n ? Math.min(5, Math.max(1, Math.ceil(5 * Math.sqrt(n / max)))) : 0;
    const big = [...G.cantons].sort((a, b) => b.area - a.area).slice(0, 14).map(c => c.code);
    let s = `<g transform="translate(${x0},${y0}) scale(${k})">` + G.cantons.map(c => `<path d="${c.d}" fill="${RAMP[step(counts.get(N[c.code]) || 0)]}" stroke="#fff" stroke-width="${1.2 / k}" stroke-linejoin="round"/>`).join('') + `<path d="${G.lakes}" fill="#fff" opacity=".9"/>`
      + G.cantons.filter(c => big.includes(c.code)).map(c => { const n = counts.get(N[c.code]) || 0, f = step(n) >= 4 ? '#fff' : INK; return `<text x="${c.x}" y="${c.y - 2}" font-size="${13}" font-weight="700" fill="${f}" text-anchor="middle">${c.code}</text><text x="${c.x}" y="${c.y + 12}" font-size="12" fill="${f}" text-anchor="middle">${n}</text>`; }).join('') + '</g>';
    const ly = y0 + mh + 28; s += T('Fewer', x0, ly + 4, { size: 17, fill: FAINT }) + [1, 2, 3, 4, 5].map(i => `<rect x="${x0 + 64 + (i - 1) * 40}" y="${ly - 12}" width="36" height="18" rx="3" fill="${RAMP[i]}"/>`).join('') + T('More jobs', x0 + 64 + 5 * 40 + 8, ly + 4, { size: 17, fill: FAINT });
    const b = bars(R, x0 + mw + 48, y0, w - mw - 48, 14);
    return { svg: s + b.svg, h: Math.max(mh + 48, b.h) };
  }

  function svgOf(M) {
    const R = M.R, sp = R.sp, CAP = { bar: R.split ? 12 : 30, stack: 30, table: 40, map: 14, line: 0 }[sp.type] || 30;
    let y = PAD, s = '';
    const ts = M.title.length > 64 ? 32 : 38;
    s += T(M.title, PAD, y + ts, { size: ts, weight: 700 }); y += ts + 18;
    wrap(M.sub, 120).slice(0, 3).forEach(l => { y += 30; s += T(l, PAD, y, { size: 22, fill: MUTED }); }); y += 28;
    if (R.split && sp.type !== 'table' && sp.type !== 'map') { // legend, wrapped
      let lx = PAD; y += 8;
      R.series.forEach(se => { const lw = 24 + se.label.length * 10.5 + 36; if (lx + lw > W - PAD) { lx = PAD; y += 32; } s += `<rect x="${lx}" y="${y - 14}" width="16" height="16" rx="4" fill="${se.color}"/>` + T(se.label, lx + 24, y, { size: 20 }); lx += lw; });
      y += 40;
    }
    let body;
    if (!R.N) body = { svg: T('No jobs match these filters.', PAD, y + 40, { size: 24, fill: MUTED }), h: 80 };
    else body = { bar: () => bars(R, PAD, y, IN, CAP), stack: () => stack(R, PAD, y, IN, CAP), line: () => line(R, PAD, y, IN), table: () => table(R, PAD, y, IN, CAP), map: () => map(R, PAD, y, IN) }[sp.type]();
    s += body.svg; y += body.h + 16;
    const hidden = R.groups.length > CAP && CAP ? R.groups.length - CAP : 0;
    const notes = [];
    if (hidden) notes.push(`Showing the first ${CAP} of ${R.groups.length}. Download the data (CSV) for all of them.`);
    if (R.multi) notes.push('A job can count under several values, so totals can add up to more than ' + R.N + '.');
    if (sp.type === 'line' && sp.by === 'month' && sp.show !== 'change') notes.push('December is still running, so its last part is dashed.');
    notes.forEach(n => { y += 26; s += T(n, PAD, y, { size: 18, fill: MUTED }); });
    y += 34; s += `<rect x="${PAD}" y="${y - 14}" width="${IN}" height="1" fill="${LINE}"/>`;
    M.src.forEach(l => { y += 26; s += T(l, PAD, y, { size: 18, fill: FAINT }); });
    const H = Math.ceil(y + PAD * 0.7);
    return { H, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${x(FONT)}"><title>${x(M.title)}</title><rect width="${W}" height="${H}" fill="#fff"/>${s}</svg>` };
  }

  // the model for any setup (the live chart or a saved one) from its parameter string
  function modelOf(q, name) {
    const P = new URLSearchParams(q), sp = specOf(k => P.get(k) || ''), R = build(sp, rowsOf(filtersOf(P)));
    const title = name || titleOf(sp), f = describeQ(P);
    const basis = sp.show === 'share' ? (sp.split ? `Percent of each ${AX[sp.by].lc}’s jobs.` : `Percent of ${R.N} jobs.`) : sp.show === 'change' ? (sp.by === 'month' || sp.split === 'month' ? 'Each month against the month before.' : 'Sep–Nov against Jun–Aug.') : '';
    const sub = [f ? `Narrowed to: ${f}.` : 'All IT jobs.', basis].filter(Boolean).join(' ');
    const src = [`Source: ${SOURCE.name} · updated ${SOURCE.asOf} · ${R.N} ${R.N === 1 ? 'job' : 'jobs'} · aggregate counts only`];
    if (sp.type === 'map') src.push('Map: Bundesamt für Statistik (BFS), GEOSTAT');
    return { R, title, sub, src, sp };
  }
  const slug = s => 'market-radar-' + s.toLowerCase().replace(/ü/g, 'u').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  function save(blob, file) { const l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = file; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 4000); }
  function csvOf(R) {
    const q = v => /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v, sp = R.sp;
    const head = [AX[sp.by].label, ...R.series.map(s => R.split ? s.label : SHOW[sp.show][0] + (sp.show === 'count' ? '' : ' (%)'))];
    return [head, ...R.groups.map(g => [g.label, ...g.vals.map(v => v === null ? '' : sp.show === 'count' ? v : Math.round(v * 10) / 10)])].map(r => r.map(c => q(String(c))).join(',')).join('\n');
  }
  // returns a promise of the file name
  function download(q, fmt, name) {
    const M = modelOf(q, name), file = slug(M.title);
    if (fmt === 'csv') { save(new Blob(['﻿' + csvOf(M.R)], { type: 'text/csv' }), file + '.csv'); return Promise.resolve(file + '.csv'); }
    const o = svgOf(M);
    if (fmt === 'svg') { save(new Blob([o.svg], { type: 'image/svg+xml' }), file + '.svg'); return Promise.resolve(file + '.svg'); }
    return new Promise((ok, no) => { const img = new Image(), url = URL.createObjectURL(new Blob([o.svg], { type: 'image/svg+xml' }));
      img.onload = () => { const c = document.createElement('canvas'); c.width = W; c.height = o.H; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, o.H); g.drawImage(img, 0, 0, W, o.H); URL.revokeObjectURL(url);
        c.toBlob(b => { if (!b) return no(new Error('png')); save(b, file + '.png'); ok(file + '.png'); }, 'image/png'); };
      img.onerror = () => { URL.revokeObjectURL(url); no(new Error('image')); }; img.src = url; });
  }
  window.BDX = { download, modelOf, svgOf, csvOf, W };
})();
