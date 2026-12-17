import { today } from './logic.js';
import { S, h, api, act, icon, iconButton, setOnChange, reload, toast, modal, chip, empty } from './ui.js';
import { open, byId, nameOf, listView, projectPage } from './records.js';
import { calendarPage } from './calendar.js';
import { workload, tasksPage } from './views.js';
import { dashboard, tickClocks } from './dashboard.js';
import { V, syncVault, lockVault, vaultPage, generatorPage, favoritesPage, avatarLetter } from './vault.js';
import { notesPage, showNote, fundsPage, activityPage } from './notes.js';
import { settingsPage, ACCENTS } from './settings.js';
import { documentsPage, schedulePage, reportsPage, notificationsPage } from './more.js';

const list = (entity, title) => () => listView(entity, title);
// [label, icon, render]. Sections drive the sidebar order.
const SECTIONS = {
  Modules: { dashboard: ['Dashboard', 'dashboard', dashboard], tasks: ['Tasks', 'tasks', tasksPage], calendar: ['Calendar', 'calendar', calendarPage],
    notes: ['Notes', 'notes', notesPage], vault: ['Vault', 'vault', vaultPage], projects: ['Projects', 'projects', list('projects', 'Projects')] },
  'Class rep': { responsibilities: ['Duties', 'duties', list('responsibilities', 'Class Rep Duties')], submissions: ['Submissions', 'submissions', list('submissions', 'Submissions')],
    funds: ['Class Funds', 'funds', fundsPage], announcements: ['Announcements', 'announcements', list('announcements', 'Announcements')],
    concerns: ['Concerns', 'concerns', list('concerns', 'Class Concerns')], meetings: ['Meetings', 'meetings', list('meetings', 'Meetings & Minutes')], schedule: ['Class Schedule', 'schedule', schedulePage] },
  Tools: { documents: ['Documents', 'documents', documentsPage], favorites: ['Favorites', 'favorites', favoritesPage], generator: ['Generate Password', 'generator', generatorPage],
    workload: ['My Workload', 'workload', workload], reports: ['Reports', 'reports', reportsPage] },
  System: { notifications: ['Notifications', 'notifications', notificationsPage], activity: ['Activity Log', 'activity', activityPage], settings: ['Settings', 'settings', settingsPage] },
};
const PAGES = Object.assign({}, ...Object.values(SECTIONS));
// Record types without their own page open on top of one of these.
const HOME = { events: 'calendar', subjects: 'schedule' };
const $ = id => document.getElementById(id);

function route() {
  const [, raw = 'dashboard', id] = location.hash.split('/');
  const entity = raw, page = HOME[raw] || (PAGES[raw] ? raw : 'dashboard');
  return { page, entity, id: Number(id) || null };
}

function render() {
  const { page, id } = route();
  const theme = S.data.settings.theme || 'light';
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.size = S.data.settings.font_size || 'medium';
  document.documentElement.style.setProperty('--accent', ACCENTS[S.data.settings.accent] || ACCENTS.Slate);
  const { name, avatar } = S.data.settings;
  $('who').replaceChildren(avatar ? h('img', { src: avatar, alt: '' }) : avatarLetter(name || 'Me'), h('b', null, name || 'Set your name'),
    iconButton(theme === 'dark' ? 'sun' : 'moon', 'Switch theme', () => act(() => api('PUT', 'settings', { theme: theme === 'dark' ? 'light' : 'dark' })), 'ghost'));
  try { localStorage.setItem('theme', theme); } catch { /* storage may be blocked */ }
  for (const a of $('nav').querySelectorAll('a')) a.classList.toggle('on', a.dataset.page === page);
  const unread = S.data.notifications.filter(n => !n.is_read && !n.dismissed).length;
  for (const b of document.querySelectorAll('.badge')) { b.textContent = unread || ''; b.hidden = !unread; }
  const project = page === 'projects' && id && byId('projects', id);
  const main = $('main'), scroll = main.scrollTop;
  main.replaceChildren(...[project ? projectPage(project) : PAGES[page][2]()].flat(Infinity).filter(Boolean));
  main.scrollTop = scroll;
  tickClocks();
  document.title = `${PAGES[page][0]} · ClassRep OS`;
}

/** Deep links such as #/tasks/4 open that record, then return to the plain page. */
function openFromHash() {
  const { page, entity, id } = route();
  if (!id || page === 'projects' && entity === 'projects') return;
  const record = S.data[entity]?.find(r => r.id === id);
  history.replaceState(null, '', `#/${page}`);
  if (entity === 'notes' && record) { showNote(id); return render(); }
  if (record) open(entity, record); else toast('That record no longer exists', true);
}
function navigate() {
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('main').scrollTop = 0;
  render();
  openFromHash();
}

const SEARCHABLE = [['tasks', 'Task'], ['responsibilities', 'Duty'], ['projects', 'Project'], ['events', 'Event'], ['announcements', 'Announcement'], ['concerns', 'Concern'], ['meetings', 'Meeting'], ['documents', 'Document'], ['notes', 'Note'], ['submissions', 'Submissions'], ['funds', 'Funds']];
function search() {
  if (document.querySelector('dialog.search')) return;
  const results = h('div', { class: 'list results' });
  const run = q => {
    q = q.trim().toLowerCase();
    const hits = !q ? [] : SEARCHABLE.flatMap(([e, label]) => S.data[e].filter(r => Object.entries(r)
      .filter(([k]) => !['person', 'stored'].includes(k))
      .some(([, v]) => String(typeof v === 'object' ? JSON.stringify(v) : v).toLowerCase().includes(q))).map(r => ({ e, label, r })));
    results.replaceChildren(...(hits.length ? hits.slice(0, 40).map(({ e, label, r }) => h('button', {
      type: 'button', class: 'item', onclick: () => {
        d.close();
        if (e === 'documents') return open('documents', r);
        const target = `#/${e}/${r.id}`;
        location.hash === target ? navigate() : (location.hash = target);
      },
    }, chip(label, 'neutral'), h('span', { class: 'item-main item-title' }, nameOf(r)), r.archived ? chip('Archived') : null)) : [empty(q ? 'No matches.' : 'Type to search everything.')]));
  };
  const input = h('input', { type: 'search', placeholder: 'Search tasks, events, announcements, documents…', 'aria-label': 'Global search', oninput: e => run(e.target.value) });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') results.querySelector('button')?.click(); });
  const d = modal('Search', h('div', null, input, results), true);
  d.classList.add('search');
  run('');
  input.focus();
}

const shown = new Set();
function browserNotify() {
  if (!('Notification' in window) || Notification.permission !== 'granted' || S.data.settings.browser_notify !== '1') return;
  for (const n of S.data.notifications) {
    if (n.is_read || n.dismissed || shown.has(n.id)) continue;
    shown.add(n.id);
    let seen = false;
    try { seen = localStorage.getItem(`n:${n.key}`); localStorage.setItem(`n:${n.key}`, '1'); } catch { /* ignore */ }
    if (!seen) new Notification(n.title, { body: n.body, tag: n.key });
  }
}

async function start() {
  for (const [title, pages] of Object.entries(SECTIONS)) {
    $('nav').append(h('h6', null, title), ...Object.entries(pages).map(([key, [label, ic]]) => h('a', { href: `#/${key}`, 'data-page': key, title: label }, icon(ic), h('span', null, label), key === 'notifications' && h('span', { class: 'badge', hidden: true }))));
  }
  $('nav').append(h('button', { type: 'button', class: 'navbtn', title: 'Lock', onclick: () => { lockVault(); reload(); toast('Vault locked'); } }, icon('lock'), h('span', null, 'Lock')));
  $('topbar').append(
    h('div', { class: 'brand' }, h('button', { type: 'button', class: 'menu', 'aria-label': 'Collapse sidebar', onclick: () => document.body.classList.toggle('mini-nav') }, icon('menu')), h('b', null, 'ClassRep')),
    h('button', { type: 'button', class: 'searchbtn', onclick: search }, icon('search'), h('span', null, 'Search'), h('kbd', null, 'Ctrl K')),
    h('a', { class: 'bell', href: '#/notifications', 'aria-label': 'Notifications' }, icon('notifications'), h('span', { class: 'badge', hidden: true })));
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); search(); } });
  // Close open menus when clicking elsewhere.
  document.addEventListener('click', e => document.querySelectorAll('details.kebab[open]').forEach(d => { if (!d.contains(e.target)) d.open = false; }));
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { V.idle = Date.now(); }, true);
  setOnChange(async () => { await syncVault(); render(); browserNotify(); });
  window.addEventListener('hashchange', navigate);
  try { await reload(); openFromHash(); }
  catch (e) { $('main').replaceChildren(empty(e.message)); }
  setInterval(() => {
    tickClocks();
    const mins = Number(S.data?.settings.autolock_min ?? 5);
    if (V.key && mins > 0 && Date.now() - V.idle > mins * 60000) { lockVault(); reload(); toast('Vault locked after inactivity'); }
  }, 1000);
  // Re-check reminders every minute without interrupting typing or dialogs.
  setInterval(() => { if (!document.querySelector('dialog') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) reload().catch(e => toast(e.message, true)); }, 60000);
}
start();
