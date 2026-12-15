/* Shared app shell for the clickable prototype.
   Usage in every page:  <link rel="stylesheet" href="design-system.css">
                         <div id="app-shell"> ...page content... </div>
                         <script src="shell.js"></script>
   The page content is moved into <main class="main" id="main">. The active nav item comes from the file name
   (or <div id="app-shell" data-page="builder.html">). Under 760px the sidebar becomes a drawer. */
(function () {
  const ICON = {
    overview: 'M4 13h6V4H4zM14 20h6v-9h-6zM14 4v4h6V4zM4 20h6v-4H4z',
    builder: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    jobs: 'M9 6V4h6v2M3 7h18v12H3zM3 12h18',
    brief: 'M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h6',
    people: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
    bookmark: 'M6 3h12v18l-6-4.5L6 21z',
    review: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9',
    quality: 'M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6zM9 12l2 2 4-4',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2',
    signin: 'M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3',
  };
  const GROUPS = [
    ['Market', [['Overview', 'overview.html', 'overview'], ['Builder', 'builder.html', 'builder'], ['Jobs', 'jobs.html', 'jobs'], ['Brief', 'brief.html', 'brief']]],
    ['Team', [['People & policy', 'soon.html?p=policy', 'people'], ['Reports', 'reports.html', 'bookmark'], ['Review', 'soon.html?p=review', 'review']]],
    ['Data', [['Data quality', 'soon.html?p=quality', 'quality']]],
  ];
  const BOTTOM = [['Settings', 'settings.html', 'settings'], ['Sign in', 'signin.html', 'signin']];
  const svg = n => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;

  const CSS = `
  html,body{min-height:100%}
  .app{min-height:100vh;border-radius:0;overflow:visible}
  .app .shell{min-height:100vh}
  .app .side{position:sticky;top:0;height:100vh;overflow:auto;z-index:var(--z-side)}
  .app .main{max-width:1440px;width:100%;margin:0 auto}
  .app .brand a{display:grid;gap:var(--sp-1)}
  .app .nav:focus-visible{outline-offset:-2px}
  .app .topbar a{display:block}
  .app .topbar{position:sticky;top:0;z-index:var(--z-sticky)}
  .mr-drawer{position:fixed;inset:0;z-index:var(--z-modal);background:var(--scrim);display:none}
  .mr-drawer.open{display:flex}
.mr-drawer .side{display:flex;position:relative;width:272px;max-width:86%;height:100%;box-shadow:var(--shadow-3)}
  .mr-drawer .close{position:absolute;top:var(--sp-2);right:var(--sp-2);width:var(--h-touch);height:var(--h-touch);border:1px solid var(--line-strong);border-radius:var(--r-sm);background:var(--card);display:grid;place-items:center}
  .mr-drawer .nav{height:var(--h-touch)}
  .app .skip{position:absolute;left:var(--sp-2);top:-48px;z-index:99;background:var(--ink);color:#fff;padding:var(--sp-2) var(--sp-3);border-radius:var(--r-sm)}
  .app .skip:focus{top:var(--sp-2)}
  .app .tab{white-space:nowrap;flex:none}
  @container app (max-width:760px){.app .tabs{flex-wrap:nowrap;overflow-x:auto;margin-inline:calc(var(--sp-3)*-1);padding:0 var(--sp-3);scrollbar-width:none;gap:var(--sp-4)}.app .topbar{display:flex}.app .shell>.side-wrap .side{display:none}}
  `;

  function build() {
    const host = document.getElementById('app-shell');
    if (!host || host.dataset.built) return;
    host.dataset.built = '1';
    if (!document.querySelector('link[href$="design-system.css"]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'design-system.css'; document.head.appendChild(l);
    }
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const here = host.dataset.page || (location.pathname.split('/').pop() || 'overview.html');
    const link = ([label, href, icon]) => `<a class="nav" href="${href}" ${href === here ? 'aria-current="page"' : ''}>${svg(icon)}${label}</a>`;
    const sideHTML = `<div class="side"><div class="brand"><a href="overview.html" aria-label="Market Radar home"><img src="powercoders.svg" alt="Powercoders"><span>Market Radar</span></a></div>
      ${GROUPS.map(([g, items]) => `<div class="navgroup">${g}</div>${items.map(link).join('')}`).join('')}
      <div class="bottom">${BOTTOM.map(link).join('')}</div></div>`;
    const content = document.createDocumentFragment();
    while (host.firstChild) content.appendChild(host.firstChild);
    host.className = 'app';
    host.innerHTML = `<a class="skip" href="#main">Skip to content</a>
      <div class="shell"><div class="side-wrap" style="display:contents">${sideHTML}</div>
      <div><div class="topbar"><a href="overview.html" aria-label="Market Radar home"><img src="powercoders.svg" alt="Powercoders"></a>
        <button type="button" data-menu aria-label="Open the menu" aria-expanded="false" aria-controls="drawer"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg></button></div>
      <main class="main" id="main" tabindex="-1"></main></div></div>`;
    const drawer = document.createElement('div'); drawer.className = 'mr-drawer'; drawer.id = 'drawer'; drawer.setAttribute('role', 'dialog'); drawer.setAttribute('aria-modal', 'true'); drawer.setAttribute('aria-label', 'Menu');
    drawer.innerHTML = sideHTML + `<button type="button" class="close" data-close aria-label="Close the menu"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button>`;
    document.body.appendChild(drawer);
    host.querySelector('#main').appendChild(content);
    const btn = host.querySelector('[data-menu]');
    const set = open => { drawer.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); if (open) drawer.querySelector('.close').focus(); else btn.focus(); };
    btn.addEventListener('click', () => set(true));
    drawer.addEventListener('click', e => { if (e.target === drawer || e.target.closest('[data-close]')) set(false); });
    addEventListener('keydown', e => { if (e.key === 'Escape' && drawer.classList.contains('open')) set(false); });
    document.dispatchEvent(new CustomEvent('shell:ready'));
  }
  const el = document.getElementById('app-shell');
  if (el && (el.nextSibling || document.readyState !== 'loading')) build();
  else document.addEventListener('DOMContentLoaded', build);
})();
