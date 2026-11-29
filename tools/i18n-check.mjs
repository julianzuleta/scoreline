// DEV TOOL — i18n completeness check.
//
//   node tools/i18n-check.mjs                      # whole app
//   node tools/i18n-check.mjs js/views/overview.js js/views/records.js     # only these source files
//   node tools/i18n-check.mjs --strict             # also fail on unused / identical-to-English entries
//   node tools/i18n-check.mjs --list-dynamic       # show t(...) calls whose key isn't a plain literal
//
// It finds every t('…') / tn(n, '…', '…') key in the source and checks them against the Spanish dictionary:
//   ✗ missing         used in the code, absent from the dictionary
//   ✗ placeholders    {n} / {name} tokens differ between key and translation
//   ✗ conflict        the same key is translated differently in two dictionary files
//   ! identical       "translation" equals the English (fine for names/abbreviations, suspicious for sentences)
//   ! unused          in the dictionary but not found in the (scanned) code (may be used dynamically)
// Dynamic keys (t(variable)) can't be checked statically; run the Spanish smoke tests for those (they record misses at runtime).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const strict = args.includes('--strict');
const listDynamic = args.includes('--list-dynamic');
const only = args.filter((a) => !a.startsWith('--'));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!['i18n', 'node_modules'].includes(name)) walk(p, out); } else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}
const files = (only.length ? only.map((f) => join(root, f)) : walk(join(root, 'js'))).filter((f) => !f.includes('/js/i18n/'));

/* ── parse t(...) / tn(...) calls ── */
const QUOTES = new Set(["'", '"', '`']);
/** Read a string literal starting at i (a quote). Returns {end, value} or null if it contains ${…}. */
function readLiteral(src, i) {
  const q = src[i];
  let j = i + 1;
  while (j < src.length) {
    if (src[j] === '\\') { j += 2; continue; }
    if (q === '`' && src[j] === '$' && src[j + 1] === '{') return { end: j, value: null, dynamic: true };
    if (src[j] === q) break;
    j++;
  }
  const raw = src.slice(i, j + 1);
  let value;
  try { value = new Function(`return ${raw}`)(); } catch { return { end: j, value: null, dynamic: true }; }
  return { end: j + 1, value, dynamic: false };
}
const skipWs = (src, i) => { while (i < src.length && /\s/.test(src[i])) i++; return i; };
/** Skip one expression up to the next top-level comma or closing paren. */
function skipExpr(src, i) {
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (QUOTES.has(c)) { const lit = readLiteral(src, i); if (lit.dynamic && c === '`') { /* template with ${}: walk to its end */ let k = i + 1, d = 0; while (k < src.length) { if (src[k] === '\\') { k += 2; continue; } if (src[k] === '$' && src[k + 1] === '{') { d++; k += 2; continue; } if (src[k] === '}' && d) { d--; k++; continue; } if (src[k] === '`' && !d) break; k++; } i = k + 1; continue; } i = lit.end; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { if (!depth) return i; depth--; }
    else if (c === ',' && !depth) return i;
    i++;
  }
  return i;
}
const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;

const used = new Map(); // key -> [{file, line}]
const dynamic = [];
const addKey = (key, file, line) => { if (!used.has(key)) used.set(key, []); used.get(key).push({ file, line }); };

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  const rel = relative(root, file);
  const re = /(?<![\w.$#])(tn|t)\(/g;
  let m;
  while ((m = re.exec(src))) {
    const fn = m[1];
    let i = skipWs(src, m.index + m[0].length);
    const line = lineOf(src, m.index);
    const literalArg = (pos) => {
      pos = skipWs(src, pos);
      if (!QUOTES.has(src[pos])) return { ok: false, next: skipExpr(src, pos) };
      const lit = readLiteral(src, pos);
      const after = skipWs(src, lit.end);
      if (lit.dynamic || !(src[after] === ',' || src[after] === ')')) return { ok: false, next: skipExpr(src, pos) }; // concatenation or ${}
      return { ok: true, value: lit.value, next: after };
    };
    if (fn === 't') {
      const a = literalArg(i);
      if (a.ok) addKey(a.value, rel, line); else dynamic.push({ file: rel, line, text: src.slice(m.index, Math.min(src.length, m.index + 70)).split('\n')[0] });
    } else {
      const n = skipExpr(src, i); // the count
      if (src[n] !== ',') continue;
      const one = literalArg(n + 1);
      const two = one.ok && src[one.next] === ',' ? literalArg(one.next + 1) : { ok: false };
      if (one.ok) addKey(one.value, rel, line); else dynamic.push({ file: rel, line, text: src.slice(m.index, m.index + 70).split('\n')[0] });
      if (two.ok) addKey(two.value, rel, line); else if (one.ok) dynamic.push({ file: rel, line, text: `${src.slice(m.index, m.index + 60).split('\n')[0]} (2nd form)` });
    }
  }
}

// static HTML: data-i18n="…" and data-i18n-<aria-label|title|placeholder|content>="…" (only when checking the whole app or index.html)
if (!only.length || only.includes('index.html')) {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-(?:aria-label|title|placeholder|content))?="([^"]*)"/g)) addKey(m[1].replace(/&amp;/g, '&'), 'index.html', lineOf(html, m.index));
}

/* ── the dictionary ── */
const { default: dict, MODULES } = await import(pathToFileURL(join(root, 'js/i18n/es/index.js')).href);
const tokens = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((x) => x[1]).sort().join(',');

const errors = [], warnings = [];
for (const [key, where] of used) {
  const loc = `${where[0].file}:${where[0].line}`;
  if (!(key in dict)) { errors.push(`missing      ${JSON.stringify(key)}   (${loc})`); continue; }
  if (tokens(key) !== tokens(dict[key])) errors.push(`placeholders ${JSON.stringify(key)} → ${JSON.stringify(dict[key])}   (${loc})`);
}
// conflicts across dictionary files
const seen = new Map();
for (const [mod, entries] of Object.entries(MODULES)) {
  for (const [k, v] of Object.entries(entries)) {
    if (seen.has(k) && seen.get(k).v !== v) errors.push(`conflict     ${JSON.stringify(k)}: "${seen.get(k).v}" (${seen.get(k).mod}) vs "${v}" (${mod})`);
    else if (!seen.has(k)) seen.set(k, { v, mod });
  }
}
// suspicious entries
const DATA_KEY = /^position:/; // looked up by positionLabel() from ESPN's codes, so no t('…') call names them
const SAME_OK = /^(?:[^a-zA-Z]*|[A-Z0-9][A-Z0-9.+/ -]{0,6}|[A-ZÁÉÍÓÚ][\wÁÉÍÓÚáéíóúñ'’.]*(?: [A-Z][\w'’.]*){0,2}|\{[\w]+\}|.{1,3})$/; // numbers, abbreviations, one-to-three-word proper names
for (const [k, v] of Object.entries(dict)) {
  if (typeof v !== 'string' || !v.trim()) errors.push(`empty        ${JSON.stringify(k)}`);
  else if (v === k && !SAME_OK.test(k)) warnings.push(`identical    ${JSON.stringify(k)}`);
  if (only.length === 0 && !used.has(k) && !DATA_KEY.test(k)) warnings.push(`unused       ${JSON.stringify(k)}`);
}

console.log(`scanned ${files.length} file${files.length === 1 ? '' : 's'} · ${used.size} distinct keys · dictionary has ${Object.keys(dict).length} entries`);
if (listDynamic) { console.log(`\ndynamic keys (${dynamic.length}):`); for (const d of dynamic) console.log(`  ${d.file}:${d.line}  ${d.text}`); }
else if (dynamic.length) console.log(`${dynamic.length} t(...) call${dynamic.length === 1 ? '' : 's'} use a non-literal key (checked at runtime instead; see --list-dynamic)`);
const cap = (arr, n = args.includes('--all') ? Infinity : 60) => arr.slice(0, n).forEach((l) => console.log(`  ${l}`)) || (arr.length > n && console.log(`  … and ${arr.length - n} more`));
if (errors.length) { console.log(`\n✗ ${errors.length} problem${errors.length === 1 ? '' : 's'}:`); cap(errors); }
if (warnings.length) { console.log(`\n! ${warnings.length} warning${warnings.length === 1 ? '' : 's'}${strict ? '' : ' (not failing)'}:`); cap(warnings, args.includes('--all') ? Infinity : 25); }
const fail = errors.length > 0 || (strict && warnings.length > 0);
console.log(fail ? '\n✗ i18n check failed' : '\n✓ i18n check passed');
process.exit(fail ? 1 : 0);
