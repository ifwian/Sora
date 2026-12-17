# Handoff — ClassRep OS v4.0 (Supabase)

Owner: second-year CS student and class rep; Windows, VS Code, Node.js. Free-tier: be token efficient.
Wants: minimal desktop-only UI in the style of their Keepr screenshots, no sample data, class rep and coding
features, command-based setup (no .bat), one final SQL file (no migrations), Supabase instead of MySQL.
Asked for shadcn/ui: **not used** (package installs blocked); components are hand-built in the same style.

## Stack and layout
Node ≥22.13, Supabase Postgres through `pg` (only dependency), plain ES modules in the browser, no build.
`server.js`, `src/db.js` (data logic; takes `{ q, tx }`, `?` placeholders), `src/postgres.js` (adapter),
`database.sql`, `public/js/`, `tests/app.test.js`. Uploads are local in `data/uploads/`.
New tables: add to `database.sql` (including the RLS and revoke lines) and to `TABLES` in `src/db.js`.

## Database status
Schema verified on local PostgreSQL 16. **Never run against a real Supabase project.** See TESTING.md.

## Commands
`npm install`, `npm start`, `npm test`

## Known bugs
None found in testing.

## Next steps
1. Follow README setup on real Supabase; fix any errors.
2. Automatic daily backup. 3. Single-occurrence edits for repeating events.
4. Optional: Supabase Storage for uploads, so files sync between computers. 5. shadcn/ui port, if wanted.
