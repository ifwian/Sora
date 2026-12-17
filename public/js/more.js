import { DAYS, SCHEMA } from './schema.js';
import { isOverdue, isDone, projectProgress, today, addDays, weekStart, ymd } from './logic.js';
import { S, h, api, act, toast, button, chip, empty, bar, fmtDate, fmtTime, download, reload } from './ui.js';
import { open, header, uploadFiles, docLinks, byId } from './records.js';
import { live, bars, countBy, columns, doneDay } from './views.js';
import { xlsx, csv, parseCsv } from './xlsx.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const card = (title, ...body) => h('section', { class: 'card list' }, h('h2', null, title), body);

const docState = { folder: '', q: '', archived: false };
export function documentsPage() {
  const list = h('div', { class: 'card list' });
  const folders = S.data.categories.filter(c => c.scope === 'folder').map(c => c.name);
  const all = [...new Set([...folders, ...S.data.documents.map(d => d.folder)])];
  const redraw = () => {
    const q = docState.q.toLowerCase();
    const docs = S.data.documents.filter(d => !!d.archived === docState.archived && (!docState.folder || d.folder === docState.folder)
      && (!q || `${d.name} ${d.description} ${d.tags}`.toLowerCase().includes(q)));
    list.replaceChildren(...(docs.length ? docs.map(d => h('div', { class: 'item' },
      h('button', { type: 'button', class: 'item-main', onclick: () => open('documents', d) }, h('span', { class: 'item-title' }, d.name),
        h('span', { class: 'muted' }, [d.folder, `${d.size < 1048576 ? `${Math.ceil(d.size / 1024)} KB` : `${(d.size / 1048576).toFixed(1)} MB`}`, fmtDate(ymd(new Date(d.created_at))), d.description, d.tags && `#${d.tags}`].filter(Boolean).join(' · '))),
      docLinks(d))) : [empty('No documents here. Upload one above.')]));
  };
  redraw();
  const target = h('select', { value: docState.folder || folders[0], 'aria-label': 'Upload to folder' }, folders.map(f => h('option', { value: f }, f)));
  const tab = (name, label) => button(label, () => { docState.folder = name; reload(); }, docState.folder === name ? 'small on' : 'small');
  return [header('Documents'),
    h('div', { class: 'card toolbar' }, h('span', null, 'Upload to'), target,
      h('input', { type: 'file', multiple: true, 'aria-label': 'Choose files to upload', onchange: e => uploadFiles(e.target.files, { folder: target.value }) }),
      h('span', { class: 'muted' }, 'Up to 15 MB: PDF, images, Office, text, CSV, ZIP')),
    h('div', { class: 'toolbar' }, tab('', 'All'), all.map(f => tab(f, `${f} (${live('documents').filter(d => d.folder === f).length})`))),
    h('div', { class: 'toolbar' }, h('input', { type: 'search', placeholder: 'Search name, description or tag…', 'aria-label': 'Search documents', value: docState.q, oninput: e => { docState.q = e.target.value; redraw(); } }),
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: docState.archived, onchange: e => { docState.archived = e.target.checked; redraw(); } }), 'Archived')),
    list];
}

const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const scheduleRows = subjects => [['Subject', 'Instructor', 'Day', 'Start time', 'End time', 'Room'],
  ...subjects.flatMap(s => s.days.map(d => [s.subject, s.instructor || '', d, { time: s.start_time }, { time: s.end_time }, s.room || '']))
    .sort((a, b) => DAYS.indexOf(a[2]) - DAYS.indexOf(b[2]) || a[3].time.localeCompare(b[3].time))];

function timetable(subjects) {
  const days = DAYS.filter((d, i) => i < 5 || subjects.some(s => s.days.includes(d)));
  const first = Math.floor(Math.min(...subjects.map(s => mins(s.start_time))) / 60), last = Math.ceil(Math.max(...subjects.map(s => mins(s.end_time))) / 60);
  const PX = 56;
  return h('div', { class: 'card cal-scroll' }, h('div', { class: 'timetable', style: `grid-template-columns:64px repeat(${days.length},minmax(110px,1fr))` },
    h('div'), days.map(d => h('div', { class: 'dow' }, d.slice(0, 3))),
    h('div', { class: 'hours' }, Array.from({ length: last - first }, (_, i) => h('div', { style: `height:${PX}px` }, fmtTime(`${first + i}:00`)))),
    days.map(day => {
      // Overlapping classes are placed side by side.
      const list = subjects.filter(s => s.days.includes(day)).sort((a, b) => a.start_time.localeCompare(b.start_time));
      const ends = [], lane = list.map(s => { let i = ends.findIndex(e => e <= s.start_time); if (i < 0) i = ends.length; ends[i] = s.end_time; return i; });
      const n = ends.length || 1;
      return h('div', { class: 'daycol', style: `height:${(last - first) * PX}px` }, list.map((s, i) => h('button', {
        type: 'button', class: 'class', onclick: () => open('subjects', s),
        style: `top:${(mins(s.start_time) - first * 60) / 60 * PX}px;height:${(mins(s.end_time) - mins(s.start_time)) / 60 * PX - 2}px;left:${lane[i] / n * 100}%;width:${100 / n}%`,
      }, h('b', null, s.subject), h('span', null, `${fmtTime(s.start_time)} – ${fmtTime(s.end_time)}`), h('span', null, s.room || ''))));
    })));
}

export function schedulePage() {
  const subjects = live('subjects');
  const exportXlsx = () => {
    if (!subjects.length) return toast('Add a class first', true);
    download('class-schedule.xlsx', xlsx([{ name: 'Class Schedule', rows: scheduleRows(subjects), widths: [32, 24, 14, 13, 13, 16] }]), XLSX);
  };
  return [header('Class Schedule', button('Export Excel (.xlsx)', exportXlsx), button('+ Add class', () => open('subjects'), 'primary')),
    subjects.length ? [timetable(subjects), card('All classes', subjects.map(s => h('button', { type: 'button', class: 'item', onclick: () => open('subjects', s) },
      h('span', { class: 'item-main' }, h('span', { class: 'item-title' }, s.subject), h('span', { class: 'muted' }, [s.instructor, s.days.join(', '), s.room].filter(Boolean).join(' · '))),
      h('span', { class: 'date' }, `${fmtTime(s.start_time)} – ${fmtTime(s.end_time)}`))))]
      : h('div', { class: 'card' }, empty('No classes yet. Add your subjects to build the weekly timetable.'))];
}

const range = { from: addDays(today(), -29), to: today() };
export function reportsPage() {
  const tasks = live('tasks'), now = today();
  const completed = S.data.tasks.filter(t => t.status === 'Completed' && doneDay(t));
  const inRange = completed.filter(t => doneDay(t) >= range.from && doneDay(t) <= range.to).sort((a, b) => a.completed_at.localeCompare(b.completed_at));
  const pending = live('responsibilities').filter(r => !isDone(r));
  const overdue = tasks.filter(t => isOverdue(t));
  const days = [];
  for (let d = range.from; d <= range.to && days.length < 31; d = addDays(d, 1)) days.push(d);
  const projects = live('projects').map(p => [p, projectProgress(p, S.data.tasks)]);
  const table = [['Type', 'Title', 'Category', 'Priority', 'Status', 'Due', 'Completed'],
    ...inRange.map(t => ['Completed task', t.title, t.category || '', t.priority, t.status, t.due_date || '', doneDay(t)]),
    ...overdue.map(t => ['Overdue task', t.title, t.category || '', t.priority, t.status, t.due_date, '']),
    ...pending.map(r => ['Pending responsibility', r.title, r.category || '', r.priority, r.status, r.deadline || '', ''])];
  const projectRows = [['Project', 'Status', 'Done', 'Total', 'Percent'], ...projects.map(([p, x]) => [p.name, p.status, x.done, x.total, x.percent])];
  const stat = (label, v) => h('div', { class: 'stat' }, h('b', null, String(v)), h('span', null, label));
  const date = (key, label) => h('label', { class: 'inline' }, label, h('input', { type: 'date', value: range[key], onchange: e => { if (e.target.value) { range[key] = e.target.value; reload(); } } }));
  return [header('Reports',
    button('Export CSV', () => download(`report-${range.from}-to-${range.to}.csv`, csv(table), 'text/csv')),
    button('Export Excel', () => download(`report-${range.from}-to-${range.to}.xlsx`, xlsx([{ name: 'Work', rows: table, widths: [22, 40, 20, 10, 14, 12, 12] }, { name: 'Projects', rows: projectRows, widths: [34, 14, 8, 8, 9] }]), XLSX), 'primary')),
    h('div', { class: 'toolbar' }, date('from', 'From'), date('to', 'To'), range.from > range.to && h('span', { class: 'red' }, '“From” is after “To”.')),
    h('div', { class: 'stats' }, stat('Completed this week', completed.filter(t => doneDay(t) >= weekStart(now)).length), stat('Completed this month', completed.filter(t => doneDay(t).startsWith(now.slice(0, 7))).length),
      stat('Completed in range', inRange.length), stat('Overdue now', overdue.length), stat('Pending responsibilities', pending.length)),
    card('Daily completions', columns(days, S.data.tasks), h('p', { class: 'muted' }, `First ${days.length} day(s) of the selected range.`)),
    h('div', { class: 'grid two' },
      card('Weekly productivity (last 8 weeks)', bars(Array.from({ length: 8 }, (_, i) => { const s = addDays(weekStart(now), -7 * (7 - i)); return [fmtDate(s), completed.filter(t => doneDay(t) >= s && doneDay(t) <= addDays(s, 6)).length]; }))),
      card('Open workload by category', bars(countBy([...tasks.filter(t => !isDone(t)), ...pending], r => r.category))),
      card('Completed in range by category', bars(countBy(inRange, r => r.category))),
      card('Project progress', projects.length ? projects.map(([p, x]) => h('a', { class: 'item', href: `#/projects/${p.id}` }, h('span', { class: 'item-main' }, h('span', { class: 'item-title' }, p.name), bar(x.percent)), h('span', { class: 'date' }, `${x.percent}%`))) : empty('No projects yet.')))];
}

export function notificationsPage() {
  const all = [...S.data.notifications].reverse();
  const active = all.filter(n => !n.dismissed);
  const mark = (id, action) => act(() => api('POST', `notifications/${id}/${action}`));
  const line = (n, live_) => h('div', { class: `item${n.is_read ? ' read' : ''}` },
    h('a', { class: 'item-main', href: `#/${n.entity}/${n.entity_id}`, onclick: () => { if (!n.is_read) mark(n.id, 'read'); } }, h('span', { class: 'item-title' }, n.body), h('span', { class: 'muted' }, `${n.title} · ${new Date(n.created_at).toLocaleString()}`)),
    live_ && !n.is_read && button('Mark read', () => mark(n.id, 'read'), 'small ghost'), live_ && button('Dismiss', () => mark(n.id, 'dismiss'), 'small ghost'));
  return [header('Notifications', button('Mark all read', () => mark('all', 'read')), button('Dismiss all', () => mark('all', 'dismiss'))),
    card('Current', active.length ? active.map(n => line(n, true)) : empty('You are all caught up.')),
    card('History (dismissed)', all.some(n => n.dismissed) ? all.filter(n => n.dismissed).slice(0, 100).map(n => line(n, false)) : empty('Nothing here yet.')),
    h('p', { class: 'muted' }, 'Reminders are checked while the app is open. Nothing is sent when it is closed.')];
}

export async function importTasks(file) {
  const [head, ...rows] = parseCsv(await file.text());
  const keys = (head || []).map(k => k.trim().toLowerCase().replaceAll(' ', '_'));
  if (!keys.includes('title')) return toast('The CSV needs a "title" column', true);
  const allowed = SCHEMA.tasks.fields.filter(f => !['list', 'ref'].includes(f.type)).map(f => f.name);
  let ok = 0; const errors = [];
  for (const [i, r] of rows.entries()) {
    const body = Object.fromEntries(keys.map((k, j) => [k, r[j]]).filter(([k, v]) => allowed.includes(k) && v));
    try { await api('POST', 'tasks', body); ok++; } catch (e) { errors.push(`row ${i + 2}: ${e.message}`); }
  }
  await reload();
  toast(`Imported ${ok} task(s)${errors.length ? `. Skipped ${errors.length}, first: ${errors[0]}` : ''}`, errors.length > 0);
}
