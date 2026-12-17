// Notes & code snippets (list + reader), class funds ledger and activity log.
import { S, h, api, act, save, button, iconButton, kebab, icon, empty, chip, confirmBox, fmtDate, download } from './ui.js';
import { open, byId, copyText } from './records.js';
import { live } from './views.js';
import { fundsPanel, peso, signed } from './dashboard.js';
import { csv } from './xlsx.js';
import { today } from './logic.js';

const inline = text => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map(p => p.startsWith('**') && p.length > 4 ? h('b', null, p.slice(2, -2)) : p.startsWith('`') && p.length > 2 ? h('code', null, p.slice(1, -1)) : p);
/** Small, safe Markdown subset: headings, bullets, bold, inline code and fenced code. Text is never parsed as HTML. */
export function markdown(src) {
  const root = h('div', { class: 'md' });
  let list = null, code = null;
  for (const line of src.split('\n')) {
    if (line.startsWith('```')) { if (code) { root.append(h('pre', null, code.join('\n'))); code = null; } else code = []; list = null; continue; }
    if (code) { code.push(line); continue; }
    const head = line.match(/^(#{1,3})\s+(.*)/), item = line.match(/^\s*[-*]\s+(.*)/);
    if (item) { if (!list) root.append(list = h('ul')); list.append(h('li', null, inline(item[1]))); continue; }
    list = null;
    if (head) root.append(h(`h${head[1].length + 1}`, null, inline(head[2])));
    else if (line.trim()) root.append(h('p', null, inline(line)));
  }
  if (code) root.append(h('pre', null, code.join('\n')));
  return root;
}

const view = { id: null, q: '', kind: '' };
export function showNote(id) { view.id = id; view.q = view.kind = ''; }
export function notesPage() {
  const list = h('div', { class: 'note-list' }), reader = h('article', { class: 'card reader' });
  const drawReader = () => {
    const n = byId('notes', view.id);
    if (!n) return reader.replaceChildren(empty('Select a note, or create one.'));
    const del = async () => { if (await confirmBox(`Delete "${n.title}"?`)) await act(() => api('DELETE', `notes/${n.id}`), 'Deleted'); };
    reader.replaceChildren(
      h('div', { class: 'card-head' }, h('small', null, `Notes › ${n.title}`), h('div', { class: 'row' },
        iconButton('favorites', 'Favorite', () => save('notes', n.id, { favorite: !n.favorite }), n.favorite ? 'starred' : ''),
        iconButton('copy', 'Copy content', () => copyText(n.body || '')), button('Edit', () => open('notes', n), 'small'),
        kebab([['Duplicate', () => save('notes', null, { ...n, title: `${n.title} (copy)` }, 'Duplicated')], [n.archived ? 'Unarchive' : 'Archive', () => save('notes', n.id, { archived: !n.archived })], ['Delete note', del, true]]))),
      h('h1', null, n.title),
      h('div', { class: 'meta' }, ...[['Created', new Date(n.created_at).toLocaleString()], ['Modified', new Date(n.updated_at).toLocaleString()], ['Type', [n.kind, n.language].filter(Boolean).join(' · ')], ['Subject', n.subject], ['Tags', n.tags]]
        .filter(x => x[1]).flatMap(([k, v]) => [h('span', null, k), h('b', null, v)])),
      n.kind === 'Code snippet' ? h('pre', null, n.body || '') : markdown(n.body || ''));
  };
  const drawList = () => {
    const notes = S.data.notes.filter(n => (view.kind === 'archived' ? n.archived : !n.archived && (!view.kind || n.kind === view.kind))
      && `${n.title} ${n.body} ${n.tags} ${n.subject} ${n.language}`.toLowerCase().includes(view.q.toLowerCase()))
      .sort((a, b) => b.favorite - a.favorite || b.updated_at.localeCompare(a.updated_at));
    if (!notes.some(n => n.id === view.id)) view.id = notes[0]?.id ?? null;
    list.replaceChildren(...(notes.length ? notes.map(n => h('button', { type: 'button', class: `nitem${n.id === view.id ? ' on' : ''}`, onclick: () => { view.id = n.id; drawList(); } },
      h('b', null, n.title, n.favorite ? ' ★' : ''), h('span', null, (n.body || '').replace(/[#*`]/g, '').slice(0, 60)), h('small', null, [fmtDate(n.updated_at), n.subject || n.kind].join(' · ')))) : [empty('No notes here.')]));
    drawReader();
  };
  drawList();
  return h('div', { class: 'notes' }, h('div', { class: 'notes-side' },
    h('h1', null, 'Notes'), h('p', { class: 'sub' }, 'Lecture notes and code snippets.'),
    h('div', { class: 'row' }, h('input', { type: 'search', placeholder: 'Search notes', 'aria-label': 'Search notes', value: view.q, oninput: e => { view.q = e.target.value; drawList(); } }), iconButton('plus', 'New note', () => open('notes'), 'primary')),
    h('select', { value: view.kind, 'aria-label': 'Filter notes', onchange: e => { view.kind = e.target.value; drawList(); } },
      [['', 'All notes'], ['Note', 'Notes only'], ['Code snippet', 'Code snippets'], ['archived', 'Archived']].map(([v, t]) => h('option', { value: v }, t))), list), reader);
}

export function fundsPage() {
  const funds = live('funds').sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const exportCsv = () => download('class-funds.csv', csv([['Date', 'Source', 'Type', 'Category', 'Person', 'Amount', 'Notes'],
    ...funds.map(f => [f.date, f.title, f.type, f.category || '', f.person || '', signed(f), f.notes || ''])]), 'text/csv');
  return [h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Class Funds'), h('p', { class: 'sub' }, 'Collections and expenses, with a running balance.')),
    h('div', { class: 'actions' }, button('Export CSV', exportCsv), button('+ Add entry', () => open('funds', { date: today() }), 'primary'))),
    fundsPanel(12, 1100),
    h('div', { class: 'card table' }, h('div', { class: 'tr th funds-cols' }, ['Date', 'Source', 'Remarks', 'Category', 'Amount'].map(t => h('span', null, t))),
      funds.length ? funds.map(f => h('button', { type: 'button', class: 'tr funds-cols', onclick: () => open('funds', f) },
        h('span', { class: 'muted' }, f.date), h('b', null, f.title), h('span', { class: 'muted clip' }, f.notes || f.person || ''), h('span', null, chip(f.category, 'neutral')),
        h('b', { class: f.type === 'Expense' ? 'red' : 'green' }, `${f.type === 'Expense' ? '−' : '+'} ${peso(f.amount)}`))) : empty('No entries yet.'))];
}

const NOUN = { tasks: 'Task', projects: 'Project', responsibilities: 'Duty', events: 'Event', announcements: 'Announcement', concerns: 'Concern', meetings: 'Meeting', documents: 'Document', subjects: 'Class', notes: 'Note', funds: 'Fund entry', submissions: 'Submission list', vault: 'Vault' };
export function activityPage() {
  const rows = [...S.data.activity].reverse().slice(0, 200);
  return [h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Activity Log'), h('p', { class: 'sub' }, 'Recent changes. This stays on your computer.')),
    button('Clear log', async () => { if (await confirmBox('Clear the whole activity log?', 'Clear')) await act(() => api('DELETE', 'activity')); })),
    h('div', { class: 'card list' }, rows.length ? rows.map(a => h('div', { class: 'item' }, h('span', { class: 'badge-icon' }, icon(a.entity === 'responsibilities' ? 'duties' : a.entity === 'subjects' ? 'schedule' : a.entity === 'events' ? 'calendar' : a.entity)),
      h('span', { class: 'item-main' }, h('span', { class: 'item-title' }, `${NOUN[a.entity] || a.entity} ${a.action}`), h('span', { class: 'muted' }, a.title)), h('span', { class: 'date' }, new Date(a.at).toLocaleString()))) : empty('No activity yet.'))];
}
