# Arya Bhavan Queue

WhatsApp queue and intelligent seating system for Nagerkovil Arya Bhavan, Coimbatore.
Customers join by WhatsApp (or staff register walk-ins), and staff confirm table
allocations suggested by the seating engine on a live dashboard.

Discovery and workflow documents: https://claude.ai/artifact/4G2C8vqww1QMT1p15obFXY

## Layout

| Folder | What |
| --- | --- |
| `server/` | Node.js + TypeScript API (Fastify, PostgreSQL via Drizzle) |
| `server/drizzle/` | Database migrations (generated with `npm run db:generate -w server`) |
| `server/test/` | Integration tests against a real `ariyabhavan_test` database |
| `web/` | Staff and admin dashboard (React + Vite + Mantine) |

## First-time setup

Needs Node.js 22+ and PostgreSQL running on `localhost:5432` (Postgres.app works).

```bash
npm install
cp .env.example .env        # then edit the seed admin email and password
npm run db:migrate
npm run db:seed             # 20 tables (1–10 four-seaters, 11–20 six-seaters) + first admin
```

The first admin must change their password on first sign-in.

## Running

```bash
npm run build -w web        # build the dashboard once; the server serves it
npm run dev:server          # http://localhost:3000
```

For live dashboard editing, run `npm run dev:web` as well and open http://localhost:5173
(it forwards `/api` to the server on port 3000).

## Tests and checks

```bash
npm test                    # creates/migrates ariyabhavan_test automatically
npm run typecheck
```

## Build phases

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Foundations: project, database, 20-table floor, staff login, tests | Done |
| 1 | Queue engine + allocation engine with scenario tests | Next |
| 2 | Staff dashboard: queue, allocation, table states, walk-ins, live updates | |
| 3 | WhatsApp bot on the built-in simulator (Tamil + English) | |
| 4 | Admin: staff accounts, hours, emergency closure, end of day, audit log | |
| 5 | Reports: daily/weekly/monthly, PDF and Excel | |
| 6 | Offline paper entry and reconciliation, concurrency hardening | |
| 7 | Real WhatsApp (Meta Cloud API test number, then live number) | |
| 8 | Pilot at the restaurant | |
