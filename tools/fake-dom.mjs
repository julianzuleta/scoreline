// DEV TOOL — a tiny fake DOM, just enough to execute the app's view code in Node.
// It is NOT a browser: no layout, no CSS, no painting. It exists so we can check that every view
// builds on realistic data without throwing, that charts/tables are wired, and that handlers run.

import { readFileSync } from 'node:fs';

export class FakeNode {
  constructor() { this.childNodes = []; this.parentNode = null; }
  get isConnected() { let n = this; while (n) { if (n === document.body || n === document.documentElement) return true; n = n.parentNode; } return false; }
  _adopt(x) {
    const node = x instanceof FakeNode ? x : new FakeText(String(x));
    node.parentNode?._detach(node);
    node.parentNode = this;
    return node;
  }
  _detach(n) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; }
  append(...kids) { for (const k of kids) this.childNodes.push(this._adopt(k)); }
  appendChild(k) { this.append(k); return k; }
  prepend(...kids) { this.childNodes.unshift(...kids.map((k) => this._adopt(k))); }
  replaceChildren(...kids) { this.childNodes.forEach((c) => { c.parentNode = null; }); this.childNodes = []; this.append(...kids); }
  remove() { this.parentNode?._detach(this); }
  replaceWith(n) { const p = this.parentNode; if (!p) return; const i = p.childNodes.indexOf(this); this.parentNode = null; p.childNodes[i] = p._adopt(n); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get firstElementChild() { return this.childNodes.find((c) => c instanceof FakeElement) ?? null; }
  get children() { return this.childNodes.filter((c) => c instanceof FakeElement); }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(v) { this.replaceChildren(String(v)); }
}
export class FakeText extends FakeNode {
  constructor(t) { super(); this.data = t; }
  get textContent() { return this.data; }
  set textContent(v) { this.data = String(v); }
}

function parseSimple(sel) {
  // tag#id.class[attr][attr=val]
  const re = /([#.]?[\w-]+)|\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]/g;
  const out = { tag: null, id: null, classes: [], attrs: [] };
  let m; let first = true;
  while ((m = re.exec(sel))) {
    if (m[1]) {
      if (m[1][0] === '#') out.id = m[1].slice(1);
      else if (m[1][0] === '.') out.classes.push(m[1].slice(1));
      else if (first) out.tag = m[1].toUpperCase();
    } else out.attrs.push([m[2], m[3]]);
    first = false;
  }
  return out;
}
function matchesSimple(el, p) {
  if (p.tag && el.tagName !== p.tag) return false;
  if (p.id && el.getAttribute('id') !== p.id) return false;
  const cls = (el.className || '').split(/\s+/);
  if (!p.classes.every((c) => cls.includes(c))) return false;
  return p.attrs.every(([k, v]) => (v === undefined ? el.hasAttribute(k) : el.getAttribute(k) === v));
}
function* walk(node) { for (const c of node.childNodes) { if (c instanceof FakeElement) { yield c; yield* walk(c); } } }
function queryAll(root, selector) {
  const results = new Set();
  for (const alt of selector.split(',').map((s) => s.trim()).filter(Boolean)) {
    const parts = alt.split(/\s+/).map(parseSimple);
    for (const el of walk(root)) {
      if (!matchesSimple(el, parts.at(-1))) continue;
      let ok = true, anc = el.parentNode;
      for (let i = parts.length - 2; i >= 0 && ok; i--) {
        while (anc && !(anc instanceof FakeElement && matchesSimple(anc, parts[i]))) anc = anc.parentNode;
        if (!anc) ok = false; else anc = anc.parentNode;
      }
      if (ok) results.add(el);
    }
  }
  return [...results];
}

export class FakeElement extends FakeNode {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this._attrs = new Map();
    this._listeners = new Map();
    this.style = { setProperty() {}, getPropertyValue() { return ''; } };
    this.dataset = {};
    this.hidden = false;
    this.clientWidth = 800; this.clientHeight = 320; this.scrollTop = 0; this.value = '';
    this.classList = {
      _el: this,
      toggle: (c, on) => { const s = new Set((this.className || '').split(/\s+/).filter(Boolean)); (on ?? !s.has(c)) ? s.add(c) : s.delete(c); this.className = [...s].join(' '); },
      add: (...c) => c.forEach((x) => this.classList.toggle(x, true)),
      remove: (...c) => c.forEach((x) => this.classList.toggle(x, false)),
      contains: (c) => (this.className || '').split(/\s+/).includes(c),
    };
    this.className = '';
  }
  setAttribute(k, v) { this._attrs.set(k, String(v)); if (k === 'class') this.className = String(v); if (k === 'hidden') this.hidden = true; }
  getAttribute(k) { return k === 'class' ? this.className : (this._attrs.get(k) ?? null); }
  removeAttribute(k) { this._attrs.delete(k); }
  hasAttribute(k) { return this._attrs.has(k) || (k === 'class' && !!this.className); }
  addEventListener(type, fn) { if (!this._listeners.has(type)) this._listeners.set(type, []); this._listeners.get(type).push(fn); }
  removeEventListener() {}
  dispatch(type, ev = {}) { for (const fn of this._listeners.get(type) ?? []) fn({ type, target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, key: ev.key, ...ev }); }
  click() { this.dispatch('click'); }
  querySelector(sel) { return queryAll(this, sel)[0] ?? null; }
  querySelectorAll(sel) { return queryAll(this, sel); }
  set innerHTML(v) { this._html = String(v); this.childNodes = []; }
  get innerHTML() { return this._html ?? this.textContent; }
  focus() {} blur() {} scrollIntoView() {} getBoundingClientRect() { return { x: 0, y: 0, width: 800, height: 320, top: 0, left: 0, right: 800, bottom: 320 }; }
}

const root = new FakeElement('html');
root.dataset.theme = 'dark';
const body = new FakeElement('body');
root.append(body);
// mount points the app expects
// The attributes (data-i18n*, aria-label, lang buttons) are read from the real index.html, so the shell markup is exercised too.
const shellTags = [...(readFileSync(new URL('../index.html', import.meta.url), 'utf8').split('<body>')[1] ?? '').matchAll(/<(\w+)((?:\s[^>]*)?)>([^<]*)/g)]
  .map(([, tag, attrs, text]) => ({ tag, text: text.trim(), attrs: [...attrs.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]) }));
const withAttrs = (el, attrs) => { for (const [k, v] of attrs) if (k !== 'class' && k !== 'id') el.setAttribute(k, v); return el; };
for (const id of ['view', 'scope-root', 'banner-root', 'drawer-root', 'palette-root', 'nav', 'brand-season', 'progress', 'refresh', 'theme', 'open-palette', 'kbd-hint', 'lang-toggle']) {
  const src = shellTags.find((t) => t.attrs.some(([k, v]) => k === 'id' && v === id));
  const el = new FakeElement('div'); el.setAttribute('id', id); body.append(el);
  if (src) { withAttrs(el, src.attrs); if (src.attrs.some(([k]) => k === 'data-i18n') && src.text) el.textContent = src.text; }
  if (id === 'progress') el.append(new FakeElement('i'));
  if (id === 'lang-toggle') {
    for (const b of shellTags.filter((x) => x.tag === 'button' && x.attrs.some(([k]) => k === 'data-lang'))) {
      const btn = withAttrs(new FakeElement('button'), b.attrs); btn.append(b.text); el.append(btn);
    }
  }
}
// static text that has no id but is marked for translation (footer, the Search label…)
for (const t of shellTags.filter((x) => x.attrs.some(([k]) => k === 'data-i18n') && !x.attrs.some(([k]) => k === 'id'))) {
  const el = withAttrs(new FakeElement(t.tag), t.attrs); el.append(t.text); body.append(el);
}

const DARK = { '--font': 'Inter, system-ui, sans-serif', '--plane': '#0d0d0d', '--surface-1': '#1a1a19', '--surface-2': '#232321', '--surface-3': '#2c2c2a', '--text-1': '#f0efec', '--text-2': '#c3c2b7', '--text-3': '#898781', '--grid': '#2c2c2a', '--axis': '#383835', '--border': 'rgba(255,255,255,.09)', '--s1': '#3987e5', '--s2': '#d95926', '--s3': '#199e70', '--s4': '#c98500', '--s5': '#d55181', '--s6': '#008300', '--s7': '#9085e9', '--s8': '#e66767', '--seq-100': '#cde2fb', '--seq-250': '#86b6ef', '--seq-400': '#3987e5', '--seq-550': '#1c5cab', '--seq-700': '#0d366b', '--div-neg': '#e66767', '--div-mid': '#383835', '--div-pos': '#3987e5', '--good': '#0ca30c', '--warning': '#fab219', '--critical': '#d03b3b' };

export function installFakeDom({ search = '?fixtures=demo', hash = '#/overview' } = {}) {
  const g = globalThis;
  const def = (name, value) => Object.defineProperty(g, name, { value, writable: true, configurable: true });
  def('Node', FakeNode); def('Element', FakeElement); def('HTMLElement', FakeElement);
  const document = {
    documentElement: root, body, readyState: 'complete', visibilityState: 'visible',
    createElement: (t) => new FakeElement(t),
    createTextNode: (t) => new FakeText(t),
    getElementById: (id) => queryAll(root, `#${id}`)[0] ?? null,
    querySelector: (s) => queryAll(root, s)[0] ?? null,
    querySelectorAll: (s) => queryAll(root, s),
    addEventListener() {}, removeEventListener() {},
    head: new FakeElement('head'),
  };
  def('document', document);
  def('window', g);
  const store = new Map();
  def('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) });
  def('matchMedia', () => ({ matches: false, addEventListener() {}, addListener() {} }));
  def('getComputedStyle', () => ({ getPropertyValue: (n) => DARK[n] ?? '' }));
  def('ResizeObserver', class { constructor(cb) { this.cb = cb; } observe(el) { queueMicrotask(() => this.cb([{ target: el }])); } disconnect() {} unobserve() {} });
  def('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} });
  def('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  // Like a browser: assigning location.hash fires `hashchange` (asynchronously); history.replaceState changes it silently.
  let currentHash = hash;
  const loc = { search, hostname: '', pathname: '/', protocol: 'file:', get href() { return `file:///index.html${this.search}${currentHash}`; } };
  Object.defineProperty(loc, 'hash', {
    enumerable: true,
    get: () => currentHash,
    set: (v) => { const next = v === '' || String(v).startsWith('#') ? String(v) : `#${v}`; if (next === currentHash) return; currentHash = next; setTimeout(() => g.dispatchEvent(new g.HashChangeEvent('hashchange')), 0); },
  });
  def('location', loc);
  def('history', {
    replaceState: (_s, _t, url) => {
      const m = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(String(url));
      if (m) { loc.search = m[2] ?? ''; currentHash = m[3] ?? ''; }
    },
    pushState() {},
  });
  def('navigator', { platform: 'MacIntel', userAgent: 'node-smoke', language: 'en-GB' });
  def('Event', class { constructor(type) { this.type = type; } });
  def('HashChangeEvent', g.Event);
  def('scrollTo', () => {});
  const listeners = new Map();
  def('addEventListener', (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); });
  def('removeEventListener', () => {});
  def('dispatchEvent', (e) => { (listeners.get(e.type) ?? []).forEach((fn) => fn(e)); return true; });
  def('setTheme', (t) => { root.dataset.theme = t; });
  return { document, root, body, queryAll };
}
