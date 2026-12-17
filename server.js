import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as store from './src/db.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAX_UPLOAD = 15 * 1024 * 1024;
const TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', csv: 'text/plain; charset=utf-8',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};
const PREVIEW = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'text/plain; charset=utf-8'];
const STATIC = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml' };
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'";

export function createApp(dataDir, db) {
  const uploads = path.join(dataDir, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });

  const readBody = async (req, limit) => {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size <= limit) chunks.push(c);
    }
    if (size > limit) throw new store.HttpError(413, `File is too large (limit ${Math.round(limit / 1048576)} MB)`);
    return Buffer.concat(chunks);
  };
  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...headers });
    res.end(body);
  };
  const json = (res, data, status = 200) => send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json' });

  async function upload(url, buf) {
    const name = path.basename((url.searchParams.get('name') || '').replaceAll('\\', '/')).trim().slice(0, 180);
    const ext = name.split('.').pop().toLowerCase();
    if (!name.includes('.') || !Object.hasOwn(TYPES, ext)) throw new store.HttpError(400, `File type not allowed. Allowed: ${Object.keys(TYPES).join(', ')}`);
    if (!buf.length) throw new store.HttpError(400, 'The file is empty');
    const stored = randomUUID();
    fs.writeFileSync(path.join(uploads, stored), buf);
    try {
      return await store.create(db, 'documents', {
        name, folder: url.searchParams.get('folder') || 'Class Documents', task_id: url.searchParams.get('task_id'),
        project_id: url.searchParams.get('project_id'), description: url.searchParams.get('description'), tags: url.searchParams.get('tags'),
      }, { stored, mime: TYPES[ext], size: buf.length });
    } catch (e) { fs.rmSync(path.join(uploads, stored), { force: true }); throw e; }
  }

  async function api(req, res, url) {
    const [, , a, b, c] = url.pathname.split('/');
    const method = req.method;
    // Custom header forces a CORS preflight, so other websites cannot write to this app.
    if (method !== 'GET' && req.headers['x-classrep'] !== '1') throw new store.HttpError(403, 'Missing request header');
    const body = async (limit = 2e6) => {
      try { return JSON.parse((await readBody(req, limit)).toString() || '{}'); }
      catch (e) { if (e.status) throw e; throw new store.HttpError(400, 'Invalid JSON'); }
    };

    if (a === 'all' && method === 'GET') return json(res, await store.syncNotifications(db));
    if (a === 'upload' && method === 'POST') return json(res, await upload(url, await readBody(req, MAX_UPLOAD)), 201);
    if (a === 'files' && method === 'GET') {
      const d = await store.get(db, 'documents', b), file = path.join(uploads, path.basename(d.stored));
      if (!fs.existsSync(file)) throw new store.HttpError(404, 'The file is missing from disk');
      const inline = url.searchParams.has('preview') && PREVIEW.includes(d.mime);
      return send(res, 200, fs.readFileSync(file), {
        'Content-Type': d.mime,
        // Chrome's built-in PDF viewer does not work under a restrictive CSP.
        ...(d.mime !== 'application/pdf' && { 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'" }),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(d.name)}`,
      });
    }
    if (a === 'backup' && method === 'GET') {
      await store.saveSettings(db, { last_backup: new Date().toISOString() });
      return send(res, 200, JSON.stringify(await store.backup(db, uploads)), { 'Content-Type': 'application/json', 'Content-Disposition': `attachment; filename="classrep-backup-${new Date().toISOString().slice(0, 10)}.json"` });
    }
    if (a === 'restore' && method === 'POST') {
      const dump = await body(200e6);
      fs.writeFileSync(path.join(dataDir, 'before-restore.json'), JSON.stringify(await store.backup(db, uploads)));
      await store.restore(db, uploads, dump);
      return json(res, { ok: true });
    }
    if (a === 'settings' && method === 'PUT') { await store.saveSettings(db, await body(1e6)); return json(res, { ok: true }); }
    if (a === 'categories' && method === 'POST') { const x = await body(); return json(res, { id: await store.addCategory(db, x.scope, x.name) }, 201); }
    if (a === 'categories' && method === 'DELETE') { await store.removeCategory(db, b); return json(res, { ok: true }); }
    if (a === 'notifications' && method === 'POST') { await store.markNotification(db, b, c); return json(res, { ok: true }); }
    if (a === 'action-task' && method === 'POST') return json(res, await store.actionToTask(db, b, Number(c)), 201);
    if (a === 'history' && method === 'POST') { await store.addHistory(db, b, (await body()).note); return json(res, { ok: true }, 201); }
    if (a === 'activity' && method === 'DELETE') { await store.clearActivity(db); return json(res, { ok: true }); }
    if (a === 'vault') {
      if (method === 'POST' || method === 'PUT') return json(res, await store.saveVault(db, b, await body()), 201);
      if (method === 'DELETE') { await store.removeVault(db, b); return json(res, { ok: true }); }
    }
    if (method === 'POST' && a !== 'documents' && !b) return json(res, await store.create(db, a, await body()), 201);
    if (method === 'PUT' && b) return json(res, await store.update(db, a, b, await body()));
    if (method === 'DELETE' && b) {
      const doc = a === 'documents' ? await store.get(db, a, b) : null;
      await store.remove(db, a, b);
      if (doc) fs.rmSync(path.join(uploads, path.basename(doc.stored)), { force: true });
      return json(res, { ok: true });
    }
    throw new store.HttpError(404, 'Not found');
  }

  const server = http.createServer(async (req, res) => {
    try {
      // Reject foreign Host headers (DNS rebinding).
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return send(res, 403, 'Forbidden');
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      const root = path.join(ROOT, 'public');
      const file = path.join(root, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
      const type = STATIC[file.split('.').pop()];
      if (!file.startsWith(root + path.sep) || !type || !fs.existsSync(file)) return send(res, 404, 'Not found');
      send(res, 200, fs.readFileSync(file), { 'Content-Type': type, 'Content-Security-Policy': CSP });
    } catch (e) {
      if (!e.status) console.error(e);
      if (!res.headersSent) json(res, { error: e.status ? e.message : 'Something went wrong on the server' }, e.status || 500);
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 4321;
  let db;
  try {
    db = await (await import('./src/postgres.js')).connect();
    await db.q('SELECT 1 FROM "activity" LIMIT 1');
  } catch (e) {
    const hint = { ERR_MODULE_NOT_FOUND: 'Run "npm install" first.', NO_URL: 'Set DATABASE_URL in your .env file.', ERR_INVALID_URL: 'DATABASE_URL is not a valid connection string. Encode special characters in the password.',
      ENOTFOUND: 'Cannot find the database host. Check your internet and use the "Session pooler" string.', ENETUNREACH: 'Network unreachable. Use the "Session pooler" connection string.',
      ECONNREFUSED: 'Connection refused. Check DATABASE_URL.', '28P01': 'Wrong database password in DATABASE_URL.', '42P01': 'Tables are missing. Run database.sql in the Supabase SQL Editor.' }[e.code];
    console.error(`Could not start: ${hint || e.message}`);
    process.exit(1);
  }
  createApp(path.resolve(ROOT, process.env.DATA_DIR || 'data'), db)
    .on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Is ClassRep OS already running? Otherwise set PORT in .env.` : e); process.exit(1); })
    .listen(port, '127.0.0.1', () => console.log(`ClassRep OS running at http://localhost:${port}`));
}
