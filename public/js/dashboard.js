import { isOverdue, isDone, allIn, today, addDays, weekStart, ymd, urgency } from './logic.js';
import { S, h, svg, api, reload, button, iconButton, icon, modal, empty, bar, fmtDate, fmtTime } from './ui.js';
import { open, byId, row, copyText } from './records.js';
import { live, scheduleFor, doneDay, columns } from './views.js';
import { V, meta, avatarLetter } from './vault.js';

export const peso = n => `PHP ${Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const signed = f => (f.type === 'Expense' ? -f.amount : f.amount);
const head = (ic, title, right) => h('div', { class: 'card-head' }, h('h2', null, icon(ic), title), right);

/** Smooth area chart of month-end balances. */
function areaChart(points, W) {
  const H = 120, L = 56, max = Math.max(1, ...points.map(p => p[1])), min = Math.min(0, ...points.map(p => p[1]));
  const x = i => L + i * (W - L - 20) / (points.length - 1), y = v => 8 + (max - v) / (max - min) * (H - 16);
  const line = points.map((p, i) => i ? `C${(x(i - 1) + x(i)) / 2},${y(points[i - 1][1])} ${(x(i - 1) + x(i)) / 2},${y(p[1])} ${x(i)},${y(p[1])}` : `M${x(0)},${y(p[1])}`).join(' ');
  const text = (tx, ty, s, anchor) => svg('text', { x: tx, y: ty, 'text-anchor': anchor }, s);
  const short = v => Math.abs(v) >= 1000 ? `${+(v / 1000).toFixed(1)}K` : String(Math.round(v));
  return svg('svg', { viewBox: `0 0 ${W} ${H + 18}`, class: 'chart', role: 'img', 'aria-label': `Balance by month: ${points.map(p => `${p[0]} ${Math.round(p[1])}`).join(', ')}` },
    ...[0, .5, 1].map(f => text(L - 8, y(min + (max - min) * f) + 4, short(min + (max - min) * f), 'end')),
    svg('path', { d: `${line} L${x(points.length - 1)},${H - 8} L${x(0)},${H - 8}Z`, class: 'area' }),
    svg('path', { d: line, class: 'stroke' }),
    ...points.map((p, i) => text(x(i), H + 12, p[0], 'middle')));
}

export function fundsPanel(months = 6, width = 600) {
  const funds = live('funds'), now = new Date();
  const points = Array.from({ length: months }, (_, i) => {
    const end = new Date(now.getFullYear(), now.getMonth() - (months - 1 - i) + 1, 0);
    return [end.toLocaleDateString(undefined, { month: 'short' }), funds.filter(f => f.date <= ymd(end)).reduce((s, f) => s + signed(f), 0)];
  });
  const month = funds.filter(f => f.date.startsWith(today().slice(0, 7))).reduce((s, f) => s + signed(f), 0);
  const tile = (label, v) => h('div', { class: 'tile' }, h('small', null, label), h('b', null, peso(v)));
  return h('section', { class: 'card tinted' }, head('funds', 'Class Funds', h('a', { class: 'link', href: '#/funds' }, 'Open ledger →')),
    h('div', { class: 'tiles' }, tile('This month', month), tile('Balance', funds.reduce((s, f) => s + signed(f), 0))),
    funds.length ? areaChart(points, width) : empty('No collections yet.', button('+ Add entry', () => open('funds', { date: today() }), 'primary')));
}

// ---- world clocks ----
const clocks = () => { try { return JSON.parse(S.data.settings.clocks || '[]'); } catch { return []; } };
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const city = zone => zone.split('/').pop().replaceAll('_', ' ');
export function tickClocks() {
  const now = new Date();
  for (const el of document.querySelectorAll('[data-zone]')) {
    el.firstChild.textContent = now.toLocaleTimeString('en-US', { timeZone: el.dataset.zone, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    el.lastChild.textContent = now.toLocaleDateString('en-US', { timeZone: el.dataset.zone, weekday: 'short', month: 'short', day: 'numeric' });
  }
}
const saveClocks = async list => { await api('PUT', 'settings', { clocks: JSON.stringify(list) }); await reload(); };
function addCity() {
  const results = h('div', { class: 'results' });
  const run = q => {
    const have = [localZone, ...clocks()];
    const zones = Intl.supportedValuesOf('timeZone').filter(z => !have.includes(z) && z.replaceAll('_', ' ').toLowerCase().includes(q.toLowerCase())).slice(0, 60);
    results.replaceChildren(...(zones.length ? zones.map(z => h('div', { class: 'item' }, h('span', { class: 'item-main' }, h('span', { class: 'item-title' }, city(z)), h('span', { class: 'muted' }, z)),
      button('+ Add', () => { if (clocks().length >= 4) return; d.close(); saveClocks([...clocks(), z]); }, 'primary small'))) : [empty('No matching time zone.')]));
  };
  const d = modal('Add world clock city', h('div', null, h('input', { type: 'search', placeholder: 'Search city or region…', 'aria-label': 'Search city', oninput: e => run(e.target.value) }), results));
  run('');
}
function worldClocks() {
  const line = (zone, local) => h('div', { class: 'clock' }, h('span', null, city(zone), local ? h('em', null, 'Local') : null),
    h('div', { 'data-zone': zone }, h('b', null, ''), h('small', null, '')),
    !local && h('button', { type: 'button', class: 'close', 'aria-label': `Remove ${city(zone)}`, onclick: () => saveClocks(clocks().filter(z => z !== zone)) }, '×'));
  return h('section', { class: 'card' }, head('schedule', 'World Clocks', h('span', { class: 'pill-tag' }, 'Live')),
    line(localZone, true), clocks().map(z => line(z)), clocks().length < 4 ? button('+ Add city or country →', addCity, 'link center') : null);
}

function protection() {
  const s = S.data.settings, last = s.last_backup ? Math.floor((Date.now() - Date.parse(s.last_backup)) / 864e5) : null;
  const lock = Number(s.autolock_min ?? 5);
  const checks = [['Backup', last !== null && last <= 14, last === null ? 'Never backed up' : last ? `Backed up ${last} day(s) ago` : 'Backed up today'],
    ['Auto-lock', lock > 0, lock > 0 ? `Locks after ${lock} mins` : 'Off'], ['Recovery', !!meta(), meta() ? 'Code is ready' : 'Create your vault']];
  const ok = checks.filter(c => c[1]).length;
  return h('section', { class: 'card' }, head('shield', 'Vault Protection', h('span', { class: `pill-tag${ok === 3 ? ' good' : ''}` }, ok === 3 ? 'Ready' : 'Check')),
    h('div', { class: 'score' }, h('div', null, h('b', null, `${ok}/3`), h('small', null, 'checks ready')), h('div', { class: 'bar' }, h('i', { style: `width:${ok / 3 * 100}%` }))),
    checks.map(([label, good, text]) => h('div', { class: 'kv' }, h('span', null, h('i', { class: `dot ${good ? 'good' : 'medium'}` }), label), h('small', null, text))),
    h('a', { class: 'btn primary block', href: '/api/backup', download: '', onclick: () => setTimeout(reload, 800) }, 'Create Backup'));
}

export function dashboard() {
  const now = today(), tasks = live('tasks'), pending = tasks.filter(t => !isDone(t));
  const overdue = pending.filter(t => isOverdue(t)).length;
  const hour = new Date().getHours(), name = S.data.settings.name;
  const stat = (ic, label, value, href) => h('a', { class: 'card stat', href }, h('span', null, icon(ic), label), h('b', null, String(value)));
  const duties = live('responsibilities').filter(r => !isDone(r)).sort((a, b) => urgency(b) - urgency(a));
  const collecting = live('submissions').filter(r => !allIn(r));
  const sched = scheduleFor(now);
  const reminders = S.data.notifications.filter(n => !n.dismissed && !n.is_read).reverse();
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart(now), i));
  const percent = tasks.length ? Math.round(tasks.filter(isDone).length / tasks.length * 100) : 0;
  const next = pending.filter(t => t.due_date).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 4);
  const list = (title, href, rows, none) => h('section', { class: 'card list' }, h('div', { class: 'card-head' }, h('h2', null, title), h('a', { class: 'link', href }, 'View all')), rows.length ? rows : empty(none));
  const main = h('div', { class: 'card hero' },
    h('h1', null, `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${name ? `, ${name}` : ''}.`),
    h('p', { class: 'sub' }, 'Everything across your class and code.'),
    h('div', { class: 'quick' }, [['Task', 'tasks'], ['Event', 'events', { date: now }], ['Announcement', 'announcements', { date_received: now }], ['Concern', 'concerns', { date_received: now }],
      ['Project', 'projects'], ['Meeting notes', 'meetings', { date: now }]].map(([label, e, seed]) => button(`+ ${label}`, () => open(e, seed), 'small'))),
    h('div', { class: 'three' }, stat('vault', 'Credentials', S.data.vault.length, '#/vault'), stat('notes', 'Notes', live('notes').length, '#/notes'), stat('tasks', 'Tasks', pending.length, '#/tasks'),
      stat('announcements', 'To announce', live('announcements').filter(a => a.status === 'To Announce').length, '#/announcements'),
      stat('concerns', 'Open concerns', live('concerns').filter(c => !isDone(c)).length, '#/concerns'), stat('submissions', 'Collecting', collecting.length, '#/submissions')),
    overdue > 0 && h('a', { class: 'banner', href: '#/tasks' }, h('i', { class: 'dot medium' }), `${overdue} task${overdue > 1 ? 's' : ''} overdue`, h('span', null, 'View tasks →')),
    fundsPanel(),
    h('section', { class: 'card list' }, h('div', { class: 'card-head' }, h('h2', null, 'Recent Credentials'), h('a', { class: 'link', href: '#/vault' }, 'View all')),
      !V.key ? empty('The vault is locked.', h('a', { class: 'btn', href: '#/vault' }, meta() ? 'Unlock' : 'Set up vault'))
        : V.items.length ? V.items.slice(0, 3).map(x => h('div', { class: 'cred' }, avatarLetter(x.name), h('span', { class: 'item-main' }, h('b', null, x.name), h('small', null, x.username)),
          iconButton('copy', `Copy password for ${x.name}`, () => copyText(x.password || '')))) : empty('No logins saved yet.')),
    list("Today's tasks", '#/tasks', pending.filter(t => t.due_date === now || t.status === 'In Progress').map(t => row('tasks', t)), 'Nothing due or in progress today.'),
    reminders.length > 0 && list('Reminders', '#/notifications', reminders.slice(0, 4).map(n => h('a', { class: 'item', href: `#/${n.entity}/${n.entity_id}` }, h('span', { class: 'item-main' }, h('span', { class: 'item-title' }, n.body), h('span', { class: 'muted' }, n.title)))), ''),
    h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', null, 'This week'), h('a', { class: 'link', href: '#/reports' }, 'Reports')),
      columns(week, tasks), h('p', { class: 'muted' }, `${percent}% of all tasks completed`), bar(percent)),
    list("Today's schedule", '#/calendar', sched.map(s => h('button', { type: 'button', class: 'item', onclick: () => open(s.entity, s.record) },
      h('span', { class: 'date' }, fmtTime(s.start) || 'All day'), h('span', { class: 'item-main item-title' }, s.title), h('span', { class: 'muted' }, s.sub || ''))), 'No classes or events today.'),
    list('Class Rep duties', '#/responsibilities', duties.slice(0, 4).map(r => row('responsibilities', r)), 'No pending duties.'),
    list('Submissions being collected', '#/submissions', collecting.slice(0, 4).map(r => row('submissions', r)), 'Nothing is being collected.'));
  const side = h('aside', { class: 'rail' }, worldClocks(),
    h('section', { class: 'card' }, head('upcoming', 'Upcoming Tasks', h('a', { class: 'link', href: '#/tasks' }, 'View all')),
      next.length ? next.map(t => h('button', { type: 'button', class: 'mini filled', onclick: () => open('tasks', byId('tasks', t.id)) },
        h('i', { class: `dot ${t.priority.toLowerCase()}` }), h('span', null, t.title), h('small', null, fmtDate(t.due_date)))) : empty('No dated tasks.'),
      h('p', { class: 'muted' }, `${tasks.filter(t => doneDay(t) >= addDays(now, -6)).length} completed in the last 7 days`)),
    protection());
  return h('div', { class: 'dash' }, main, side);
}
