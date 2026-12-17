// Encrypted vault, password generator and favorites.
import { createVault, openVault, seal, unseal, randomText } from './crypto.js';
import { S, h, api, act, reload, toast, button, iconButton, kebab, icon, modal, confirmBox, empty, chip, bar } from './ui.js';
import { open, byId, copyText } from './records.js';

export const V = { key: null, items: [], idle: Date.now() };
export const meta = () => { try { return JSON.parse(S.data.settings.vault_meta); } catch { return null; } };

/** Decrypt the latest rows. Called before every render. */
export async function syncVault() {
  if (!V.key) { V.items = []; return; }
  const out = [];
  for (const row of S.data.vault) {
    try { out.push({ ...await unseal(V.key, row), id: row.id, favorite: !!row.favorite, updated_at: row.updated_at }); }
    catch { out.push({ id: row.id, name: 'Unreadable entry (made with another vault key)', broken: true }); }
  }
  V.items = out.sort((a, b) => b.updated_at?.localeCompare(a.updated_at));
}
export function lockVault() {
  V.key = null; V.items = [];
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
}

const field = (label, input) => h('label', null, h('span', null, label), input);
const password = (placeholder = '') => h('input', { type: 'password', placeholder, autocomplete: 'off', required: true });

function showCode(code) {
  modal('Your recovery code', h('div', null,
    h('p', null, 'Write this down and keep it somewhere safe. It is the only way back in if you forget the master password. It will not be shown again.'),
    h('p', { class: 'code-big' }, code), h('footer', null, button('Copy', () => copyText(code)))));
}
export async function newKeys(pass, raw) {
  const made = await createVault(pass, raw);
  await api('PUT', 'settings', { vault_meta: JSON.stringify(made.meta) });
  V.key = made.raw; V.idle = Date.now();
  await reload();
  showCode(made.code);
}

function gate() {
  const exists = !!meta();
  let recovering = false;
  const box = h('div', { class: 'card gate' });
  const draw = () => {
    const first = password(), second = password(), secret = recovering ? h('input', { placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX', required: true }) : password();
    const submit = async e => {
      e.preventDefault();
      const btn = e.submitter; btn.disabled = true;
      try {
        if (!exists || recovering) {
          if (first.value.length < 8) throw new Error('Use at least 8 characters');
          if (first.value !== second.value) throw new Error('The passwords do not match');
          let raw;
          if (recovering) raw = await openVault(meta(), secret.value, true).catch(() => { throw new Error('That recovery code is not correct'); });
          await newKeys(first.value, raw);
        } else {
          V.key = await openVault(meta(), secret.value).catch(() => { throw new Error('Wrong master password'); });
          V.idle = Date.now();
          await reload();
        }
      } catch (err) { toast(err.message, true); btn.disabled = false; }
    };
    box.replaceChildren(icon('lock'), h('h2', null, !exists ? 'Create your vault' : recovering ? 'Recover your vault' : 'Vault locked'),
      h('p', { class: 'muted' }, !exists ? 'Choose a master password. Entries are encrypted in your browser before they are saved.' : 'Enter your details to see your saved logins.'),
      h('form', { onsubmit: submit }, exists && field(recovering ? 'Recovery code' : 'Master password', secret),
        (!exists || recovering) && [field('New master password', first), field('Repeat it', second)],
        h('button', { type: 'submit', class: 'btn primary' }, !exists ? 'Create vault' : recovering ? 'Reset password' : 'Unlock')),
      exists && button(recovering ? 'Back to unlock' : 'Forgot password?', () => { recovering = !recovering; draw(); }, 'link'));
  };
  draw();
  return box;
}

export function editEntry(entry, preset) {
  const x = entry || { name: '', username: '', password: preset || '', website: '', tags: '', notes: '' };
  const inputs = {
    name: h('input', { value: x.name, required: true, placeholder: 'e.g. GitHub' }), username: h('input', { value: x.username, placeholder: 'you@example.com' }),
    password: h('input', { type: 'password', value: x.password, autocomplete: 'new-password' }), website: h('input', { value: x.website, placeholder: 'example.com' }),
    tags: h('input', { value: x.tags, placeholder: 'school, dev' }), notes: h('textarea', { rows: 3, value: x.notes }),
  };
  const fav = h('input', { type: 'checkbox', checked: !!x.favorite });
  let d;
  const submit = async e => {
    e.preventDefault();
    const value = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value]));
    if (!V.key) return toast('The vault is locked', true);
    const sealed = await seal(V.key, value);
    if (await act(() => api(entry ? 'PUT' : 'POST', entry ? `vault/${entry.id}` : 'vault', { ...sealed, favorite: fav.checked }), 'Saved to vault')) d.close();
  };
  d = modal(entry ? 'Edit credential' : 'New credential', h('form', { onsubmit: submit }, h('div', { class: 'fields' },
    h('label', { class: 'full' }, h('span', null, 'Name'), inputs.name), field('Username / email', inputs.username),
    h('label', null, h('span', null, 'Password'), h('div', { class: 'row' }, inputs.password,
      iconButton('eye', 'Show or hide', () => { inputs.password.type = inputs.password.type === 'password' ? 'text' : 'password'; }),
      iconButton('generator', 'Generate', () => { inputs.password.value = generate(20, ['upper', 'lower', 'numbers', 'symbols']); inputs.password.type = 'text'; }))),
    field('Website', inputs.website), field('Tags', inputs.tags), h('label', { class: 'full' }, h('span', null, 'Notes'), inputs.notes),
    h('label', { class: 'inline' }, fav, 'Favorite')),
    h('footer', null, button('Cancel', () => d.close(), 'wide-btn'), h('button', { type: 'submit', class: 'btn primary wide-btn' }, 'Save'))));
}

function viewEntry(x) {
  const pair = (label, value) => h('div', null, h('small', null, label), h('p', null, value || '—'));
  const d = modal(x.name, h('div', null,
    h('div', { class: 'pairs' }, pair('Username / email', x.username), pair('Website', x.website), pair('Password', x.password ? '••••••••••' : ''), pair('Tags', x.tags)),
    x.notes && h('div', { class: 'note-box pre' }, x.notes),
    h('footer', null, button('Close', () => d.close(), 'wide-btn'), button('Copy password', () => copyText(x.password), 'wide-btn'),
      button('Edit', () => { d.close(); editEntry(x); }, 'primary wide-btn'))));
}
const toggleFavorite = async x => {
  const row = S.data.vault.find(r => r.id === x.id);
  await act(() => api('PUT', `vault/${x.id}`, { iv: row.iv, data: row.data, favorite: !x.favorite }));
};
const remove = async x => { if (await confirmBox(`Delete "${x.name}" from the vault?`)) await act(() => api('DELETE', `vault/${x.id}`), 'Deleted'); };

export const avatarLetter = name => h('span', { class: 'letter' }, (name || '?')[0].toUpperCase());
const card = x => h('div', { class: 'card vcard' },
  h('button', { type: 'button', class: 'vmain', onclick: () => !x.broken && viewEntry(x) }, avatarLetter(x.name), h('small', { class: 'tags' }, x.tags || ''),
    h('b', null, x.name), h('span', null, x.username || ''), h('span', { class: 'muted clip' }, x.notes || '')),
  h('div', { class: 'vactions' }, !x.broken && [iconButton('copy', 'Copy password', () => copyText(x.password || '')), iconButton('user', 'Copy username', () => copyText(x.username || '')),
    iconButton('favorites', 'Favorite', () => toggleFavorite(x), x.favorite ? 'starred' : '')], kebab([!x.broken && ['Edit', () => editEntry(x)], ['Delete', () => remove(x), true]])));

let query = '';
export function vaultPage() {
  const head = h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Vault'),
    h('p', { class: 'sub' }, V.key ? `${V.items.length} saved login(s), encrypted on this computer.` : 'Your logins, encrypted on this computer.')),
    V.key && h('div', { class: 'actions' }, button('Lock', () => { lockVault(); reload(); }), button('+ Add', () => editEntry(), 'primary')));
  if (!V.key) return [head, gate()];
  const grid = h('div', { class: 'vgrid' });
  const draw = () => {
    const list = V.items.filter(x => `${x.name} ${x.username} ${x.website} ${x.tags}`.toLowerCase().includes(query.toLowerCase()));
    grid.replaceChildren(...(list.length ? list.map(card) : [empty('No logins here yet.', button('+ Add login', () => editEntry(), 'primary'))]));
  };
  draw();
  return [head, h('div', { class: 'toolbar' }, h('input', { type: 'search', class: 'wide-search', placeholder: 'Search vault', 'aria-label': 'Search vault', value: query, oninput: e => { query = e.target.value; draw(); } })), grid];
}

const SETS = { upper: ['Uppercase', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], lower: ['Lowercase', 'abcdefghijklmnopqrstuvwxyz'], numbers: ['Numbers', '0123456789'], symbols: ['Symbols', '!@#$%^&*()-_=+[]{}?'] };
/** At least one character from every chosen set. */
export function generate(length, keys) {
  const all = keys.map(k => SETS[k][1]).join('');
  let out;
  do out = randomText(length, all); while (!keys.every(k => [...out].some(c => SETS[k][1].includes(c))));
  return out;
}
const gen = { length: 20, on: { upper: true, lower: true, numbers: true, symbols: true }, value: '' };
export function generatorPage() {
  const out = h('p', { class: 'code-big' }), strength = h('div'), num = h('b', null, String(gen.length));
  const keys = () => Object.keys(gen.on).filter(k => gen.on[k]);
  const make = () => {
    gen.value = generate(gen.length, keys());
    out.textContent = gen.value;
    const bits = Math.round(gen.length * Math.log2(keys().reduce((n, k) => n + SETS[k][1].length, 0)));
    strength.replaceChildren(bar(Math.min(100, bits)), h('small', null, bits >= 100 ? 'Excellent' : bits >= 70 ? 'Strong' : bits >= 50 ? 'Fair' : 'Weak'));
  };
  make();
  return [h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Generate Password'), h('p', { class: 'sub' }, 'Random passwords, made on this computer.'))),
    h('div', { class: 'card' }, h('div', { class: 'row' }, out, iconButton('refresh', 'New password', make), iconButton('copy', 'Copy', () => copyText(gen.value), 'primary')), strength),
    h('div', { class: 'card' }, h('div', { class: 'kv' }, h('span', null, 'Length'), num),
      h('input', { type: 'range', min: 8, max: 48, value: gen.length, 'aria-label': 'Length', oninput: e => { gen.length = Number(e.target.value); num.textContent = gen.length; make(); } }),
      Object.entries(SETS).map(([k, [label]]) => h('label', { class: 'kv' }, h('span', null, label), h('input', { type: 'checkbox', class: 'switch', checked: gen.on[k], onchange: e => {
        gen.on[k] = e.target.checked;
        if (!keys().length) { gen.on[k] = true; e.target.checked = true; return; }
        make();
      } }))),
      button('+ Use in new credential', () => { if (!V.key) { toast('Unlock the vault first', true); location.hash = '#/vault'; } else editEntry(null, gen.value); }))];
}

export function favoritesPage() {
  const notes = S.data.notes.filter(n => n.favorite && !n.archived), logins = V.items.filter(x => x.favorite);
  return [h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Favorites'), h('p', { class: 'sub' }, 'Starred notes, snippets and logins.'))),
    h('div', { class: 'card list' }, h('h2', null, 'Notes & snippets'), notes.length ? notes.map(n => h('a', { class: 'item', href: `#/notes/${n.id}` }, h('span', { class: 'item-main item-title' }, n.title), chip(n.kind, 'neutral'))) : empty('Star a note to see it here.')),
    h('h2', null, 'Logins'), V.key ? h('div', { class: 'vgrid' }, logins.length ? logins.map(card) : empty('Star a login to see it here.'))
      : h('div', { class: 'card' }, empty('Unlock the vault to see favorite logins.', h('a', { class: 'btn primary', href: '#/vault' }, 'Open vault')))];
}
