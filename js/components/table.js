// Sortable / searchable / paginated table.
import { h } from '../ui.js';
import { t } from '../i18n.js';

/**
 * @param {object} o
 * @param {{key:string,label:string,title?:string,align?:'l'|'r'|'c',sort?:(row:any)=>any,cell?:(row:any,i:number)=>any,strong?:boolean,hideMobile?:boolean,defaultDir?:'asc'|'desc',width?:string}[]} o.columns
 * @param {any[]} o.rows
 * @param {string=} o.sort initial sort column key
 * @param {'asc'|'desc'=} o.dir
 * @param {((row:any,q:string)=>boolean)=} o.search  enables the search box
 * @param {number=} o.pageSize  0 = no pagination
 * @param {(row:any)=>void=} o.onRowClick
 * @param {(row:any)=>object=} o.rowAttrs
 * @param {number=} o.maxHeight
 * @param {any=} o.tools extra nodes placed beside the search box
 * @param {any=} o.foot footer node
 */
export function dataTable({ columns, rows, sort = null, dir = 'desc', search = null, pageSize = 0, onRowClick, rowAttrs, maxHeight, tools, foot, emptyText = t('No matching rows.') }) {
  let sortKey = sort;
  let sortDir = dir;
  let q = '';
  let shown = pageSize || Infinity;
  let data = rows;

  const root = h('div', { class: 'tbl-root' });
  const wrap = h('div', { class: 'tbl-wrap', style: maxHeight ? { maxHeight: `${maxHeight}px` } : undefined });
  const table = h('table', { class: 'tbl' });
  const thead = h('thead');
  const tbody = h('tbody');
  const more = h('div', { class: 'tbl-foot' });
  table.append(thead, tbody);
  wrap.append(table);

  const input = search
    ? h('input', { class: 'search', type: 'search', placeholder: t('Search…'), 'aria-label': t('Search table'), onInput: (e) => { q = e.target.value.trim().toLowerCase(); shown = pageSize || Infinity; paint(); } })
    : null;
  if (input || tools) root.append(h('div', { class: 'tbl-tools' }, input, tools));
  root.append(wrap, more);
  if (foot) root.append(foot);

  const cmp = (a, b) => {
    if (a === b) return 0;
    if (a === null || a === undefined) return 1; // blanks last
    if (b === null || b === undefined) return -1;
    return typeof a === 'string' ? a.localeCompare(b) : a - b;
  };

  function head() {
    thead.replaceChildren(h('tr', null, columns.map((c) => {
      const sortable = c.sort !== false;
      const active = sortKey === c.key;
      return h('th', {
        class: `${c.align === 'r' ? 'r' : c.align === 'c' ? 'c' : ''} ${sortable ? 'sortable' : ''} ${c.hideMobile ? 'hide-mobile' : ''}`.trim(),
        scope: 'col', title: c.title, style: c.width ? { width: c.width } : undefined,
        'aria-sort': active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined,
        tabindex: sortable ? 0 : undefined,
        onClick: sortable ? () => setSort(c) : undefined,
        onKeydown: sortable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSort(c); } } : undefined,
      }, c.label, sortable && h('span', { class: 'arrow', 'aria-hidden': 'true' }, active ? (sortDir === 'asc' ? '▲' : '▼') : '▼'));
    })));
  }

  function setSort(c) {
    if (sortKey === c.key) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    else { sortKey = c.key; sortDir = c.defaultDir ?? (c.align === 'r' ? 'desc' : 'asc'); }
    head(); paint();
  }

  function paint() {
    let list = data;
    if (q && search) list = list.filter((r) => search(r, q));
    const col = columns.find((c) => c.key === sortKey);
    if (col) {
      const val = col.sort ?? ((r) => r[col.key]);
      list = list.slice().sort((a, b) => (sortDir === 'asc' ? 1 : -1) * cmp(val(a), val(b)));
    }
    const visible = list.slice(0, shown);
    if (!visible.length) {
      tbody.replaceChildren(h('tr', null, h('td', { colspan: columns.length, class: 'empty' }, emptyText)));
    } else {
      tbody.replaceChildren(...visible.map((r, i) => h('tr', {
        class: onRowClick ? 'clickable' : '',
        tabindex: onRowClick ? 0 : undefined,
        onClick: onRowClick ? () => onRowClick(r) : undefined,
        onKeydown: onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(r); } : undefined,
        ...(rowAttrs?.(r) ?? {}),
      }, columns.map((c) => {
        const content = c.cell ? c.cell(r, i) : r[c.key];
        return h('td', { class: `${c.align === 'r' ? 'r' : c.align === 'c' ? 'c' : ''} ${c.strong ? 'strong' : ''} ${c.hideMobile ? 'hide-mobile' : ''}`.trim() }, content ?? '–');
      }))));
    }
    more.replaceChildren();
    more.hidden = !(pageSize && list.length > 0);
    if (pageSize && list.length) {
      more.append(h('span', null, t('Showing {shown} of {total}', { shown: Math.min(shown, list.length), total: list.length })));
      if (list.length > shown) more.append(h('button', { class: 'btn', type: 'button', onClick: () => { shown += pageSize; paint(); } }, t('Show more')));
    }
  }

  head(); paint();
  root.setRows = (r) => { data = r; paint(); };
  return root;
}
