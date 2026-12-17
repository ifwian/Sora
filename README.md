# ClassRep OS

A desktop web app for class representative duties, college work and coding projects.
It runs on your computer (Node.js) and stores records in your own **Supabase** database.

## Requirements
- Node.js **22.13 or newer** (`node -v`)
- A free Supabase project and an internet connection

## Setup (once)

**1. Create the tables.** Supabase Dashboard → *SQL Editor* → *New query* → paste all of `database.sql` → **Run**.

**2. Copy your connection string.** Click **Connect** at the top of the dashboard → **Session pooler**.
It looks like `postgresql://postgres.abcd:[YOUR-PASSWORD]@aws-0-region.pooler.supabase.com:5432/postgres`.

**3. In the VS Code terminal, inside the project folder:**
```
npm install
copy .env.example .env
```
(macOS/Linux: `cp .env.example .env`)

**4. Edit `.env`:** paste the string after `DATABASE_URL=` and replace `[YOUR-PASSWORD]` (brackets too).
If the password has symbols such as `@ # / ?`, either URL-encode them (`@` = `%40`, `#` = `%23`) or reset it to
letters and numbers in *Database Settings*.

**5. Recommended:** *Database Settings → SSL Configuration → Download certificate*. Save it in the project folder
as `supabase.crt` and remove the `#` before `DB_SSL_CERT`. Without it the connection is encrypted, but the app
does not verify that it is really talking to Supabase.

## Run
```
npm start
```
Open <http://localhost:4321>. `Ctrl+C` stops it.

## Free plan pausing
Supabase pauses free projects with little activity over a week. The data is kept: open the dashboard and resume
the project, then start the app again.

## Backup and restore
- *Settings → Data → Download backup*: one JSON file with all records and uploaded files. Keep your own copies.
- *Restore* replaces everything, and first saves the current data to `data/before-restore.json`.
- **Uploaded files stay on this computer** in `data/uploads/`, not in Supabase. On a second computer you would see
  the records but not the files; move them with Download backup / Restore.
- Coming from an earlier version of this app: download a backup there, then restore it here.

## Security and privacy
- Your records, including classmates' names, concerns and funds, are stored on Supabase's servers. Keep only what
  you need. Only the **Vault** is encrypted before it leaves the browser; no security audit has been done.
- `.env` holds your database password. Never commit it (it is in `.gitignore`) or share it.
- `database.sql` turns on Row Level Security with no policies, which blocks Supabase's public web API from these
  tables. Keep it on. Do not add policies unless you know why. The app needs no `anon` or `service_role` key.
- The app listens on `127.0.0.1` only and has no login. Do not expose it to a network.

## Tests (optional)
`npm test` runs without a database but skips the database tests. To run them, apply `database.sql` to a
**separate, empty** database and set `TEST_DATABASE_URL` (PowerShell: `$env:TEST_DATABASE_URL="..."`).
