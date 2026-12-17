import { SCHEMA } from './schema.js';
import { parseDate, today, addDays } from './logic.js';
import { ICONS } from './icons.js';

export const S = { data: null };
let onChange = () => {};
export const setOnChange = fn => { onChange = fn; };

/** Tiny DOM builder. Children are inserted as text, so user content is never parsed as HTML. */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
  if (tag === 'select' && attrs?.value !== undefined) el.value = attrs.value;
  return el;
}
const SVG = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  el.append(...kids);
  return el;
}
export function icon(name) {
  const el = svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' });
  el.innerHTML = ICONS[name]; // static markup from icons.js, never user data
  return el;
}
export const iconButton = (name, label, onclick, cls = '') => h('button', { type: 'button', class: `btn icon-btn ${cls}`, 'aria-label': label, title: label, onclick }, icon(name));
/** Three-dot menu. items: [label, handler, danger] */
export const kebab = items => h('details', { class: 'kebab' }, h('summary', { 'aria-label': 'More actions' }, icon('more')),
  h('div', null, items.filter(Boolean).map(([label, fn, danger]) => h('button', { type: 'button', class: danger ? 'red' : '', onclick: e => { e.target.closest('details').open = false; fn(); } }, label))));

export function toast(message, error) {
  const el = h('div', { class: `toast${error ? ' error' : ''}`, role: 'status' }, message);
  el.style.bottom = `${16 + document.querySelectorAll('.toast').length * 52}px`; // stack, don't overlap
  (document.querySelector('dialog[open]:last-of-type') || document.body).append(el);
  setTimeout(() => el.remove(), 4000);
}
export async function api(method, url, body, raw) {
  let res;
  try {
    res = await fetch(`/api/${url}`, { method, headers: { 'X-ClassRep': '1' }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  } catch { throw new Error('Cannot reach ClassRep OS. Is the server still running?'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}
export async function reload() { S.data = await api('GET', 'all'); onChange(); }
/** Run a change, refresh every view, report errors. Returns true on success. */
export async function act(fn, done) {
  try { await fn(); await reload(); if (done) toast(done); return true; }
  catch (e) { toast(e.message, true); return false; }
}
export const save = (entity, id, body, done) => act(() => api(id ? 'PUT' : 'POST', id ? `${entity}/${id}` : entity, body), done);

export function fmtDate(s) {
  if (!s) return '';
  const day = s.slice(0, 10);
  if (day === today()) return 'Today';
  if (day === addDays(today(), 1)) return 'Tomorrow';
  const d = parseDate(day);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
}
export function fmtTime(t) {
  if (!t) return '';
  const [hh, mm] = t.split(':').map(Number);
  return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
}
export const chip = (text, tone) => text ? h('span', { class: `chip ${tone || String(text).toLowerCase().replaceAll(' ', '-')}` }, text) : null;
export const empty = (text, action) => h('div', { class: 'empty' }, h('p', null, text), action);
export const button = (text, onclick, cls = '') => h('button', { type: 'button', class: `btn ${cls}`, onclick }, text);
export const bar = percent => h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': percent, 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${percent}%` }));

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function modal(title, content, wide) {
  const d = h('dialog', { class: wide ? 'wide' : '' },
    h('header', null, h('h2', null, title), h('button', { type: 'button', class: 'close', 'aria-label': 'Close', onclick: () => d.close() }, '×')), content);
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}
export function confirmBox(message, yes = 'Delete') {
  return new Promise(resolve => {
    let ok = false;
    const d = modal('Please confirm', h('div', null, h('p', null, message), h('footer', null,
      button('Cancel', () => d.close()), button(yes, () => { ok = true; d.close(); }, 'danger'))));
    d.addEventListener('close', () => resolve(ok));
  });
}

const categoriesOf = scope => S.data.categories.filter(c => c.scope === scope).map(c => c.name);

function listInput(fd, value, entity) {
  const rows = h('div', { class: 'list-rows' });
  const items = [];
  const add = item => {
    const o = { ...item };
    const bind = (key, attrs) => h('input', { ...attrs, value: o[key] ?? '', oninput: e => { o[key] = e.target.value; } });
    const row = h('div', { class: 'list-row' },
      entity !== 'meetings' && h('input', { type: 'checkbox', checked: !!o.done, 'aria-label': 'Done', onchange: e => { o.done = e.target.checked; } }),
      bind('text', { placeholder: entity === 'meetings' ? 'Action item' : 'Item', 'aria-label': 'Item text' }),
      entity === 'meetings' && bind('who', { placeholder: 'Assigned to', class: 'short', 'aria-label': 'Assigned to' }),
      !['tasks', 'submissions'].includes(entity) && bind('date', { type: 'date', class: 'short', 'aria-label': 'Date' }),
      h('button', { type: 'button', class: 'close', 'aria-label': 'Remove item', onclick: () => { items.splice(items.indexOf(o), 1); row.remove(); } }, '×'));
    items.push(o);
    rows.append(row);
    return row;
  };
  (value || []).forEach(add);
  return { el: h('div', null, rows, button('+ Add item', () => add({}).querySelector('input:not([type=checkbox])').focus(), 'small ghost')), read: () => items, add: text => add({ text }) };
}

function fieldInput(fd, value, entity) {
  if (fd.name === 'roster') {
    const list = listInput(fd, value, entity);
    const paste = h('textarea', { rows: 2, placeholder: 'Paste many names, one per line', 'aria-label': 'Paste names' });
    const add = () => { paste.value.split('\n').map(s => s.trim()).filter(Boolean).forEach(list.add); paste.value = ''; };
    return { el: h('div', null, list.el, paste, button('Add pasted names', add, 'small')), read: list.read };
  }
  if (fd.type === 'list') return listInput(fd, value, entity);
  if (fd.type === 'days') {
    const boxes = fd.name && ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
      .map(d => h('label', { class: 'day' }, h('input', { type: 'checkbox', value: d, checked: value?.includes(d) }), d.slice(0, 3)));
    return { el: h('div', { class: 'days' }, boxes), read: () => boxes.map(b => b.firstChild).filter(i => i.checked).map(i => i.getAttribute('value')) };
  }
  let el;
  const v = value ?? '';
  const opts = list => list.map(([val, text]) => h('option', { value: val }, text));
  if (fd.type === 'area') el = h('textarea', { rows: 3, value: v });
  else if (fd.type === 'select') el = h('select', { value: v || fd.default }, opts(fd.options.map(o => [o, o])));
  else if (fd.type === 'category') {
    const names = categoriesOf(fd.scope);
    if (v && !names.includes(v)) names.push(v);
    el = h('select', { value: v || (fd.required ? names[0] : '') }, opts([...(fd.required ? [] : [['', 'None']]), ...names.map(n => [n, n])]));
  } else if (fd.type === 'ref') {
    const rows = S.data[fd.ref].filter(r => !r.archived || r.id === value);
    el = h('select', { value: String(v) }, opts([['', 'None'], ...rows.map(r => [String(r.id), r.name ?? r.title])]));
  } else if (fd.type === 'code') el = h('textarea', { rows: 12, class: 'mono', value: v, spellcheck: 'false' });
  else if (fd.type === 'bool') {
    el = h('input', { type: 'checkbox', checked: !!value });
    return { el, read: () => el.checked };
  } else if (fd.type === 'money') el = h('input', { type: 'number', step: '0.01', min: '0.01', value: v });
  else el = h('input', { type: fd.type === 'datetime' ? 'datetime-local' : fd.type, value: v, min: fd.type === 'number' ? 0 : null });
  if (fd.required) el.required = true;
  return { el, read: () => el.value };
}

/** Create/edit dialog for any record type. `extra(record)` adds type-specific sections. */
export function editor(entity, record, extra) {
  const schema = SCHEMA[entity], isNew = !record?.id;
  const inputs = schema.fields.map(fd => ({ fd, ...fieldInput(fd, record?.[fd.name] ?? (isNew ? fd.default : null), entity) }));
  let d;
  const submit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(inputs.map(i => [i.fd.name, i.read()]));
    const btn = e.submitter; if (btn) btn.disabled = true; // prevents double submits
    if (await save(entity, record?.id, body, `Saved ${schema.one}`)) d.close();
    else if (btn) btn.disabled = false;
  };
  const archive = async () => { if (await save(entity, record.id, { archived: !record.archived }, record.archived ? 'Restored' : 'Archived')) d.close(); };
  const del = async () => {
    if (!await confirmBox(`Permanently delete this ${schema.one}? This cannot be undone.`)) return;
    if (await act(() => api('DELETE', `${entity}/${record.id}`), 'Deleted')) d.close();
  };
  const form = h('form', { onsubmit: submit },
    h('div', { class: 'fields' }, inputs.map(({ fd, el }) => h(['list', 'days'].includes(fd.type) ? 'div' : 'label',
      { class: ['area', 'code', 'list', 'days'].includes(fd.type) || fd.name === 'title' || fd.name === 'name' ? 'full' : '' },
      h('span', null, fd.label, fd.required ? ' *' : ''), el))),
    !isNew && extra?.(record, () => d.close()),
    h('footer', null,
      !isNew && button('Delete', del, 'danger ghost'), !isNew && button(record.archived ? 'Unarchive' : 'Archive', archive, 'ghost'),
      h('span', { class: 'spacer' }), button('Cancel', () => d.close(), 'wide-btn'), h('button', { type: 'submit', class: 'btn primary wide-btn' }, isNew ? 'Create' : 'Save')));
  d = modal(`${isNew ? 'New' : 'Edit'} ${schema.one}`, form, true);
  return d;
}
