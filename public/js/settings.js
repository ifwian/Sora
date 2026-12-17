import { SCOPES } from './schema.js';
import { openVault } from './crypto.js';
import { S, h, api, act, toast, button, modal, confirmBox, download } from './ui.js';
import { live } from './views.js';
import { importTasks } from './more.js';
import { meta, newKeys } from './vault.js';
import { csv } from './xlsx.js';

export const ACCENTS = { Slate: '#426d8a', Sage: '#5f8a6c', Clay: '#a8654c', Moss: '#4f7a46', Stone: '#6b6b70', Dusk: '#7a5c8e' };
const put = (body, done) => act(() => api('PUT', 'settings', body), done);
const line = (title, desc, control) => h('div', { class: 'setting' }, h('div', null, h('b', null, title), desc && h('p', { class: 'muted' }, desc)), h('div', { class: 'control' }, control));
const input = (key, attrs = {}) => h('input', { value: S.data.settings[key] ?? attrs.fallback ?? '', 'aria-label': key, ...attrs, onchange: e => put({ [key]: e.target.value }, 'Saved') });
const seg = (key, fallback, options) => h('div', { class: 'row' }, options.map(([v, t]) => button(t, () => put({ [key]: v }), (S.data.settings[key] || fallback) === v ? 'primary' : '')));

/** Downscale the chosen picture so it stays small in the database. */
async function setAvatar(file) {
  try {
    const img = await createImageBitmap(file);
    const c = h('canvas', { width: 128, height: 128 }), size = Math.min(img.width, img.height);
    c.getContext('2d').drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 128, 128);
    await put({ avatar: c.toDataURL('image/jpeg', .85) }, 'Picture saved');
  } catch { toast('That file is not a picture', true); }
}
function changePassword() {
  const current = h('input', { type: 'password', required: true }), next = h('input', { type: 'password', required: true, minlength: 8 });
  const d = modal('Change master password', h('form', { onsubmit: async e => {
    e.preventDefault();
    try {
      const raw = await openVault(meta(), current.value).catch(() => { throw new Error('Current password is wrong'); });
      d.close();
      await newKeys(next.value, raw);
    } catch (err) { toast(err.message, true); }
  } }, h('label', null, h('span', null, 'Current password'), current), h('label', null, h('span', null, 'New password (8 or more)'), next),
  h('p', { class: 'muted' }, 'You also get a new recovery code; the old one stops working.'), h('footer', null, h('button', { type: 'submit', class: 'btn primary' }, 'Change'))));
}

const TABS = {
  Account: () => [
    line('Profile picture', 'Shown in the sidebar. Stored only on this computer.', [h('input', { type: 'file', accept: 'image/*', 'aria-label': 'Profile picture', onchange: e => e.target.files[0] && setAvatar(e.target.files[0]) }), S.data.settings.avatar && button('Remove', () => put({ avatar: '' }), 'small')]),
    line('Display name', 'Used in the sidebar and greeting.', input('name')), line('Course / section', '', input('course'))],
  Appearance: () => [
    line('Theme', '', seg('theme', 'light', [['light', 'Light'], ['dark', 'Dark']])),
    line('Accent color', '', h('div', { class: 'row wrap' }, Object.entries(ACCENTS).map(([name, color]) => h('button', { type: 'button', class: `btn${(S.data.settings.accent || 'Slate') === name ? ' primary' : ''}`, onclick: () => put({ accent: name }) }, h('i', { class: 'dot', style: `background:${color}` }), name)))),
    line('Font size', '', seg('font_size', 'medium', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]))],
  Reminders: () => [
    line('Deadline warning', 'Days before a deadline.', input('lead_days', { type: 'number', min: 0, max: 60, fallback: 2 })),
    line('Event reminder', 'Default minutes before an event.', input('event_minutes', { type: 'number', min: 0, fallback: 1440 })),
    [['notify_deadlines', 'Approaching deadlines'], ['notify_overdue', 'Overdue work'], ['notify_events', 'Events and meetings'], ['notify_announcements', 'Unannounced announcements'], ['notify_concerns', 'New concerns'], ['notify_followups', 'Follow-ups']]
      .map(([k, t]) => line(t, '', h('input', { type: 'checkbox', class: 'switch', checked: S.data.settings[k] !== '0', 'aria-label': t, onchange: e => put({ [k]: e.target.checked ? '1' : '0' }) }))),
    line('Browser notifications', 'Only while ClassRep OS is open in a tab.', !('Notification' in window) ? 'Not supported' : button(S.data.settings.browser_notify === '1' ? 'Turn off' : 'Allow', async () => {
      if (S.data.settings.browser_notify === '1') return put({ browser_notify: '0' });
      if (await Notification.requestPermission() !== 'granted') return toast('Permission was not granted. Change it in the browser’s site settings.', true);
      put({ browser_notify: '1' }, 'Notifications on');
    }))],
  Categories: () => SCOPES.map(scope => {
    const box = h('input', { placeholder: 'New…', 'aria-label': `New ${scope} category` });
    const add = () => act(() => api('POST', 'categories', { scope, name: box.value }), 'Added');
    box.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    return h('div', { class: 'setting col' }, h('b', null, scope === 'folder' ? 'Document folders' : `${scope[0].toUpperCase()}${scope.slice(1)} categories`),
      h('div', { class: 'chips' }, S.data.categories.filter(c => c.scope === scope).map(c => h('span', { class: 'chip' }, c.name, h('button', { type: 'button', class: 'close', 'aria-label': `Remove ${c.name}`, onclick: () => act(() => api('DELETE', `categories/${c.id}`)) }, '×')))),
      h('div', { class: 'row' }, box, button('Add', add, 'small')));
  }),
  Security: () => [
    line('Vault auto-lock', 'Minutes without activity. 0 turns it off.', input('autolock_min', { type: 'number', min: 0, max: 120, fallback: 5 })),
    line('Master password', meta() ? 'Changes the password and recovery code.' : 'Create your vault first.', meta() ? button('Change', changePassword) : h('a', { class: 'btn', href: '#/vault' }, 'Set up'))],
  Data: () => [
    line('Backup', 'One JSON file with all records and uploads. Vault entries stay encrypted; everything else is readable.', h('a', { class: 'btn primary', href: '/api/backup', download: '' }, 'Download backup')),
    line('Restore', 'Replaces ALL current data. A safety copy is saved first.', h('input', { type: 'file', accept: '.json', 'aria-label': 'Restore from backup', onchange: async e => {
      const file = e.target.files[0];
      if (file && await confirmBox('Replace all current data with this backup?', 'Restore')) await act(async () => api('POST', 'restore', null, await file.text()), 'Backup restored');
      e.target.value = '';
    } })),
    line('Import tasks', 'CSV with a "title" column.', h('input', { type: 'file', accept: '.csv', 'aria-label': 'Import tasks from CSV', onchange: async e => { if (e.target.files[0]) await importTasks(e.target.files[0]); e.target.value = ''; } })),
    line('Export tasks', '', button('Export CSV', () => { const cols = ['title', 'description', 'category', 'priority', 'status', 'start_date', 'due_date', 'reminder_at', 'recurrence', 'notes']; download('tasks.csv', csv([cols, ...live('tasks').map(t => cols.map(c => t[c] ?? ''))]), 'text/csv'); }))],
  About: () => [line('ClassRep OS 4.0', 'Node.js app on your computer, data in your Supabase database. Icons by Lucide (ISC).', null)],
};
let tab = 'Account';
export function settingsPage() {
  const body = h('div', { class: 'settings-body' });
  const tabs = h('div', { class: 'tabs' }, Object.keys(TABS).map(name => button(name, () => { tab = name; draw(); })));
  const draw = () => { for (const b of tabs.children) b.classList.toggle('on', b.textContent === tab); body.replaceChildren(...[TABS[tab]()].flat(3)); };
  draw();
  return [h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Settings'), h('p', { class: 'sub' }, 'Account, appearance, security and backup.'))), h('div', { class: 'settings' }, tabs, body)];
}
