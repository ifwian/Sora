// One definition per record type: drives server validation and the UI forms.
export const PRIORITY = ['Low', 'Medium', 'High', 'Urgent'];
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const REPEAT = ['none', 'daily', 'weekly', 'monthly'];
const f = (name, type = 'text', extra = {}) => ({ name, type, label: name[0].toUpperCase() + name.slice(1).replaceAll('_', ' '), ...extra });
const req = { required: true };
const select = (name, options, def = options[0]) => f(name, 'select', { options, default: def });
const priority = () => select('priority', PRIORITY, 'Medium');
const category = scope => f('category', 'category', { scope });
const project = () => f('project_id', 'ref', { ref: 'projects', label: 'Project' });

export const SCHEMA = {
  tasks: { one: 'task', unique: ['title', 'due_date'], fields: [
    f('title', 'text', req), f('description', 'area'), category('task'), priority(),
    select('status', ['Not Started', 'In Progress', 'Waiting', 'Completed']),
    f('start_date', 'date'), f('due_date', 'date'), f('reminder_at', 'datetime', { label: 'Remind me at' }),
    select('recurrence', REPEAT), project(), f('checklist', 'list', { label: 'Subtasks / checklist' }), f('notes', 'area'),
  ] },
  responsibilities: { one: 'responsibility', unique: ['title', 'deadline'], fields: [
    f('title', 'text', req), f('description', 'area'), category('responsibility'), priority(),
    select('status', ['Not Started', 'In Progress', 'Waiting', 'Completed']),
    f('deadline', 'date'), f('follow_up_date', 'date'), f('people', 'text', { label: 'Related people' }), f('notes', 'area'),
  ] },
  projects: { one: 'project', unique: ['name'], fields: [
    f('name', 'text', req), f('description', 'area'), priority(),
    select('status', ['Planning', 'Active', 'On Hold', 'Completed']),
    f('repo_url', 'url', { label: 'Repository link' }), f('live_url', 'url', { label: 'Live / demo link' }), f('stack', 'text', { label: 'Tech stack' }),
    f('start_date', 'date'), f('end_date', 'date'), f('milestones', 'list'), f('notes', 'area'),
  ] },
  events: { one: 'event', unique: ['title', 'date', 'start_time'], fields: [
    f('title', 'text', req), f('description', 'area'), f('date', 'date', req), f('start_time', 'time'), f('end_time', 'time'),
    f('location'), category('event'), f('reminder_minutes', 'number', { label: 'Remind (minutes before)' }),
    select('recurrence', REPEAT), f('recur_until', 'date', { label: 'Repeat until' }), project(), f('notes', 'area'),
  ] },
  announcements: { one: 'announcement', unique: ['title', 'date_received'], fields: [
    f('title', 'text', req), f('content', 'area'), f('source'), f('date_received', 'date'), f('communicate_date', 'date', { label: 'Date to communicate' }),
    priority(), category('announcement'), select('status', ['Draft', 'To Announce', 'Announced', 'Archived']),
    f('event_id', 'ref', { ref: 'events', label: 'Related event' }), f('follow_up_date', 'date'), f('notes', 'area'),
  ] },
  concerns: { one: 'concern', unique: ['title', 'date_received'], fields: [
    f('title', 'text', req), f('description', 'area'), category('concern'), f('date_received', 'date'), priority(),
    select('status', ['New', 'Reviewing', 'Forwarded', 'Waiting for Response', 'Resolved']),
    f('person', 'text', { label: 'Person or group (kept private in lists)' }), f('action_taken', 'area'), f('follow_up_date', 'date'), f('resolution_notes', 'area'),
  ] },
  meetings: { one: 'meeting', unique: ['title', 'date', 'time'], fields: [
    f('title', 'text', req), f('date', 'date', req), f('time', 'time'), project(), f('participants', 'area'), f('agenda', 'area'),
    f('discussion', 'area', { label: 'Discussion notes' }), f('decisions', 'area', { label: 'Decisions made' }),
    f('actions', 'list', { label: 'Action items' }), f('follow_up_date', 'date'),
  ] },
  subjects: { one: 'class', unique: ['subject', 'start_time', 'days'], fields: [
    f('subject', 'text', req), f('instructor'), f('days', 'days', req), f('start_time', 'time', req), f('end_time', 'time', req), f('room'),
  ] },
  notes: { one: 'note', fields: [
    f('title', 'text', req), select('kind', ['Note', 'Code snippet']), f('language'), f('subject'), f('tags'),
    f('body', 'code', { label: 'Content (Markdown, or code)' }), f('favorite', 'bool'),
  ] },
  funds: { one: 'fund entry', fields: [
    f('title', 'text', { required: true, label: 'Source / description' }), select('type', ['Collection', 'Expense']), f('amount', 'money', req), f('date', 'date', req),
    category('fund'), f('person', 'text', { label: 'Paid by / to' }), f('notes', 'area'),
  ] },
  submissions: { one: 'submission list', unique: ['title', 'due_date'], fields: [
    f('title', 'text', { required: true, label: 'Requirement' }), f('subject'), f('due_date', 'date'), f('roster', 'list', { label: 'Classmates (tick when submitted)' }), f('notes', 'area'),
  ] },
  documents: { one: 'document', fields: [
    f('name', 'text', req), f('folder', 'category', { scope: 'folder', required: true }), f('description', 'area'), f('tags'),
    f('task_id', 'ref', { ref: 'tasks', label: 'Attached to task' }), project(),
  ] },
};
export const SCOPES = ['task', 'responsibility', 'event', 'announcement', 'concern', 'fund', 'folder'];
