// Pure date/record logic shared by the server, the UI and the tests.
export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(new Date());
export const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return ymd(d); };
export const addMonths = (s, n) => {
  const d = parseDate(s), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return ymd(d);
};
export const diffDays = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 864e5);
export const weekStart = s => addDays(s, -((parseDate(s).getDay() + 6) % 7)); // Monday
/** n-th occurrence after the anchor date (n=0 is the anchor). Monthly keeps the anchor day where possible. */
export const nthDate = (anchor, rec, n) =>
  rec === 'daily' ? addDays(anchor, n) : rec === 'weekly' ? addDays(anchor, 7 * n) : rec === 'monthly' ? addMonths(anchor, n) : anchor;

export function expandEvents(events, from, to) {
  const out = [];
  for (const e of events) {
    if (e.archived) continue;
    const rec = e.recurrence || 'none';
    for (let n = 0; n < 4000; n++) {
      const date = nthDate(e.date, rec, n);
      if (date > to || (e.recur_until && date > e.recur_until)) break;
      if (date >= from) out.push({ ...e, date, type: 'events' });
      if (rec === 'none') break;
    }
  }
  return out;
}

/** Everything that belongs on the calendar. Deadlines are derived from their records, never copied. */
export function calendarItems(data, from, to) {
  const derived = [];
  const add = (rows, type, field, category, label, done) => {
    for (const r of rows) {
      if (r.archived || !r[field] || r[field] < from || r[field] > to) continue;
      derived.push({ type, id: r.id, title: `${label}: ${r.title ?? r.name}`, date: r[field], category, done: done?.(r) });
    }
  };
  add(data.tasks, 'tasks', 'due_date', 'Academic Deadline', 'Due', r => r.status === 'Completed');
  add(data.projects, 'projects', 'end_date', 'Project Deadline', 'Project', r => r.status === 'Completed');
  add(data.responsibilities, 'responsibilities', 'deadline', 'Class Activity', 'Duty', r => r.status === 'Completed');
  add(data.meetings, 'meetings', 'date', 'Meeting', 'Meeting');
  add(data.submissions || [], 'submissions', 'due_date', 'Academic Deadline', 'Collect', r => allIn(r));
  return [...expandEvents(data.events, from, to), ...derived]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start_time || '').localeCompare(b.start_time || ''));
}

export const allIn = r => r.roster?.length > 0 && r.roster.every(x => x.done);
export const isDone = r => r.status === 'Completed' || r.status === 'Resolved';
export const isOverdue = (r, now = today()) => {
  const due = r.due_date || r.deadline;
  return !r.archived && !isDone(r) && !!due && due < now;
};
const RANK = { Urgent: 3, High: 2, Medium: 1, Low: 0 };
/** Higher score = needs attention sooner. */
export function urgency(r, now = today()) {
  const due = r.due_date || r.deadline;
  const days = due ? diffDays(now, due) : 30;
  return (days < 0 ? 100 : Math.max(0, 30 - days * 3)) + (RANK[r.priority] ?? 1) * 10 - (r.status === 'Waiting' ? 15 : 0);
}
export function projectProgress(project, tasks) {
  const t = tasks.filter(x => x.project_id === project.id && !x.archived);
  const m = project.milestones || [];
  const total = t.length + m.length;
  const done = t.filter(x => x.status === 'Completed').length + m.filter(x => x.done).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

/** Reminders that are due right now. `key` is stable so each is only raised once. */
export function dueReminders(data, settings = {}, now = new Date()) {
  const day = ymd(now), clock = `${day}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const lead = Number(settings.lead_days ?? 2), out = [];
  const on = k => settings[`notify_${k}`] !== '0';
  const push = (entity, r, kind, stamp, title) => out.push({ key: `${entity}:${r.id}:${kind}:${stamp}`, entity, entity_id: r.id, title, body: r.title ?? r.name });
  const deadline = (entity, rows, field, label) => {
    for (const r of rows) {
      const d = r[field];
      if (r.archived || isDone(r) || !d) continue;
      if (d < day) { if (on('overdue')) push(entity, r, 'overdue', d, `Overdue ${label}`); }
      else if (diffDays(day, d) <= lead && on('deadlines')) push(entity, r, 'soon', d, d === day ? `${label} due today` : `${label} due ${d}`);
    }
  };
  deadline('tasks', data.tasks, 'due_date', 'task');
  deadline('responsibilities', data.responsibilities, 'deadline', 'responsibility');
  deadline('projects', data.projects, 'end_date', 'project');
  deadline('submissions', (data.submissions || []).filter(r => !allIn(r)), 'due_date', 'collection');
  for (const t of data.tasks)
    if (!t.archived && !isDone(t) && t.reminder_at && t.reminder_at <= clock) push('tasks', t, 'reminder', t.reminder_at, 'Task reminder');
  if (on('followups'))
    for (const [entity, label] of [['responsibilities', 'duty'], ['concerns', 'concern'], ['announcements', 'announcement'], ['meetings', 'meeting']])
      for (const r of data[entity])
        if (!r.archived && !(entity !== 'meetings' && isDone(r)) && r.follow_up_date && r.follow_up_date <= day) push(entity, r, 'follow', r.follow_up_date, `Follow up on ${label}`);
  if (on('announcements'))
    for (const a of data.announcements)
      if (!a.archived && a.status === 'To Announce' && (!a.communicate_date || a.communicate_date <= day)) push('announcements', a, 'announce', a.communicate_date || 'now', 'Not yet announced');
  if (on('concerns'))
    for (const c of data.concerns)
      if (!c.archived && c.status === 'New') push('concerns', c, 'new', 'x', 'Concern waiting for review');
  if (on('events')) {
    for (const e of expandEvents(data.events, day, addDays(day, 14))) {
      // reminder_minutes before the start; all-day events use 09:00.
      const mins = e.reminder_minutes ?? Number(settings.event_minutes ?? 1440);
      const at = new Date(`${e.date}T${e.start_time || '09:00'}`);
      const end = new Date(`${e.date}T${e.end_time || e.start_time || '23:59'}`);
      if (now >= at - mins * 60000 && now <= end) push('events', e, 'event', e.date, `Upcoming: ${e.date} ${e.start_time || ''}`.trim());
    }
    for (const m of data.meetings)
      if (!m.archived && m.date >= day && diffDays(day, m.date) <= lead) push('meetings', m, 'meeting', m.date, `Meeting ${m.date} ${m.time || ''}`.trim());
  }
  return out;
}
