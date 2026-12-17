// Supabase / PostgreSQL connection. Exposes the small { q, tx } interface used by db.js.
import fs from 'node:fs';

/** db.js writes "?" placeholders; PostgreSQL wants $1, $2, ... */
export const numbered = sql => { let n = 0; return sql.replace(/\?/g, () => `$${++n}`); };

export async function connect(url = process.env.DATABASE_URL, env = process.env) {
  if (!url) throw Object.assign(new Error('DATABASE_URL is not set'), { code: 'NO_URL' });
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(1082, v => v); // DATE stays "YYYY-MM-DD"
  pg.types.setTypeParser(1700, Number); // NUMERIC (money)
  const local = ['localhost', '127.0.0.1'].includes(new URL(url).hostname);
  // With Supabase's certificate the server is verified; without it the link is encrypted but unverified.
  const ssl = local ? false : env.DB_SSL_CERT ? { ca: fs.readFileSync(env.DB_SSL_CERT, 'utf8') } : { rejectUnauthorized: false };
  if (ssl && !env.DB_SSL_CERT) console.warn('Note: set DB_SSL_CERT in .env to verify the database server (see README).');
  const pool = new pg.Pool({ connectionString: url, ssl, max: 5 });
  pool.on('error', e => console.error('Database connection lost:', e.message));
  const wrap = client => async (sql, params) => (await client.query(numbered(sql), params)).rows;
  return {
    q: wrap(pool),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({ q: wrap(client) });
        await client.query('COMMIT');
        return result;
      } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
      finally { client.release(); }
    },
    close: () => pool.end(),
  };
}
