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
| `server/src/engine/` | Queue and seating rules (pure logic, no database) |
| `server/src/whatsapp/` | WhatsApp bot, Tamil/English texts (`texts.ts`, needs native review), notifications, outbox, simulator gateway |
| `server/src/admin/` | Admin operations: staff, settings, emergency, end of day, audit queries |
| `server/src/reports/` | Report calculations, saved snapshots, PDF and Excel exports |
| `server/src/floor/` | Staff actions on the queue and floor: one transaction per action, floor lock, audit, live updates |
| `server/test/` | Integration tests against a real `ariyabhavan_test` database; `test/engine/` holds the seating scenarios and simulated evenings |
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
npm run report -w server    # regenerates docs/phase1-seating-report.md
```

## If the internet goes down (Q66–Q68)

1. The host screen turns red: "Connection lost — switch to the paper sheet". Keep printed sheets at the
   entrance (host screen → **Paper tokens** → **Print paper sheet**).
2. Give each new customer the next paper number (P-01, P-02…) and fill in the row.
3. WhatsApp stops giving new tokens by itself after 3 minutes with no staff screen online, and tells
   customers to register at the entrance. It resumes when a screen reconnects.
4. When the connection is back, open **Paper tokens** and type in every row. People are queued by the
   time they really came; tables are checked before anyone is seated; if a mobile number already has a
   token, you choose which one to keep (the one who came first is suggested).

## Backups

```bash
npm run db:backup           # saves backups/ariyabhavan-<date-time>.dump (needs pg_dump on PATH)
pg_restore --clean --if-exists -d postgres://localhost:5432/ariyabhavan backups/<file>.dump
```

## Build phases

| Phase | Scope | Status |
| --- | --- | --- |
| 0 | Foundations: project, database, 20-table floor, staff login, tests | Done |
| 1 | Queue engine + allocation engine with scenario tests | Done — see [docs/phase1-seating-report.md](docs/phase1-seating-report.md) |
| 2 | Staff dashboard: queue, allocation, table states, walk-ins, live updates, big-group hold | Done |
| 3 | WhatsApp bot on the built-in simulator (Tamil + English), automatic notifications, change requests | Done |
| 4 | Admin: staff accounts, password reset, settings, tables, queue close, emergency closure, end of day, audit log | Done |
| 5 | Reports: daily/weekly/monthly (saved automatically), on-screen charts, PDF and Excel | Done |
| 6 | Paper mode (printable sheet, entering paper rows, duplicates), WhatsApp auto-pause, stress tests, backups | Done |
| 7 | Real WhatsApp (Meta Cloud API) and real email: code done; setup steps in [docs/phase7-whatsapp-setup.md](docs/phase7-whatsapp-setup.md) | Code done — waiting for your accounts |
| 8 | Pilot from this Mac: always-on service, nightly backups, free https address, pilot checklist and staff guide. See [docs/phase8-pilot.md](docs/phase8-pilot.md), [docs/pilot-checklist.md](docs/pilot-checklist.md), [docs/staff-guide.md](docs/staff-guide.md) | Code done — waiting for install + address |
