// DEV TOOL — run the app's charts through the REAL Apache ECharts in Node (SVG server-side rendering).
// Must be imported AFTER installFakeDom() (ECharts' browser detection needs window/document to exist).
// Every setOption() is rendered to an SVG string, so invalid options throw / log here instead of in the
// browser. ECharts warnings/errors are captured as issues. Optionally writes each SVG to outDir.
//
// It validates option *structure and rendering*, not page layout: container size is faked (800 × card height).

import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

export function installRealEcharts(echartsPath, { outDir = null } = {}) {
  // package.json has "type":"module", so require() would load the UMD bundle as ESM (`this` undefined).
  // Evaluate it with a CommonJS-style wrapper instead.
  const req = createRequire(import.meta.url);
  const mod = { exports: {} };
  new Function('module', 'exports', 'require', readFileSync(echartsPath, 'utf8')).call(mod.exports, mod, mod.exports, req);
  const echarts = mod.exports;
  // No canvas in Node: make ECharts estimate text widths instead of calling document.createElement('canvas').
  // ECharts' own estimator mis-parses fractional sizes ("12.5px" → 5px), so supply a sane one (~Inter widths).
  echarts.setPlatformAPI({
    createCanvas: () => null,
    measureText(text, font) {
      const m = /([\d.]+)px/.exec(font || '');
      const size = m ? parseFloat(m[1]) : 12;
      const bold = /\b(bold|[6-9]00)\b/.test(font || '');
      return { width: String(text ?? '').length * size * (bold ? 0.6 : 0.55) };
    },
  });
  if (outDir) mkdirSync(outDir, { recursive: true });

  window.__charts = [];
  window.__chartIssues = [];
  let seq = 0;

  window.echarts = {
    version: echarts.version,
    init(el) {
      const size = () => ({ width: el.clientWidth || 800, height: el.clientHeight || 320 });
      const real = echarts.init(null, null, { renderer: 'svg', ssr: true, ...size() });
      const title = el.getAttribute('aria-label') || '(untitled)';
      return {
        setOption(opt, o) {
          const issues = [];
          const keep = { warn: console.warn, error: console.error, log: console.log };
          const sink = (...a) => issues.push(a.map((x) => (typeof x === 'string' ? x : x?.message ?? String(x))).join(' ').slice(0, 220));
          console.warn = sink; console.error = sink; console.log = sink;
          let svg = '';
          try {
            real.setOption(opt, o);
            svg = real.renderToSVGString();
            if (!svg || svg.length < 200) issues.push('rendered an empty SVG');
          } catch (e) { issues.push(`threw: ${e.message}`); } finally { Object.assign(console, keep); }
          if (outDir && svg) writeFileSync(join(outDir, `${String(++seq).padStart(2, '0')}-${slug(title.split('.')[0])}.svg`), svg);
          window.__charts.push({ title, series: (opt.series || []).map((s) => ({ type: s.type, n: Array.isArray(s.data) ? s.data.length : null })), svgBytes: svg.length });
          if (issues.length) window.__chartIssues.push({ title, issues: issues.slice(0, 5) });
        },
        getOption: () => real.getOption(),
        resize() { real.resize(size()); },
        dispose() { try { real.dispose(); } catch { /* ignore */ } },
        on() {}, off() {}, dispatchAction() {}, isDisposed: () => false,
        getZr: () => real.getZr(),
      };
    },
  };
  return echarts.version;
}
