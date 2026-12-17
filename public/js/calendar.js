import { calendarItems, addDays, addMonths, weekStart, today, parseDate, diffDays } from './logic.js';
import { S, h, save, toast, button, empty, download, fmtDate, fmtTime } from './ui.js';
import { open, byId, header } from './records.js';
import { ics } from './xlsx.js';

const DATE_FIELD = { events: 'date', tasks: 'due_date', projects: 'end_date', responsibilities: 'deadline', meetings: 'date', submissions: 'due_date' };
const state = { mode: 'month', day: today() };
const openItem = it => open(it.type, byId(it.type, it.id));

async function move(payload, date) {
  const { type, id, from } = JSON.parse(payload);
  const record = byId(type, id);
  const shift = diffDays(from, date);
  if (!record || !shift) return;
  // Moving one occurrence of a repeating event moves the whole series by the same amount.
  const patch = { [DATE_FIELD[type]]: addDays(record[DATE_FIELD[type]], shift) };
  if (type === 'events' && record.recur_until) patch.recur_until = addDays(record.recur_until, shift);
  await save(type, id, patch, record.recurrence && record.recurrence !== 'none' && type === 'events' ? 'Series moved' : 'Moved');
}

function pill(it) {
  return h('button', {
    type: 'button', draggable: 'true', class: `pill cat-${it.type}${it.done ? ' done' : ''}`, title: `${it.title} (${it.category || 'Event'})`,
    onclick: e => { e.stopPropagation(); openItem(it); },
    ondragstart: e => e.dataTransfer.setData('text/plain', JSON.stringify({ type: it.type, id: it.id, from: it.date })),
  }, it.start_time ? `${fmtTime(it.start_time)} ` : '', it.title);
}
const line = it => h('div', { class: 'item' }, h('button', { type: 'button', class: 'item-main', onclick: () => openItem(it) },
  h('span', { class: 'item-title' }, it.title), h('span', { class: 'muted' }, [it.start_time && `${fmtTime(it.start_time)}${it.end_time ? ` – ${fmtTime(it.end_time)}` : ''}`, it.location, it.category].filter(Boolean).join(' · '))));

function cell(date, items, onNew, cls = '') {
  return h('div', {
    class: `cell ${cls}${date === today() ? ' today' : ''}`,
    onclick: () => onNew(date),
    ondragover: e => e.preventDefault(),
    ondrop: e => { e.preventDefault(); try { move(e.dataTransfer.getData('text/plain'), date); } catch { toast('Could not move that item', true); } },
  }, h('button', { type: 'button', class: 'num', 'aria-label': `Add on ${date}`, onclick: e => { e.stopPropagation(); onNew(date); } }, String(parseDate(date).getDate())),
    items.filter(i => i.date === date).map(pill));
}

/** `only` limits the calendar to one record type (used by the task calendar view). */
export function calendar(only, visible) {
  const root = h('div');
  const onNew = date => only ? open('tasks', { due_date: date }) : open('events', { date });
  const draw = () => {
    const { mode, day } = state;
    const monthFirst = `${day.slice(0, 7)}-01`;
    const from = mode === 'month' ? weekStart(monthFirst) : mode === 'week' ? weekStart(day) : day;
    const to = mode === 'month' ? addDays(from, 41) : mode === 'week' ? addDays(from, 6) : mode === 'day' ? day : addDays(day, 60);
    let items = calendarItems(S.data, from, to);
    if (only) items = items.filter(i => i.type === only && (!visible || visible.has(i.id)));
    const step = n => { state.day = mode === 'month' ? addMonths(monthFirst, n) : addDays(day, n * (mode === 'week' ? 7 : mode === 'day' ? 1 : 60)); draw(); };
    const title = mode === 'month' ? parseDate(monthFirst).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : mode === 'day' ? parseDate(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : `${fmtDate(from)} – ${fmtDate(to)}`;
    let body;
    if (mode === 'month' || mode === 'week') {
      const days = Array.from({ length: mode === 'month' ? 42 : 7 }, (_, i) => addDays(from, i));
      body = h('div', { class: 'cal-scroll' }, h('div', { class: `cal ${mode}` },
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => h('div', { class: 'dow' }, d)),
        days.map(d => cell(d, items, onNew, mode === 'month' && d.slice(0, 7) !== day.slice(0, 7) ? 'other' : ''))));
    } else {
      const dates = [...new Set(items.map(i => i.date))];
      body = h('div', { class: 'card list' }, dates.length
        ? dates.map(d => [mode === 'agenda' && h('h3', null, fmtDate(d)), items.filter(i => i.date === d).map(line)])
        : empty(mode === 'day' ? 'Nothing on this day.' : 'Nothing in the next 60 days.', button('+ Add', () => onNew(day), 'primary')));
    }
    root.replaceChildren(
      h('div', { class: 'toolbar' },
        button('‹', () => step(-1), 'small'), button('Today', () => { state.day = today(); draw(); }, 'small'), button('›', () => step(1), 'small'),
        h('h2', { class: 'cal-title' }, title), h('span', { class: 'spacer' }),
        h('div', { class: 'seg' }, ['month', 'week', 'day', 'agenda'].map(m => button(m[0].toUpperCase() + m.slice(1), () => { state.mode = m; draw(); }, m === mode ? 'small on' : 'small')))),
      body);
  };
  draw();
  return root;
}

function summaryCards() {
  const now = today(), month = now.slice(0, 7);
  const tasks = S.data.tasks.filter(t => !t.archived);
  const open_ = tasks.filter(t => t.status !== 'Completed');
  const next = open_.filter(t => t.due_date >= now).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 3);
  const line_ = (label, value, tone = '') => h('div', { class: 'kv' }, h('span', null, label), h('b', { class: tone }, String(value)));
  const late = open_.filter(t => t.due_date && t.due_date < now).length;
  return h('div', { class: 'three' },
    h('section', { class: 'card' }, h('h2', null, 'This month'), line_('Open tasks', open_.filter(t => t.due_date?.startsWith(month)).length),
      line_('Completed', tasks.filter(t => t.completed_at?.startsWith(month)).length), line_('Events', calendarItems(S.data, `${month}-01`, `${month}-31`).filter(i => i.type === 'events').length)),
    h('section', { class: 'card' }, h('h2', null, 'Upcoming tasks'), next.length ? next.map(t => h('button', { type: 'button', class: 'mini', onclick: () => open('tasks', t) },
      h('i', { class: `dot ${t.priority.toLowerCase()}` }), h('span', null, t.title), h('small', null, fmtDate(t.due_date)))) : empty('Nothing upcoming.')),
    h('section', { class: 'card' }, h('h2', null, 'Needs attention'), line_('Overdue', late, late ? 'red' : '')));
}

export function calendarPage() {
  const exportIcs = () => {
    const events = S.data.events.filter(e => !e.archived);
    const derived = calendarItems(S.data, addDays(today(), -365), addDays(today(), 730)).filter(i => i.type !== 'events');
    if (!events.length && !derived.length) return toast('Nothing to export yet', true);
    download('classrep-calendar.ics', ics([...events, ...derived]), 'text/calendar');
  };
  return [header('Calendar', button('Export .ics', exportIcs), button('+ New event', () => open('events', { date: state.day }), 'primary')),
    calendar(),
    summaryCards(),
    h('p', { class: 'muted' }, 'Task, project, responsibility and meeting dates appear automatically. Drag an item to move it.')];
}
