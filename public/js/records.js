// Type-specific editor sections and the shared list view.
import { SCHEMA, PRIORITY } from './schema.js';
import { isOverdue, isDone, projectProgress, today } from './logic.js';
import { S, h, api, act, save, reload, toast, button, chip, empty, bar, icon, fmtDate, fmtTime, editor } from './ui.js';

export const byId = (entity, id) => S.data[entity].find(r => r.id === id);
export const nameOf = r => r?.title ?? r?.name ?? r?.subject;

export async function uploadFiles(files, params) {
  for (const f of files) {
    await act(() => api('POST', `upload?${new URLSearchParams({ ...params, name: f.name })}`, null, f), `Uploaded ${f.name}`);
  }
}
export const docLinks = d => [
  /^(image\/|application\/pdf|text\/plain)/.test(d.mime) && h('a', { class: 'btn small ghost', href: `/api/files/${d.id}?preview=1`, target: '_blank', rel: 'noopener' }, 'Preview'),
  h('a', { class: 'btn small ghost', href: `/api/files/${d.id}`, download: d.name }, 'Download'),
];

function attachments(key, id) {
  const box = h('div', { class: 'section full' });
  const draw = () => box.replaceChildren(h('h3', null, 'Attachments'),
    ...S.data.documents.filter(d => d[key] === id && !d.archived).map(d => h('div', { class: 'row' }, h('span', { class: 'grow' }, d.name), docLinks(d))),
    h('input', { type: 'file', multiple: true, 'aria-label': 'Attach files', onchange: async e => { await uploadFiles(e.target.files, { [key]: id, folder: 'Activity Files' }); draw(); } }));
  draw();
  return box;
}

function printMeeting(m) {
  const sec = (title, text) => text && [h('h2', null, title), h('p', { class: 'pre' }, text)];
  const el = h('div', { id: 'print' }, h('h1', null, m.title), h('p', null, `${m.date}${m.time ? ` at ${fmtTime(m.time)}` : ''}`),
    sec('Participants', m.participants), sec('Agenda', m.agenda), sec('Discussion', m.discussion), sec('Decisions', m.decisions),
    m.actions.length > 0 && [h('h2', null, 'Action items'), h('table', null,
      h('tr', null, ['Action', 'Assigned to', 'Due'].map(t => h('th', null, t))),
      m.actions.map(a => h('tr', null, h('td', null, a.text), h('td', null, a.who || ''), h('td', null, a.date || ''))))],
    m.follow_up_date && h('p', null, `Follow-up: ${m.follow_up_date}`));
  document.getElementById('print')?.remove();
  document.body.append(el);
  window.print();
}

export const missingText = s => `Still missing for ${s.title}:\n${s.roster.filter(x => !x.done).map(x => `- ${x.text}`).join('\n') || 'Nobody'}`;
export const announcementText = a => [a.title, a.content, a.source && `Source: ${a.source}`].filter(Boolean).join('\n\n');
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); }
  catch { toast('The browser blocked clipboard access', true); }
}

const EXTRA = {
  tasks: r => h('div', { class: 'full' },
    h('p', { class: 'muted' }, `Created ${new Date(r.created_at).toLocaleString()}${r.completed_at ? ` · Completed ${new Date(r.completed_at).toLocaleString()}` : ''}`),
    attachments('task_id', r.id)),
  projects: r => attachments('project_id', r.id),
  submissions: r => h('div', { class: 'full section' }, button('Copy names still missing', () => copyText(missingText(byId('submissions', r.id))), 'small')),
  announcements: r => h('div', { class: 'section full' },
    r.announced_at && h('p', { class: 'muted' }, `Marked announced on ${new Date(r.announced_at).toLocaleString()}`),
    button('Copy announcement text', () => copyText(announcementText(byId('announcements', r.id))), 'small')),
  concerns: r => {
    const box = h('div', { class: 'section full' });
    const draw = () => {
      const note = h('input', { placeholder: 'Add an action you took…', 'aria-label': 'History note' });
      const add = () => act(() => api('POST', `history/${r.id}`, { note: note.value }), 'Added to history').then(ok => ok && draw());
      note.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      box.replaceChildren(h('h3', null, 'History'),
        ...S.data.history.filter(x => x.concern_id === r.id).map(x => h('div', { class: 'row' }, h('span', { class: 'muted nowrap' }, new Date(x.at).toLocaleString()), h('span', { class: 'grow pre' }, x.note))),
        h('div', { class: 'row' }, note, button('Add', add, 'small')));
    };
    draw();
    return box;
  },
  meetings: (r, close) => {
    const box = h('div', { class: 'section full' });
    const draw = () => {
      const m = byId('meetings', r.id);
      box.replaceChildren(h('h3', null, 'Action items → tasks'),
        ...(m.actions.length ? m.actions.map((a, i) => h('div', { class: 'row' }, h('span', { class: 'grow' }, a.text),
          a.task_id && byId('tasks', a.task_id) ? chip(byId('tasks', a.task_id).status)
            : button('Create task', () => act(() => api('POST', `action-task/${m.id}/${i}`), 'Task created').then(ok => { if (ok) close(); }), 'small')))
          : [h('p', { class: 'muted' }, 'Add action items above and save, then turn them into tasks here.')]),
        h('p', { class: 'muted' }, 'These use the last saved version of the meeting.'),
        button('Print summary', () => printMeeting(m), 'small'));
    };
    draw();
    return box;
  },
};
export const open = (entity, record) => editor(entity, record, EXTRA[entity]);

const ACTIVE_DATE = { submissions: 'due_date', tasks: 'due_date', responsibilities: 'deadline', projects: 'end_date', events: 'date', announcements: 'communicate_date', concerns: 'follow_up_date', meetings: 'date' };

export function toggleDone(entity, r) {
  return save(entity, r.id, { status: r.status === 'Completed' ? 'Not Started' : 'Completed' });
}

export function row(entity, r) {
  const due = r[ACTIVE_DATE[entity]];
  const checkable = entity === 'tasks' || entity === 'responsibilities';
  const project = r.project_id && byId('projects', r.project_id);
  const soon = due && !isDone(r) && due >= today() && (Date.parse(due) - Date.parse(today())) <= 2 * 864e5 && checkable;
  const sub = [
    r.category, project?.name,
    r.checklist?.length && `${r.checklist.filter(c => c.done).length}/${r.checklist.length} subtasks`,
    r.recurrence && r.recurrence !== 'none' && `repeats ${r.recurrence}`,
    entity === 'announcements' && r.source && `from ${r.source}`,
    entity === 'announcements' && (r.announced_at ? `announced ${fmtDate(r.announced_at)}` : r.date_received && `received ${fmtDate(r.date_received)}`),
    entity === 'concerns' && r.date_received && `received ${fmtDate(r.date_received)}`,
    entity === 'concerns' && r.person && 'person on file (hidden)',
    entity === 'meetings' && `${r.actions.length} action item(s)`,
    entity === 'submissions' && `${r.roster.filter(x => x.done).length} of ${r.roster.length} submitted`, entity === 'submissions' && r.subject,
  ].filter(Boolean).join(' · ');
  return h('div', { class: `item${isOverdue(r) ? ' overdue' : ''}${isDone(r) ? ' done' : ''}${['High', 'Urgent'].includes(r.priority) && entity === 'announcements' ? ' important' : ''}` },
    checkable && h('input', { type: 'checkbox', class: 'check', checked: r.status === 'Completed', 'aria-label': `Complete ${r.title}`, onchange: () => toggleDone(entity, r) }),
    h('button', { type: 'button', class: 'item-main', onclick: () => open(entity, r) }, h('span', { class: 'item-title' }, nameOf(r)), sub && h('span', { class: 'muted' }, sub)),
    entity === 'submissions' && button('Copy missing', () => copyText(missingText(r)), 'small ghost'),
    entity === 'announcements' && button('Copy', () => copyText(announcementText(r)), 'small ghost'),
    entity === 'announcements' && r.status === 'To Announce' && button('Mark announced', () => save(entity, r.id, { status: 'Announced' }, 'Marked as announced'), 'small'),
    due && h('span', { class: `date${isOverdue(r) ? ' red' : soon ? ' amber' : ''}` }, isOverdue(r) ? `Overdue · ${fmtDate(due)}` : fmtDate(due)),
    chip(r.priority), chip(r.status), r.archived ? chip('Archived') : null);
}

/** Search, filter and sort toolbar. Returns [toolbar, apply]. `state` persists across re-renders. */
export function filters(entity, state, redraw) {
  const fields = Object.fromEntries(SCHEMA[entity].fields.map(f => [f.name, f]));
  const pick = (key, label, options) => h('select', { value: state[key] || '', 'aria-label': label, onchange: e => { state[key] = e.target.value; redraw(); } },
    h('option', { value: '' }, `All ${label}`), options.map(o => h('option', { value: o }, o)));
  const date = ACTIVE_DATE[entity];
  const bar = h('div', { class: 'toolbar' },
    h('input', { type: 'search', placeholder: 'Search…', 'aria-label': 'Search', value: state.q || '', oninput: e => { state.q = e.target.value; redraw(); } }),
    fields.status && pick('status', 'statuses', fields.status.options),
    fields.priority && pick('priority', 'priorities', PRIORITY),
    fields.category && pick('category', 'categories', S.data.categories.filter(c => c.scope === fields.category.scope).map(c => c.name)),
    h('select', { value: state.sort || 'date', 'aria-label': 'Sort by', onchange: e => { state.sort = e.target.value; redraw(); } },
      h('option', { value: 'date' }, entity === 'meetings' ? 'Newest first' : 'Sort by date'), h('option', { value: 'new' }, 'Recently added'),
      fields.priority && h('option', { value: 'priority' }, 'Sort by priority')),
    h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: !!state.archived, onchange: e => { state.archived = e.target.checked; redraw(); } }), 'Archived'));
  const apply = () => S.data[entity].filter(r => {
    if (!!r.archived !== !!state.archived) return false;
    for (const k of ['status', 'priority', 'category']) if (state[k] && r[k] !== state[k]) return false;
    // The private "person" field is deliberately not searched.
    const text = Object.entries(r).filter(([k]) => k !== 'person').map(([, v]) => (typeof v === 'object' ? JSON.stringify(v) : v)).join(' ').toLowerCase();
    return !state.q || text.includes(state.q.toLowerCase());
  }).sort((a, b) => {
    if (state.sort === 'new') return b.created_at.localeCompare(a.created_at);
    if (state.sort === 'priority') return PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority);
    if (entity === 'meetings') return b.date.localeCompare(a.date);
    return isDone(a) - isDone(b) || (a[date] || '9999').localeCompare(b[date] || '9999');
  });
  return [bar, apply];
}

const EMPTY = {
  tasks: 'No tasks here.', responsibilities: 'No responsibilities here.', projects: 'No projects here.',
  announcements: 'No announcements here.', concerns: 'No concerns here.', meetings: 'No meeting records here.', submissions: 'Nothing is being collected.',
};
const STATE = {};
export const newButton = entity => button(`+ New ${SCHEMA[entity].one}`, () => open(entity), 'primary');
const SUB = {
  Projects: 'Coding projects, group work and class activities with repo links and progress.',
  'Class Rep Duties': 'What you owe your class, and who to follow up with.',
  Submissions: 'Track who has handed in each requirement.',
  Announcements: 'What you received, and what you still need to tell the class.',
  'Class Concerns': 'Questions and requests, from received to resolved.',
  'Meetings & Minutes': 'Agendas, decisions and action items.',
  Documents: 'Files kept in folders on this computer.',
  'Class Schedule': 'Your weekly timetable.', Reports: 'Progress and workload over time.', Calendar: 'Tasks, classes, events and deadlines.',
  'My Workload': 'Open work, most urgent first.', Notifications: 'Reminders raised while the app is open.',
};
export const header = (title, ...actions) => h('div', { class: 'page-head' }, h('div', null, h('h1', null, title), SUB[title] && h('p', { class: 'sub' }, SUB[title])), h('div', { class: 'actions' }, actions));

export function listView(entity, title) {
  const state = STATE[entity] ||= {};
  const body = h('div', { class: 'card list' });
  let apply;
  const redraw = () => {
    const rows = apply();
    body.className = entity === 'projects' ? 'grid' : 'card list';
    body.replaceChildren(...(rows.length ? rows.map(r => entity === 'projects' ? projectCard(r) : row(entity, r)) : [empty(EMPTY[entity], newButton(entity))]));
  };
  const [bar_, a] = filters(entity, state, redraw);
  apply = a;
  redraw();
  return [header(title, newButton(entity)), bar_, body];
}

function projectCard(p) {
  const pr = projectProgress(p, S.data.tasks);
  return h('a', { class: 'card project', href: `#/projects/${p.id}` },
    h('h3', null, p.name), h('div', { class: 'chips' }, chip(p.status), chip(p.priority), p.archived ? chip('Archived') : null),
    p.stack && h('p', { class: 'muted' }, p.stack), bar(pr.percent), h('p', { class: 'muted' }, `${pr.percent}% · ${pr.done} of ${pr.total} done${p.end_date ? ` · ends ${fmtDate(p.end_date)}` : ''}`));
}

export function projectPage(p) {
  const pr = projectProgress(p, S.data.tasks);
  const linked = entity => S.data[entity].filter(r => r.project_id === p.id && !r.archived);
  const section = (title, entity, seed) => h('div', { class: 'card list' },
    h('div', { class: 'card-head' }, h('h2', null, title), button('+ Add', () => open(entity, { project_id: p.id, ...seed }), 'small')),
    linked(entity).length ? linked(entity).map(r => row(entity, r)) : empty('Nothing linked yet.'));
  const toggle = i => save('projects', p.id, { milestones: p.milestones.map((m, j) => j === i ? { ...m, done: !m.done } : m) });
  return [
    header(p.name, h('a', { class: 'btn ghost', href: '#/projects' }, '← All projects'), button('Edit project', () => open('projects', p), 'primary')),
    h('div', { class: 'card' },
      h('div', { class: 'chips' }, chip(p.status), chip(p.priority)),
      p.description && h('p', { class: 'pre' }, p.description),
      p.stack && h('p', { class: 'muted' }, `Stack: ${p.stack}`),
      h('div', { class: 'row' }, [['Repository', p.repo_url], ['Live demo', p.live_url]].map(([t, u]) => u && h('a', { class: 'btn small', href: u, target: '_blank', rel: 'noopener noreferrer' }, t, icon('link')))),
      h('p', { class: 'muted' }, [p.start_date && `Starts ${fmtDate(p.start_date)}`, p.end_date && `Ends ${fmtDate(p.end_date)}`].filter(Boolean).join(' · ')),
      bar(pr.percent), h('p', { class: 'muted' }, `${pr.percent}% complete (${pr.done} of ${pr.total} tasks and milestones)`),
      p.notes && [h('h3', null, 'Notes'), h('p', { class: 'pre' }, p.notes)]),
    h('div', { class: 'card list' }, h('h2', null, 'Milestones'),
      p.milestones.length ? p.milestones.map((m, i) => h('label', { class: `item${m.done ? ' done' : ''}` },
        h('input', { type: 'checkbox', class: 'check', checked: m.done, onchange: () => toggle(i) }), h('span', { class: 'item-main item-title' }, m.text), h('span', { class: 'date' }, fmtDate(m.date))))
        : empty('Add milestones with “Edit project”.')),
    section('Tasks', 'tasks'), section('Events', 'events'), section('Meetings', 'meetings', { date: today() }),
    h('div', { class: 'card' }, attachments('project_id', p.id)),
  ];
}
export { reload };
