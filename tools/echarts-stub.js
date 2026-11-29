// DEV-ONLY stand-in for ECharts so the app's chart-option builders can be exercised
// without network access. It does NOT draw anything: it records every setOption() call
// into window.__charts and flags NaN/Infinity or missing series in window.__chartIssues.
// It cannot prove that real ECharts accepts an option — only that building one doesn't throw.
(function () {
  window.__charts = [];
  window.__chartIssues = [];
  window.__echartsStub = true;

  function walk(v, path, issues) {
    if (typeof v === 'number') { if (!Number.isFinite(v)) issues.push(`${path} = ${v}`); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => { if (i < 400) walk(x, `${path}[${i}]`, issues); }); return; }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) { if (k === 'e' || k === 'raw') continue; walk(v[k], `${path}.${k}`, issues); }
  }

  function strings(v, out, depth = 0) {
    if (depth > 12) return out;
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.slice(0, 200).forEach((x) => strings(x, out, depth + 1));
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) if (k !== 'e' && k !== 'raw') strings(v[k], out, depth + 1);
    return out;
  }
  window.__chartStrings = [];

  function report() {
    let el = document.getElementById('__chart-report');
    if (!el) { el = document.createElement('script'); el.type = 'application/json'; el.id = '__chart-report'; document.body.appendChild(el); }
    el.textContent = JSON.stringify({ charts: window.__charts, issues: window.__chartIssues });
  }

  window.echarts = {
    version: 'stub',
    init(el) {
      let current = null;
      const chart = {
        setOption(opt) {
          current = opt;
          const title = el.getAttribute('aria-label') || '(untitled)';
          const issues = [];
          walk(opt, 'option', issues);
          window.__chartStrings.push(...strings({ s: opt.series, x: opt.xAxis, y: opt.yAxis, l: opt.legend, r: opt.radar, v: opt.visualMap, t: opt.title }, []));
          if (!opt || !Array.isArray(opt.series) || !opt.series.length) issues.push('no series');
          window.__charts.push({ title, series: (opt.series || []).map((s) => ({ type: s.type, n: Array.isArray(s.data) ? s.data.length : null })) });
          if (issues.length) window.__chartIssues.push({ title, issues: issues.slice(0, 5) });
          report();
          // run tooltip formatters with dummy params so template bugs surface
          try {
            const f = opt.tooltip && opt.tooltip.formatter;
            if (typeof f === 'function' && Array.isArray(opt.series)) {
              const s0 = opt.series.find((s) => s.data && s.data.length);
              if (s0) {
                const d = s0.data[0];
                const p = { seriesName: s0.name, name: s0.name, data: d, value: d && d.value !== undefined ? d.value : d, dataIndex: 0, axisValue: 0, color: '#000', marker: '' };
                f(opt.tooltip.trigger === 'axis' ? [p] : p);
              }
            }
          } catch (e) { window.__chartIssues.push({ title, issues: [`tooltip.formatter threw: ${e.message}`] }); report(); }
        },
        getOption() { return current; },
        resize() {}, dispose() {}, on() {}, off() {}, dispatchAction() {}, isDisposed() { return false; },
        getZr() { return { on() {}, off() {} }; },
      };
      return chart;
    },
  };
})();
