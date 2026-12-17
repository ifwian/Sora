import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createApp } from '../server.js';
import { createVault, openVault, seal, unseal } from '../public/js/crypto.js';
import { today, addDays, addMonths, expandEvents, calendarItems, projectProgress, dueReminders, isOverdue } from '../public/js/logic.js';
import { xlsx, csv, parseCsv, ics } from '../public/js/xlsx.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'classrep-'));
let server, base;
// Needs an EMPTY PostgreSQL database that already has database.sql applied. Never point it at your real data.
const driver = await import(process.env.TEST_DB_MODULE || '../src/postgres.js');
const skip = !process.env.TEST_DATABASE_URL && 'set TEST_DATABASE_URL to an empty test database';
const db = skip ? null : await driver.connect(process.env.TEST_DATABASE_URL);
if (db && (await db.q('SELECT 1 FROM "tasks" LIMIT 1')).length) throw new Error('The test database is not empty. Refusing to run.');
const start = async () => { server = createApp(dir, db); await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}/api/`; };
const stop = () => new Promise(r => { server.close(r); server.closeAllConnections(); });
const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'X-ClassRep': '1' }, body: body && (Buffer.isBuffer(body) ? body : JSON.stringify(body)) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const ok = async (...a) => { const r = await call(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]}: ${r.status} ${r.body?.error}`); return r.body; };
const all = () => ok('GET', 'all');
test.before(async () => { if (db) await start(); });
test.after(async () => { if (db) { await stop(); await db.close(); } fs.rmSync(dir, { recursive: true, force: true }); });

test('starts empty apart from editable categories', { skip }, async () => {
  const d = await all();
  for (const t of ['tasks', 'projects', 'events', 'announcements', 'concerns', 'meetings', 'documents', 'subjects', 'responsibilities']) assert.equal(d[t].length, 0, t);
});

test('task create, validate, duplicate, edit, archive, delete', { skip }, async () => {
  assert.equal((await call('POST', 'tasks', { title: '  ' })).status, 400);
  assert.equal((await call('POST', 'tasks', { title: 'x', due_date: '2026-02-31' })).status, 400);
  assert.equal((await call('POST', 'tasks', { title: 'x', priority: 'Huge' })).status, 400);
  const t = await ok('POST', 'tasks', { title: 'Essay', due_date: today(), checklist: [{ text: 'Outline' }] });
  assert.equal((await call('POST', 'tasks', { title: 'essay', due_date: today() })).status, 409);
  const done = await ok('PUT', `tasks/${t.id}`, { status: 'Completed' });
  assert.ok(done.completed_at);
  assert.equal(done.checklist[0].text, 'Outline', 'partial update keeps other fields');
  assert.equal((await ok('PUT', `tasks/${t.id}`, { status: 'In Progress' })).completed_at, null);
  assert.equal((await ok('PUT', `tasks/${t.id}`, { archived: true })).archived, 1);
  await ok('DELETE', `tasks/${t.id}`);
  assert.equal((await call('PUT', `tasks/${t.id}`, { title: 'gone' })).status, 404);
});

test('recurring task creates one next occurrence', { skip }, async () => {
  const t = await ok('POST', 'tasks', { title: 'Attendance', due_date: addDays(today(), 1), recurrence: 'weekly' });
  await ok('PUT', `tasks/${t.id}`, { status: 'Completed' });
  await ok('PUT', `tasks/${t.id}`, { status: 'Not Started' });
  await ok('PUT', `tasks/${t.id}`, { status: 'Completed' });
  const list = (await all()).tasks.filter(x => x.title === 'Attendance');
  assert.equal(list.length, 2);
  assert.equal(list[1].due_date, addDays(today(), 8));
});

test('projects, progress, and unlinking on delete', { skip }, async () => {
  const p = await ok('POST', 'projects', { name: 'Fair', milestones: [{ text: 'Plan', done: true }] });
  const t = await ok('POST', 'tasks', { title: 'Booth', project_id: p.id });
  assert.equal(projectProgress(p, (await all()).tasks).percent, 50);
  await ok('PUT', `tasks/${t.id}`, { status: 'Completed' });
  assert.equal(projectProgress(p, (await all()).tasks).percent, 100);
  await ok('DELETE', `projects/${p.id}`);
  assert.equal((await all()).tasks.find(x => x.id === t.id).project_id, null);
});

test('events: rules, recurrence and derived deadlines', { skip }, async () => {
  assert.equal((await call('POST', 'events', { title: 'Bad', date: today(), start_time: '10:00', end_time: '09:00' })).status, 400);
  const e = await ok('POST', 'events', { title: 'Meet', date: '2027-01-31', recurrence: 'monthly', recur_until: '2027-03-31' });
  assert.equal((await call('POST', 'events', { title: 'Meet', date: '2027-01-31' })).status, 409);
  assert.deepEqual(expandEvents([e], '2027-01-01', '2027-12-31').map(x => x.date), ['2027-01-31', '2027-02-28', '2027-03-31']);
  await ok('POST', 'tasks', { title: 'Lab', due_date: '2027-02-02' });
  const items = calendarItems(await all(), '2027-02-02', '2027-02-02');
  assert.equal(items.length, 1);
  assert.equal(items[0].type, 'tasks');
});

test('meeting action becomes exactly one task', { skip }, async () => {
  const m = await ok('POST', 'meetings', { title: 'Sync', date: today(), actions: [{ text: 'Email professor', who: 'Me' }] });
  const t = await ok('POST', `action-task/${m.id}/0`);
  assert.equal(t.meeting_id, m.id);
  assert.equal((await call('POST', `action-task/${m.id}/0`)).status, 409);
});

test('concern history and announcement stamps', { skip }, async () => {
  const c = await ok('POST', 'concerns', { title: 'Room conflict', person: 'A classmate' });
  await ok('PUT', `concerns/${c.id}`, { status: 'Forwarded', action_taken: 'Emailed the dean' });
  await ok('POST', `history/${c.id}`, { note: 'Followed up' });
  assert.equal((await all()).history.length, 4);
  const a = await ok('POST', 'announcements', { title: 'No class', status: 'To Announce' });
  assert.equal(a.announced_at, null);
  assert.ok((await ok('PUT', `announcements/${a.id}`, { status: 'Announced' })).announced_at);
  const arch = await ok('PUT', `announcements/${a.id}`, { status: 'Archived' });
  assert.ok(arch.announced_at);
  assert.equal(arch.archived, 1);
  assert.equal((await ok('PUT', `announcements/${a.id}`, { archived: false })).archived, 0);
});

test('reminders are raised once, can be dismissed, and clear when resolved', { skip }, async () => {
  const t = await ok('POST', 'tasks', { title: 'Late', due_date: addDays(today(), -2) });
  assert.ok(isOverdue(t));
  const mine = async () => (await all()).notifications.filter(n => n.entity === 'tasks' && n.entity_id === t.id);
  assert.equal((await mine()).length, 1);
  assert.equal((await mine()).length, 1);
  await ok('PUT', `tasks/${t.id}`, { status: 'Completed' });
  assert.equal((await mine()).length, 0);
  const d = await all();
  await ok('POST', 'notifications/all/dismiss');
  assert.ok((await all()).notifications.every(n => n.dismissed));
  assert.ok(dueReminders(d, { notify_concerns: '0' }).every(n => n.entity !== 'concerns' || !n.key.includes(':new:')));
});

test('uploads are validated, served and removed; categories and settings persist', { skip }, async () => {
  assert.equal((await call('POST', 'upload?name=evil.html', Buffer.from('<script>'))).status, 400);
  assert.equal((await call('POST', 'upload?name=a.txt', Buffer.alloc(0))).status, 400);
  const d = await ok('POST', 'upload?name=..%2F..%2Fnotes.txt&folder=Templates', Buffer.from('hello'));
  assert.equal(d.name, 'notes.txt');
  assert.equal(await (await fetch(`${base}files/${d.id}`)).text(), 'hello');
  await ok('PUT', `documents/${d.id}`, { name: 'renamed.txt' });
  await ok('POST', 'categories', { scope: 'task', name: 'Thesis' });
  assert.equal((await call('POST', 'categories', { scope: 'task', name: 'thesis' })).status, 409);
  await ok('PUT', 'settings', { name: 'Sam', theme: 'light', junk: 'x' });
  assert.deepEqual((await all()).settings, { name: 'Sam', theme: 'light' });
});

test('data survives a server restart; backup restores it; bad restore changes nothing', { skip }, async () => {
  const before = await all();
  await stop(); await start();
  assert.equal((await all()).tasks.length, before.tasks.length);
  const dump = await ok('GET', 'backup');
  for (const t of (await all()).tasks) await ok('DELETE', `tasks/${t.id}`);
  for (const d of (await all()).documents) await ok('DELETE', `documents/${d.id}`);
  const broken = structuredClone(dump);
  broken.tables.tasks[0].nope = 1;
  assert.equal((await call('POST', 'restore', broken)).status, 400);
  assert.equal((await all()).tasks.length, 0);
  await ok('POST', 'restore', dump);
  const after = await all();
  assert.equal(after.tasks.length, before.tasks.length);
  assert.equal(await (await fetch(`${base}files/${after.documents[0].id}`)).text(), 'hello');
});

test('new records: money, links, vault ciphertext only, activity', { skip }, async () => {
  assert.equal((await call('POST', 'funds', { title: 'x', amount: -5, date: today() })).status, 400);
  assert.equal((await ok('POST', 'funds', { title: 'Dues', amount: '100.256', date: today() })).amount, 100.26);
  assert.equal((await call('POST', 'projects', { name: 'Bad link', repo_url: 'javascript:alert(1)' })).status, 400);
  const n = await ok('POST', 'notes', { title: 'Snippet', kind: 'Code snippet', body: '    indented()\n' });
  assert.equal(n.body, '    indented()\n');
  const made = await createVault('correct-horse-9');
  const v = await ok('POST', 'vault', await seal(made.raw, { name: 'Portal', password: 'S3cret' }));
  const row = (await all()).vault.find(x => x.id === v.id);
  assert.ok(!JSON.stringify(row).includes('S3cret'));
  assert.equal((await unseal(made.raw, row)).password, 'S3cret');
  assert.deepEqual(await openVault(made.meta, 'correct-horse-9'), made.raw);
  assert.deepEqual(await openVault(made.meta, made.code.toLowerCase(), true), made.raw);
  await assert.rejects(openVault(made.meta, 'wrong-password'));
  assert.ok((await all()).activity.some(a => a.entity === 'funds' && a.action === 'created'));
});

test('a backup from the SQLite version (fewer tables) restores', { skip }, async () => {
  const dump = await ok('GET', 'backup');
  for (const t of ['notes', 'funds', 'submissions', 'vault', 'activity']) delete dump.tables[t];
  await ok('POST', 'restore', dump);
  assert.equal((await all()).funds.length, 0);
});

test('new ids do not collide after a restore', { skip }, async () => {
  await ok('POST', 'restore', await ok('GET', 'backup'));
  await ok('POST', 'tasks', { title: 'Added after restore' });
  await ok('POST', 'notes', { title: 'Added after restore' });
});

test('writes without the app header and foreign hosts are refused', { skip }, async () => {
  assert.equal((await fetch(`${base}tasks`, { method: 'POST', body: '{"title":"x"}' })).status, 403);
  const status = await new Promise(r => http.get(`${base}all`, { headers: { Host: 'evil.example' } }, res => { res.resume(); r(res.statusCode); }));
  assert.equal(status, 403);
});

test('export helpers', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.deepEqual(parseCsv(csv([['a', 'b'], ['x,"y"', 'line\n2']])), [['a', 'b'], ['x,"y"', 'line\n2']]);
  assert.match(csv([['=1+1']]), /'=1\+1/);
  assert.match(ics([{ id: 1, title: 'A, B', date: '2027-01-01', recurrence: 'weekly' }]), /SUMMARY:A\\, B[\s\S]*RRULE:FREQ=WEEKLY/);
  assert.equal(Buffer.from(xlsx([{ name: 'S', rows: [['h'], ['v']] }])).subarray(0, 2).toString(), 'PK');
});
