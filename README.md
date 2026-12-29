# Line Check

Daily kitchen line check for phones and desktops. Staff tick each item per station (AM and PM),
flag problems with a code, comment and photo, and submit. A manager reviews, verifies or sends
back, and manages the items, pictures, stations and team.

**History** (everyone) lists every checked item with filters for dates, shift, station, item,
person, review state (including send-backs), tag, result code, comments and photos. Managers can
download the filtered range as an Excel workbook (exceljs), a PDF report (pdfkit) or CSV, tag
individual items, and leave notes on them that staff can reply to.

One Node process serves the API and the web app. The data is in a Postgres database and the
photos in a private Storage bucket, both on Supabase; nothing is kept on the server itself.

## Run it

```bash
cp .env.example .env # then fill in the database details
npm install
npm run build
npm start            # http://localhost:3000
```

The tables are created on the first start. They have row level security switched on with no
policies, so only this server can read them; Supabase's public API keys get nothing.

The first start prints a `manager` login with a generated password (or set `ADMIN_PASSWORD`
before the first start). Sign in, then add staff under **Team** — staff use a 4–8 digit PIN.

For development, `npm run dev` runs the API on :3000 and the web app with hot reload on :5173.
`npm test` runs the API tests against the same database, inside a throwaway schema that is
dropped afterwards.

## Settings (environment)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` | — | The Postgres database (or one `DATABASE_URL`) |
| `DATABASE_CA_FILE` | — | Path to the database's CA certificate, to verify the server |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | — | Supabase project and its secret key, for the private `linecheck` photo bucket |
| `ADMIN_PASSWORD` | generated | Password for the first `manager` login (first start only) |
| `TZ_NAME` | `Asia/Kolkata` | Time zone that decides "today" and AM/PM |

## Deploy

Any host that runs a container works (a small VM, Fly.io, Render, Railway).
Serve it over HTTPS — phone cameras and sign-in cookies need it.

```bash
docker build -t line-check .
docker run -d -p 3000:3000 --env-file .env line-check
```

The server keeps no files, so it needs no disk. Supabase's direct database host is
IPv6 only; on a host without IPv6, use the Session pooler address from the Supabase dashboard.

## Item list

The starting list in `server/seed/seed.json` was generated from the Excel workbook with
`python3 scripts/import_excel.py "data/<workbook>.xlsx"`. It is loaded only when the database
is empty; after that, manage items in the app. The same file holds the starting result codes and tags.
