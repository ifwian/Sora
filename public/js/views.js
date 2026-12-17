import { isOverdue, isDone, urgency, today, addDays, diffDays, calendarItems, projectProgress, ymd } from './logic.js';
import { S, h, save, api, act, button, iconButton, kebab, confirmBox, chip, empty, bar, fmtDate } from './ui.js';
import { open, row, listView, filters, header, newButton, byId, toggleDone } from './records.js';
import { calendar } from './calendar.js';

export const live = entity => S.data[entity].filter(r => !r.archived);
export const doneDay = r => r.completed_at && ymd(new Date(r.completed_at));
const openWork = () => [...live('tasks').map(r => ['tasks', r]), ...live('responsibilities').map(r => ['responsibilities', r])].filter(([, r]) => !isDone(r));
const rows = (list, text) => list.length ? list.map(([e, r]) => row(e, r)) : empty(text);
const card = (title, ...body) => h('section', { class: 'card list' }, h('h2', null, title), body);
export const bars = data => {
  const max = Math.max(1, ...data.map(d => d[1]));
  return data.length ? h('div', { class: 'hbars' }, data.map(([label, n]) => h('div', null, h('span', null, label), bar(Math.round(n / max * 100)), h('b', null, String(n))))) : empty('No data yet.');
};
export const countBy = (list, fn) => Object.entries(list.reduce((m, x) => { const k = fn(x) || 'Uncategorised'; m[k] = (m[k] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
export function columns(days, tasks) {
  const data = days.map(d => [d, tasks.filter(t => doneDay(t) === d).length]);
  const max = Math.max(1, ...data.map(d => d[1]));
  return h('div', { class: 'cols' }, data.map(([d, n]) => h('div', { title: `${d}: ${n} completed` }, h('b', null, n ? String(n) : ''), h('i', { style: `height:${n / max * 80}px` }),
    h('span', null, days.length <= 7 ? new Date(`${d}T00:00`).toLocaleDateString(undefined, { weekday: 'short' }) : String(Number(d.slice(8)))))));
}

export function scheduleFor(date) {
  const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(`${date}T00:00`).getDay()];
  const classes = live('subjects').filter(s => s.days.includes(weekday)).map(s => ({ start: s.start_time, end: s.end_time, title: s.subject, sub: s.room, entity: 'subjects', record: s }));
  const events = calendarItems(S.data, date, date).filter(i => i.type === 'events' || i.type === 'meetings')
    .map(i => ({ start: i.start_time || byId(i.type, i.id).time || '', end: i.end_time, title: i.title, sub: i.location, entity: i.type, record: byId(i.type, i.id) }));
  return [...classes, ...events].sort((a, b) => a.start.localeCompare(b.start));
}

export function workload() {
  const now = today();
  const work = openWork().sort((a, b) => urgency(b[1]) - urgency(a[1]));
  const due = ([, r]) => r.due_date || r.deadline;
  const groups = [['Overdue', x => due(x) && due(x) < now], ['Due today', x => due(x) === now], ['Next 7 days', x => due(x) > now && diffDays(now, due(x)) <= 7],
    ['Later', x => due(x) && diffDays(now, due(x)) > 7], ['No deadline', x => !due(x)]];
  const active = work.filter(([, r]) => r.status !== 'Waiting');
  return [
    header('My Workload', newButton('tasks')),
    h('p', { class: 'muted' }, `${work.length} open item(s): ${work.filter(x => x[0] === 'tasks').length} tasks, ${work.filter(x => x[0] === 'responsibilities').length} responsibilities. Each group is ordered by deadline and priority.`),
    active.length > 0 && card('Start with these', active.slice(0, 3).map(([e, r]) => row(e, r))),
    groups.map(([title, test]) => { const list = active.filter(test); return list.length > 0 && card(`${title} (${list.length})`, rows(list)); }),
    card('Waiting on someone', rows(work.filter(([, r]) => r.status === 'Waiting'), 'Nothing is waiting.')),
    h('div', { class: 'grid two' }, card('By priority', bars(countBy(work, ([, r]) => r.priority))), card('By category', bars(countBy(work, ([, r]) => r.category)))),
  ];
}

function taskGroup(status, list) {
  const remove = async t => { if (await confirmBox(`Delete "${t.title}"?`)) await act(() => api('DELETE', `tasks/${t.id}`), 'Deleted'); };
  return h('details', { class: 'card group', open: true },
    h('summary', null, h('i', { class: `dot ${status.toLowerCase().replaceAll(' ', '-')}` }), status, h('span', { class: 'muted' }, String(list.length)),
      iconButton('plus', `Add ${status} task`, e => { e.preventDefault(); open('tasks', { status }); })),
    list.length ? [h('div', { class: 'tr th task-cols' }, ['', 'Task', 'Description', 'Due date', 'Priority', ''].map(t => h('span', null, t))),
      list.map(t => h('div', { class: `tr task-cols${isDone(t) ? ' done' : ''}` },
        h('input', { type: 'checkbox', class: 'check', checked: isDone(t), 'aria-label': `Complete ${t.title}`, onchange: () => toggleDone('tasks', t) }),
        h('button', { type: 'button', class: 'item-main', onclick: () => open('tasks', t) }, h('span', { class: 'item-title clip' }, t.title), isDone(t) && t.completed_at && h('small', null, `Completed ${fmtDate(ymd(new Date(t.completed_at)))}`)),
        h('span', { class: 'muted clip' }, t.description || ''), h('span', null, t.due_date ? h('span', { class: `chip${isOverdue(t) ? ' urgent' : ''}` }, fmtDate(t.due_date)) : null),
        h('span', null, h('span', { class: `prio ${t.priority.toLowerCase()}` }, t.priority)),
        kebab([['Edit', () => open('tasks', t)], ['Duplicate', () => save('tasks', null, { ...t, title: `${t.title} (copy)`, status: 'Not Started' }, 'Duplicated')], ['Archive', () => save('tasks', t.id, { archived: !t.archived })], ['Delete', () => remove(t), true]])))]
      : h('p', { class: 'empty' }, 'No tasks.'));
}
const taskState = { view: 'list' };
export function tasksPage() {
  const body = h('div');
  let apply;
  const redraw = () => {
    const list = apply();
    if (taskState.view === 'calendar') return body.replaceChildren(calendar('tasks', new Set(list.map(t => t.id))));
    if (taskState.view === 'kanban') {
      return body.replaceChildren(h('div', { class: 'kanban' }, ['Not Started', 'In Progress', 'Waiting', 'Completed'].map(status => h('section', {
        class: 'column', ondragover: e => e.preventDefault(),
        ondrop: e => { e.preventDefault(); const t = byId('tasks', Number(e.dataTransfer.getData('text/task'))); if (t && t.status !== status) save('tasks', t.id, { status }); },
      }, h('h3', null, `${status} (${list.filter(t => t.status === status).length})`),
        list.filter(t => t.status === status).map(t => h('div', { class: `card tcard${isOverdue(t) ? ' overdue' : ''}`, draggable: 'true', ondragstart: e => e.dataTransfer.setData('text/task', String(t.id)) },
          h('button', { type: 'button', class: 'item-main', onclick: () => open('tasks', t) }, h('span', { class: 'item-title' }, t.title)),
          h('div', { class: 'chips' }, chip(t.priority), t.due_date && h('span', { class: `date${isOverdue(t) ? ' red' : ''}` }, fmtDate(t.due_date))),
          h('select', { value: t.status, 'aria-label': `Status of ${t.title}`, onchange: e => save('tasks', t.id, { status: e.target.value }) },
            ['Not Started', 'In Progress', 'Waiting', 'Completed'].map(s => h('option', { value: s }, s)))))))));
    }
    body.replaceChildren(...['Not Started', 'In Progress', 'Waiting', 'Completed'].map(status => taskGroup(status, list.filter(t => t.status === status))));
  };
  const [toolbar, a] = filters('tasks', taskState, redraw);
  apply = a;
  const tabs = h('div', { class: 'seg' }, ['list', 'kanban', 'calendar'].map(v => button(v[0].toUpperCase() + v.slice(1), e => {
    taskState.view = v; for (const b of tabs.children) b.classList.toggle('on', b === e.target); redraw();
  }, taskState.view === v ? 'on' : '')));
  redraw();
  const openCount = live('tasks').filter(t => !isDone(t)).length;
  return [h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'My Tasks'), h('p', { class: 'sub' }, `${openCount} open task(s). One at a time.`)), h('div', { class: 'actions' }, tabs, newButton('tasks'))), toolbar, body];
}
export { listView, projectProgress };
