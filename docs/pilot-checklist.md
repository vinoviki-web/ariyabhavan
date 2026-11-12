# Pilot checklist: slow start (print this)

**Week 1:** quiet times only, for example weekday lunch, 12:00–15:00. Keep paper tokens ready as a backup.
**Week 2:** all day, but only if week 1 passes the check at the bottom.

> **WhatsApp for customers** needs the restaurant's own WhatsApp number (Phase 7, part D). Until that is
> live, run the pilot with **walk-ins only**. When staff add a walk-in, they choose **No** for WhatsApp
> updates.

---

## The day before the first pilot day

- [ ] `npm run pilot -- status`: everything is installed, health is OK, and the address is the https one.
- [ ] Every staff tablet opens the address and can sign in. Each staff member has their own account
      (**Admin → Staff**).
- [ ] **Admin → Restaurant:** name and opening hours are correct. **Table sharing** is on or off, as
      decided.
- [ ] **Admin → Tables:** the 20 tables match the real floor.
- [ ] Print the paper token sheet (**Paper tokens → Print paper sheet**), about 50 numbers.
- [ ] Rehearsal: 15 minutes with staff using made-up customers. Then put the clean data back:
      take a backup **before** the rehearsal (`npm run pilot -- backup`) and restore it **after**
      (`npm run pilot -- restore …`).
- [ ] Every staff member has read the staff guide (docs/staff-guide.md).

## Every pilot day

**Before opening**
- [ ] The Mac is on, on the charger, lid open, and connected to the internet.
- [ ] `npm run pilot -- status` says health OK.
- [ ] The tablets show the dashboard. All tables are free, except any that really are occupied.
- [ ] At least one tablet shows the **host screen** and stays on it all day. Without an open host screen,
      WhatsApp stops giving tokens after 3 minutes. **Admin → WhatsApp → WhatsApp registration** should
      say **Open**.
- [ ] The paper sheet and a pen are at the entrance.

**During service**
- [ ] Every party gets a token, even if a table is free right away.
- [ ] Tap **Complete dining** for each group as soon as it leaves (at a shared table, one group at a time).
- [ ] If the screen freezes or the internet goes down for more than 2 minutes, switch to paper. Enter
      those tokens later in **Paper tokens**.
- [ ] Write down anything strange in the log below, with the time.

**After closing**
- [ ] **Admin → End of day:** sort out any tokens still active, then **Close the day**.
- [ ] Look at **Admin → Reports** for the day. Note the parties served and the average wait in the log.
- [ ] Leave the Mac on and charging overnight, so the 23:45 backup runs.

## Daily log

| Date | Hours used | Parties | Avg wait | Paper used? | Problems / staff comments |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |

## End of week 1: go to all-day use only if every box is ticked

- [ ] No token was lost or given the same number twice.
- [ ] Staff could do every step without help by day 3.
- [ ] Paper backup was needed at most once, and the tokens were entered afterwards without problems.
- [ ] Waits on the dashboard roughly match what customers really waited.
- [ ] A backup appears in **Admin → Restaurant → Connections** for every night.

If a box is not ticked, keep quiet-hours use for another week and tell Claude what went wrong.
