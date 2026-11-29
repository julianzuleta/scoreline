// DEV TOOL — a layout audit you run in a real browser, at phone width. The Node smoke tests have no layout engine, so they can't see overflow or overlapping
// text; this finds both from the browser's own measurements.
//
//   1. Serve the app (python3 -m http.server 8080) and open  http://localhost:8080/?fixtures=demo#/overview  (or your real data).
//   2. Chrome/Edge: DevTools → Toggle device toolbar (⌘⇧M), pick e.g. "iPhone SE" (375) or set 360×740.   Firefox: ⌥⌘M (Responsive Design Mode).
//   3. Paste this whole file into the console, then run:
//        layoutAudit.run()          // the page you're on
//        layoutAudit.runAll()       // every page in turn (overview, teams, a club, matches, compare, players, grid, records, landing)
//      Open a match drawer (click a match) and run layoutAudit.run() again to check it, and open the date menu / ⌘K palette the same way.
//
// It reports, per page:
//   • "page scrolls sideways"      the document is wider than the screen
//   • "outside the screen"         something visible sticks out past the left/right edge and isn't inside a scroll box
//   • "spills out of its box"      a container with visible overflow whose content is wider than it is
//   • "text overlaps"              two pieces of text whose boxes overlap (stacked text)
// Each line gives a CSS-ish path so you can find the element; runAll() prints a summary table at the end.
(function (root) {
  'use strict';

  /** Horizontal distance by which `rect` sticks out of [0, vw] (0 = inside). */
  function overhang(rect, vw) {
    return Math.max(0, -rect.left, rect.right - vw);
  }

  /** Fraction of the smaller box that the two boxes share (0 = apart, 1 = one inside the other). */
  function overlapRatio(a, b) {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (w <= 0 || h <= 0) return 0;
    return (w * h) / Math.max(1, Math.min(a.width * a.height, b.width * b.height));
  }

  function path(el) {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && parts.length < 4; e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) { parts.unshift(`${s}#${e.id}`); break; }
      const cls = (typeof e.className === 'string' ? e.className : '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      if (cls) s += `.${cls}`;
      parts.unshift(s);
    }
    return parts.join(' > ');
  }

  const clipsX = (cs) => /(auto|scroll|hidden|clip)/.test(cs.overflowX);

  /** Is `el` inside an ancestor that clips or scrolls horizontally (so sticking out of the viewport there is fine)? */
  function insideClipper(el, vw) {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (clipsX(cs)) { const r = p.getBoundingClientRect(); if (overhang(r, vw) < 2) return p; }
    }
    return null;
  }

  function audit(doc = document) {
    const vw = doc.documentElement.clientWidth;
    const problems = [];
    const add = (kind, el, detail) => problems.push({ kind, where: path(el), detail });

    if (doc.documentElement.scrollWidth > vw + 1) problems.push({ kind: 'page scrolls sideways', where: 'html', detail: `${doc.documentElement.scrollWidth}px wide on a ${vw}px screen` });

    const els = [...doc.body.querySelectorAll('*')].filter((el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden]')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    for (const el of els) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const out = overhang(r, vw);
      if (out >= 2 && cs.position !== 'sticky' && !insideClipper(el, vw) && !['svg', 'path', 'g', 'circle', 'rect', 'canvas'].includes(el.tagName.toLowerCase())) {
        // report the outermost offender only: skip if the parent sticks out just as far
        const pr = el.parentElement?.getBoundingClientRect();
        if (!pr || overhang(pr, vw) < out - 1) add('outside the screen', el, `${Math.round(out)}px past the ${r.left < 0 ? 'left' : 'right'} edge (box ${Math.round(r.left)}→${Math.round(r.right)} of ${vw})`);
      }
      if (!clipsX(cs) && cs.display !== 'inline' && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
        add('spills out of its box', el, `content ${el.scrollWidth}px in a ${el.clientWidth}px box`);
      }
    }

    // stacked text: leaf elements that hold text, compared pairwise (sorted by top so the inner loop can stop early)
    const leaves = els.filter((el) => !el.children.length && el.textContent.trim() && getComputedStyle(el).position !== 'absolute')
      .map((el) => ({ el, r: el.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top);
    for (let i = 0; i < leaves.length; i++) {
      for (let j = i + 1; j < leaves.length && leaves[j].r.top < leaves[i].r.bottom; j++) {
        const a = leaves[i], b = leaves[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (overlapRatio(a.r, b.r) > 0.3) add('text overlaps', a.el, `“${a.el.textContent.trim().slice(0, 24)}” over “${b.el.textContent.trim().slice(0, 24)}” (${path(b.el)})`);
      }
    }
    return { width: vw, route: location.hash || '#/home', problems };
  }

  function print(res) {
    console.log(`%c${res.route} @ ${res.width}px — ${res.problems.length ? `${res.problems.length} problem(s)` : 'clean'}`, `font-weight:bold;color:${res.problems.length ? '#d03b3b' : '#0ca30c'}`);
    if (res.problems.length) console.table(res.problems.slice(0, 60));
    return res;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function runAll(routes) {
    const list = routes ?? ['#/home', '#/overview', '#/teams', '#/matches', '#/matches?view=cards', '#/compare', '#/players', '#/grid', '#/records'];
    const keep = location.hash;
    const summary = [];
    for (const h of list) {
      location.hash = h; await sleep(1800);
      const res = print(audit());
      summary.push({ route: h, problems: res.problems.length });
      if (h === '#/teams') { const a = document.querySelector('a.team-card'); if (a) { location.hash = new URL(a.href, location.href).hash; await sleep(1800); const r2 = print(audit()); summary.push({ route: location.hash, problems: r2.problems.length }); } }
    }
    location.hash = keep || '#/overview';
    console.table(summary);
    return summary;
  }

  const api = { audit, run: () => print(audit()), runAll, overhang, overlapRatio };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.layoutAudit = api;
})(typeof window !== 'undefined' ? window : globalThis);
