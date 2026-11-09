# Phase 8 — Running the pilot from this Mac

For now the system runs on this Mac. Staff tablets at the restaurant open it over the internet through a
free, permanent web address. When the restaurant is ready for production, the same system moves to a
rented server (see the end of this guide).

The pilot is **separate from development**:

| | Development | Pilot (real restaurant data) |
|---|---|---|
| Settings file | `.env` | `.env.pilot` |
| Database | `ariyabhavan` | `ariyabhavan_pilot` |
| Address on this Mac | http://localhost:3000 | http://localhost:8080 |
| Backups | `backups/` | `~/AryaBhavanBackups` (every night at 23:45, kept 30 days) |

Changing code does **not** change the pilot until you run `npm run pilot -- deploy`.

---

## Before you start

- **Keep the Mac plugged in, with the lid open,** during restaurant hours. While it is on the charger, it
  will not sleep. Closing the lid always puts it to sleep.
- **After a restart** (for example after a macOS update), sign in to the Mac. The system starts by itself
  after you sign in.
- **PostgreSQL:** in Postgres.app settings, turn on starting automatically at login.
- **If this Mac belongs to your employer,** check that their rules allow running a server and a public
  address on it.
- **If the Mac is off or offline,** staff switch to the **paper tokens** (Phase 6) and enter them later.
  Nothing is lost.

---

## 1. One-time setup (done)

```bash
npm run pilot -- setup
```

This created `.env.pilot`, copied from `.env`, and the empty pilot database with the 20 tables and the
first admin. You sign in with the same admin email and password as in `.env`, and it then asks you to
choose a new one.

## 2. Start it automatically

```bash
npm run pilot -- install
```

From now on the system:
- starts by itself whenever you sign in to the Mac;
- restarts by itself within 10 seconds if it ever crashes;
- keeps the Mac awake while it is on the charger;
- backs up the data every night at 23:45, and deletes backups older than 30 days.

Check it any time:

```bash
npm run pilot -- status
```

The first time, macOS may ask whether **node** may access the **Desktop** folder. Click **Allow**. If
`status` says NOT RUNNING, look at the log:

```bash
npm run pilot -- logs
```

If the log says "Operation not permitted", go to **System Settings → Privacy & Security → Files and
Folders** (or **Full Disk Access**) and allow **node**. Then run `npm run pilot -- restart`.

## 3. A free permanent web address (Tailscale Funnel)

Tailscale is free for personal use. Its **Funnel** feature gives this Mac a permanent https address,
for example `https://arya-bhavan.tail1234.ts.net`. It works with any internet connection, without changing
the router. Tailscale changes its screens from time to time, so a button may have moved.

1. Install Tailscale from **tailscale.com/download** (Mac). Sign in, for example with Google.
2. In the Tailscale admin website (**login.tailscale.com/admin**):
   - **Machines:** rename this Mac to `arya-bhavan`. This becomes the first part of the address.
   - **DNS:** turn on **MagicDNS** and **HTTPS certificates**.
3. In the Tailscale menu-bar app, turn on the command-line tool if it asks. Then run:
   ```bash
   tailscale funnel --bg 8080
   ```
   If it prints a link to allow Funnel, open it, click Allow, and run the command again.
   It prints your address, for example `https://arya-bhavan.tail1234.ts.net`. `--bg` keeps it on after
   restarts.
4. Open `.env.pilot` and set:
   ```
   APP_URL=https://arya-bhavan.tail1234.ts.net
   ```
   (Use your own address.) Then run `npm run pilot -- restart`. Sign-in cookies switch to secure mode
   automatically when the address starts with https.
5. On each staff tablet, open the address in Chrome or Safari. Then use **Add to Home screen**, so staff
   open it like an app.
6. **For real WhatsApp** (docs/phase7-whatsapp-setup.md), the webhook address is now permanent:
   `https://arya-bhavan.tail1234.ts.net/api/whatsapp/webhook`. You don't need cloudflared any more.

**If Tailscale Funnel is not possible:** ngrok gives one free permanent address
(`something.ngrok-free.app`):
```bash
ngrok http --url=your-name.ngrok-free.app 8080
```
Its free plan shows a warning page once per visit, so Tailscale is nicer for staff.

## 4. Updating the pilot after code changes

```bash
npm run pilot -- deploy
```

This checks the code, runs all tests, builds, backs up the pilot data, updates the database, and restarts.
If any test fails, it stops and the running pilot is not touched. Deploy outside restaurant hours.

## 5. Backups and restore

- **Every night at 23:45:** automatic. If the Mac was asleep then, the backup runs when it wakes.
- **Right now:** `npm run pilot -- backup`
- **Last backup:** shown in **Admin → Restaurant → Connections**. It turns red if there has been no backup
  for 36 hours.
- **Put back an old copy:**
  ```bash
  npm run pilot -- restore ~/AryaBhavanBackups/ariyabhavan-2026-11-20-23-45-00.dump
  ```
  You must type `RESTORE` to confirm. The current data is saved first as `…-before-restore.dump`, so a
  restore can itself be undone.
- **A second copy somewhere else:** copy `~/AryaBhavanBackups` to Google Drive or a pen drive once a
  week. If the Mac is lost, these copies are the only ones left.

## 6. Other commands

| Command | What it does |
|---|---|
| `npm run pilot -- status` | Is it running? Which address? When was the last backup? |
| `npm run pilot -- restart` | Restart the server |
| `npm run pilot -- logs` | Last 60 lines of the server log |
| `npm run pilot -- uninstall` | Stop starting automatically. Data and backups are kept |

If you update Node.js (nvm), run `npm run pilot -- install` again so it uses the new version.

---

## Later: moving to production

When the pilot has gone well, the system moves from this Mac to a rented server (about ₹500–1,000 a month)
or the restaurant's own machine, with a bought web address. The steps are:
1. On the new server, run setup.
2. Restore the latest backup.
3. Point the address at the new server.
4. Update the Meta webhook address.

No customer data is lost.
