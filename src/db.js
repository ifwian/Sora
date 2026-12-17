// Data layer. `db` is { q(sql, params), tx(fn) } - see postgres.js.
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA, SCOPES, DAYS } from '../public/js/schema.js';
import { nthDate, today, dueReminders, diffDays } from '../public/js/logic.js';

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = m => { throw new HttpError(400, m); };
const JSON_COLS = ['checklist', 'milestones', 'actions', 'days', 'roster'];
const TABLES = ['projects', 'meetings', 'tasks', 'responsibilities', 'events', 'announcements', 'concerns', 'history', 'subjects', 'documents', 'categories', 'settings', 'notifications', 'notes', 'funds', 'submissions', 'vault', 'activity']; // parents first
const ADDED_LATER = ['notes', 'funds', 'submissions', 'vault', 'activity']; // absent from v1 backups
const SETTING_KEYS = ['name', 'course', 'theme', 'lead_days', 'event_minutes', 'browser_notify', 'notify_deadlines', 'notify_overdue', 'notify_events', 'notify_announcements', 'notify_concerns', 'notify_followups', 'avatar', 'clocks', 'accent', 'font_size', 'autolock_min', 'vault_meta', 'last_backup'];

const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
const validTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

function cleanList(value) {
  if (!Array.isArray(value) || value.length > 200) bad('Invalid list');
  return value.filter(i => i && String(i.text ?? '').trim()).map(i => {
    const o = { text: String(i.text).trim().slice(0, 500), done: !!i.done };
    if (i.date && validDate(i.date)) o.date = i.date;
    if (i.who) o.who = String(i.who).slice(0, 200);
    if (Number.isInteger(i.task_id)) o.task_id = i.task_id;
    return o;
  });
}

/** Validate and normalise the fields present in `input`. */
async function clean(db, entity, input, partial) {
  const out = {};
  for (const fd of SCHEMA[entity].fields) {
    if (partial && !(fd.name in input)) continue;
    let v = input[fd.name];
    if (typeof v === 'string' && fd.type !== 'code') v = v.trim();
    if (fd.type === 'bool') { out[fd.name] = v === true || v === 1 || v === '1' ? 1 : 0; continue; }
    if (fd.type === 'list') { out[fd.name] = JSON.stringify(cleanList(v ?? [])); continue; }
    if (fd.type === 'days') {
      const days = DAYS.filter(d => Array.isArray(v) && v.includes(d));
      if (!days.length) bad('Pick at least one day');
      out[fd.name] = JSON.stringify(days); continue;
    }
    if (v === undefined || v === null || v === '') {
      if (fd.required) bad(`${fd.label} is required`);
      out[fd.name] = fd.default ?? null; continue;
    }
    if (fd.type === 'number') {
      v = Number(v);
      if (!Number.isInteger(v) || v < 0 || v > 525600) bad(`${fd.label} must be a whole number of 0 or more`);
    } else if (fd.type === 'money') {
      v = Math.round(Number(v) * 100) / 100;
      if (!(v > 0 && v <= 1e9)) bad(`${fd.label} must be more than 0`);
    } else if (fd.type === 'ref') {
      v = Number(v);
      if (!Number.isInteger(v) || !(await db.q(`SELECT 1 FROM "${fd.ref}" WHERE "id" = ?`, [v])).length) bad(`${fd.label} no longer exists`);
    } else {
      if (typeof v !== 'string' || v.length > (fd.type === 'code' ? 100000 : 20000)) bad(`${fd.label} is invalid or too long`);
      if (fd.type === 'url' && !/^https?:\/\/\S+$/i.test(v)) bad(`${fd.label} must start with http:// or https://`);
      if (fd.type === 'date' && !validDate(v)) bad(`${fd.label} is not a valid date`);
      if (fd.type === 'time' && !validTime(v)) bad(`${fd.label} is not a valid time`);
      if (fd.type === 'datetime' && !(validDate(v.slice(0, 10)) && v[10] === 'T' && validTime(v.slice(11)))) bad(`${fd.label} is not a valid date and time`);
      if (fd.type === 'select' && !fd.options.includes(v)) bad(`${fd.label} has an unknown value`);
    }
    out[fd.name] = v;
  }
  return out;
}

const parse = row => {
  if (row) for (const c of JSON_COLS) if (typeof row[c] === 'string') row[c] = JSON.parse(row[c]);
  return row;
};
const num = id => Number(id) || 0;
const cols = keys => keys.map(k => `"${k}"`).join(', ');
export async function get(db, entity, id) {
  const [row] = await db.q(`SELECT * FROM "${entity}" WHERE "id" = ?`, [num(id)]);
  if (!row) throw new HttpError(404, 'Record not found');
  return parse(row);
}
async function insert(db, table, row) {
  const keys = Object.keys(row);
  return (await db.q(`INSERT INTO "${table}" (${cols(keys)}) VALUES (${keys.map(() => '?')}) RETURNING *`, Object.values(row)))[0].id;
}
async function patch(db, table, id, row) {
  const keys = Object.keys(row);
  if (keys.length) await db.q(`UPDATE "${table}" SET ${keys.map(k => `"${k}" = ?`)} WHERE "id" = ?`, [...Object.values(row), num(id)]);
}
async function record(db, action, entity, row) {
  const id = await insert(db, 'activity', { at: new Date().toISOString(), action, entity, title: String(row?.title ?? row?.name ?? row?.subject ?? '').slice(0, 200) });
  await db.q('DELETE FROM "activity" WHERE "id" <= ?', [id - 1000]); // keep the newest 1000
}
async function checkRules(db, entity, row, id) {
  const order = (a, b, msg) => { if (row[a] && row[b] && row[b] < row[a]) bad(msg); };
  order('start_date', entity === 'projects' ? 'end_date' : 'due_date', 'The end date is before the start date');
  order('date', 'recur_until', '"Repeat until" is before the event date');
  if (row.start_time && row.end_time && row.end_time <= row.start_time) bad('End time must be after start time');
  if (entity === 'tasks' && row.recurrence !== 'none' && !row.due_date) bad('A recurring task needs a due date');
  const unique = SCHEMA[entity].unique;
  if (!unique) return;
  const sql = `SELECT "id" FROM "${entity}" WHERE ${unique.map(c => `lower(COALESCE("${c}"::text, '')) = lower(?)`).join(' AND ')} AND "archived" = 0 AND "id" != ?`
      + (entity === 'tasks' ? ` AND "status" != 'Completed'` : '');
  if ((await db.q(sql, [...unique.map(c => row[c] ?? ''), id])).length) throw new HttpError(409, `A matching ${SCHEMA[entity].one} already exists`);
}

/** Status side effects: completion stamps, announcement stamps, concern history, task recurrence. */
function derive(db, entity, before, row) {
  const now = new Date().toISOString(), extra = {};
  if (entity === 'tasks' || entity === 'responsibilities') {
    if (row.status === 'Completed' && before?.status !== 'Completed') extra.completed_at = now;
    if (row.status !== 'Completed') extra.completed_at = null;
  }
  if (entity === 'announcements') {
    if (row.status === 'Announced' && !before?.announced_at) extra.announced_at = now;
    if (row.status === 'Draft' || row.status === 'To Announce') extra.announced_at = null;
    if (row.status === 'Archived' && before?.status !== 'Archived') extra.archived = 1;
  }
  return extra;
}
async function afterSave(db, entity, before, row) {
  if (entity === 'concerns') {
    const log = note => insert(db, 'history', { concern_id: row.id, at: new Date().toISOString(), note });
    if (!before) await log(`Recorded with status ${row.status}`);
    else if (before.status !== row.status) await log(`Status: ${before.status} → ${row.status}`);
    if (row.action_taken && row.action_taken !== before?.action_taken) await log(`Action: ${row.action_taken}`);
  }
  if (entity === 'tasks' && row.status === 'Completed' && row.recurrence !== 'none' && !row.repeated) {
    // Create the next occurrence exactly once, skipping dates already in the past.
    let n = 1;
    while (n < 4000 && nthDate(row.due_date, row.recurrence, n) < today()) n++;
    const due = nthDate(row.due_date, row.recurrence, n), shift = diffDays(row.due_date, due);
    const move = d => d && nthDate(d.slice(0, 10), 'daily', shift) + d.slice(10);
    const stamp = new Date().toISOString();
    const { id, ...rest } = row;
    await insert(db, 'tasks', { ...rest, status: 'Not Started', completed_at: null, due_date: due, start_date: move(row.start_date), reminder_at: move(row.reminder_at),
      checklist: JSON.stringify(row.checklist.map(i => ({ ...i, done: false }))), created_at: stamp, updated_at: stamp });
    await patch(db, 'tasks', id, { repeated: 1 });
  }
}

const known = entity => { if (!Object.hasOwn(SCHEMA, entity)) throw new HttpError(404, 'Unknown record type'); };

export async function create(db, entity, input, extra = {}) {
  known(entity);
  return db.tx(async t => {
    const row = await clean(t, entity, input, false), now = new Date().toISOString();
    await checkRules(t, entity, row, 0);
    const id = await insert(t, entity, { ...row, ...derive(t, entity, null, row), ...extra, created_at: now, updated_at: now });
    const saved = await get(t, entity, id);
    await afterSave(t, entity, null, saved);
    await record(t, 'created', entity, saved);
    return get(t, entity, id);
  });
}
export async function update(db, entity, id, input) {
  known(entity);
  return db.tx(async t => {
    const before = await get(t, entity, id);
    const row = await clean(t, entity, input, true);
    if ('archived' in input) row.archived = input.archived ? 1 : 0;
    const merged = { ...before, ...row };
    for (const c of JSON_COLS) if (c in merged && typeof merged[c] !== 'string') merged[c] = JSON.stringify(merged[c]);
    // Archiving alone must never be blocked by rules on older data.
    if (Object.keys(row).some(k => k !== 'archived') || input.archived === false) await checkRules(t, entity, merged, before.id);
    await patch(t, entity, before.id, { ...row, ...derive(t, entity, before, merged), updated_at: new Date().toISOString() });
    const saved = await get(t, entity, id);
    await afterSave(t, entity, before, saved);
    await record(t, saved.archived && !before.archived ? 'archived' : 'updated', entity, saved);
    return get(t, entity, id);
  });
}
export async function remove(db, entity, id) {
  known(entity);
  await record(db, 'deleted', entity, await get(db, entity, id));
  await db.q(`DELETE FROM "${entity}" WHERE "id" = ?`, [num(id)]);
  await db.q('DELETE FROM "notifications" WHERE "entity" = ? AND "entity_id" = ?', [entity, num(id)]);
}
export async function addHistory(db, concernId, note) {
  note = String(note ?? '').trim().slice(0, 2000);
  if (!note) bad('Write a note first');
  await get(db, 'concerns', concernId);
  await insert(db, 'history', { concern_id: num(concernId), at: new Date().toISOString(), note });
}
export const clearActivity = db => db.q('DELETE FROM "activity"');

export async function actionToTask(db, meetingId, index) {
  const m = await get(db, 'meetings', meetingId), item = m.actions[index];
  if (!item) bad('Action item not found');
  if (item.task_id && (await db.q('SELECT 1 FROM "tasks" WHERE "id" = ?', [num(item.task_id)])).length) throw new HttpError(409, 'A task already exists for this action item');
  const task = await create(db, 'tasks', { title: item.text.slice(0, 200), due_date: item.date || m.follow_up_date, project_id: m.project_id,
    category: 'Class Rep', notes: `From meeting "${m.title}" (${m.date})${item.who ? `. Assigned to: ${item.who}` : ''}` }, { meeting_id: m.id });
  item.task_id = task.id;
  await patch(db, 'meetings', m.id, { actions: JSON.stringify(m.actions) });
  return task;
}

export async function addCategory(db, scope, name) {
  name = String(name ?? '').trim();
  if (!SCOPES.includes(scope) || !name || name.length > 60) bad('Enter a category name (60 characters max)');
  if ((await db.q('SELECT 1 FROM "categories" WHERE "scope" = ? AND lower("name") = lower(?)', [scope, name])).length) throw new HttpError(409, 'That category already exists');
  return insert(db, 'categories', { scope, name });
}
export const removeCategory = (db, id) => db.q('DELETE FROM "categories" WHERE "id" = ?', [num(id)]);
export async function saveSettings(db, input) {
  const limits = { avatar: 300000, clocks: 2000, vault_meta: 2000 };
  for (const [k, v] of Object.entries(input)) {
    if (!SETTING_KEYS.includes(k)) continue;
    const s = String(v);
    if (s.length > (limits[k] ?? 200)) bad(`${k.replace('_', ' ')} is too large`);
    if (k === 'avatar' && s && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) bad('That is not a supported picture');
    await db.q('INSERT INTO "settings" ("key", "value") VALUES (?, ?) ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value"', [k, s]);
  }
}
/** Vault rows are opaque ciphertext; encryption happens in the browser. */
export async function saveVault(db, id, input) {
  const b64 = s => typeof s === 'string' && s.length > 0 && s.length < 40000 && /^[A-Za-z0-9+/=]+$/.test(s);
  if (!b64(input.iv) || !b64(input.data)) bad('Invalid vault entry');
  const now = new Date().toISOString(), row = { iv: input.iv, data: input.data, favorite: input.favorite ? 1 : 0, updated_at: now };
  return db.tx(async t => {
    if (id) { await get(t, 'vault', id); await patch(t, 'vault', id, row); }
    else id = await insert(t, 'vault', { ...row, created_at: now });
    await record(t, 'saved', 'vault', { title: 'Encrypted entry' });
    return { id: Number(id) };
  });
}
export async function removeVault(db, id) {
  await get(db, 'vault', id);
  await db.q('DELETE FROM "vault" WHERE "id" = ?', [num(id)]);
  await record(db, 'deleted', 'vault', { title: 'Encrypted entry' });
}

/** Everything in one query, so a refresh is a single round trip to the hosted database. */
export async function allData(db) {
  const [data] = await db.q(`SELECT ${TABLES.map(t => `(SELECT COALESCE(json_agg(x ORDER BY x."${t === 'settings' ? 'key' : 'id'}"), '[]'::json) FROM "${t}" x) AS "${t}"`).join(', ')}`);
  for (const t of TABLES) data[t].forEach(parse);
  data.settings = Object.fromEntries(data.settings.map(r => [r.key, r.value]));
  return data;
}
/** Raises due reminders and returns up-to-date data. */
export async function syncNotifications(db) {
  const data = await allData(db);
  const due = dueReminders(data, data.settings);
  const have = new Set(data.notifications.map(n => n.key)), live = new Set(due.map(n => n.key));
  const fresh = due.filter(n => !have.has(n.key));
  // Unread alerts whose cause is gone (task completed, date moved) are cleared.
  const stale = data.notifications.filter(n => !n.is_read && !n.dismissed && !live.has(n.key));
  for (const n of fresh)
    await db.q('INSERT INTO "notifications" ("key", "title", "body", "entity", "entity_id", "created_at") VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
      [n.key, n.title, String(n.body).slice(0, 2000), n.entity, n.entity_id, new Date().toISOString()]);
  for (const n of stale) await db.q('DELETE FROM "notifications" WHERE "id" = ?', [n.id]);
  return fresh.length || stale.length ? allData(db) : data;
}
export async function markNotification(db, id, action) {
  const sql = { read: '"is_read" = 1', dismiss: '"dismissed" = 1, "is_read" = 1' }[action];
  if (!sql) bad('Unknown action');
  if (id === 'all') await db.q(`UPDATE "notifications" SET ${sql}`);
  else await db.q(`UPDATE "notifications" SET ${sql} WHERE "id" = ?`, [num(id)]);
}

export async function backup(db, uploads) {
  const tables = {};
  for (const t of TABLES) tables[t] = await db.q(`SELECT * FROM "${t}" ORDER BY ${t === 'settings' ? '"key"' : '"id"'}`);
  const files = {};
  for (const d of tables.documents) {
    const p = path.join(uploads, path.basename(d.stored));
    if (fs.existsSync(p)) files[d.stored] = fs.readFileSync(p).toString('base64');
  }
  return { app: 'classrep-os', version: 1, exported_at: new Date().toISOString(), tables, files };
}
/** Replaces everything with the backup. All-or-nothing. Also accepts backups from the SQLite and MySQL versions. */
export async function restore(db, uploads, dump) {
  if (dump?.app !== 'classrep-os' || dump.version !== 1 || !TABLES.every(t => Array.isArray(dump.tables?.[t]) || (ADDED_LATER.includes(t) && dump.tables && !(t in dump.tables)))) bad('This is not a ClassRep OS backup file');
  const safe = s => /^[a-f0-9-]{36}$/.test(s);
  if (!Object.keys(dump.files ?? {}).every(safe) || !dump.tables.documents.every(d => safe(d.stored))) bad('Backup contains an unsafe file name');
  try {
    await db.tx(async tx => {
      for (const t of [...TABLES].reverse()) await tx.q(`DELETE FROM "${t}"`);
      for (const t of TABLES) {
        const known_ = new Set((await tx.q(`SELECT column_name AS "name" FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ?`, [t])).map(c => c.name));
        for (const row of dump.tables[t] ?? []) {
          if (!Object.keys(row).every(k => known_.has(k))) bad('Backup has unexpected columns');
          if (Object.values(row).some(v => v !== null && typeof v === 'object')) bad('Backup has an invalid value');
          await insert(tx, t, row);
        }
        // Restored rows keep their ids, so move each id counter past them.
        if (t !== 'settings') await tx.q(`SELECT setval(pg_get_serial_sequence('"${t}"', 'id'), COALESCE((SELECT MAX("id") FROM "${t}"), 0) + 1, false)`);
      }
    });
  } catch (e) { bad(`Restore failed, nothing was changed: ${e.message}`); }
  for (const [name, b64] of Object.entries(dump.files ?? {})) fs.writeFileSync(path.join(uploads, name), Buffer.from(b64, 'base64'));
}
