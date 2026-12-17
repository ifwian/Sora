# Testing summary (version 4, Supabase)

Run on a local **PostgreSQL 16** server (Supabase is PostgreSQL):
- `database.sql` runs cleanly twice; a role named `anon` is refused access to the tables.
- 15 of 15 automated tests pass; a 27-step browser walkthrough passes with no console errors.
- Those runs used a test-only driver built on `psql`, because the `pg` package could not be installed.

**Not tested:** a real Supabase project, the `pg` package and `npm install`, SSL with the certificate, speed over
the internet, Windows, Edge/Firefox, opening exports in Excel or a calendar app.
If setup or a save fails, copy the terminal error.
