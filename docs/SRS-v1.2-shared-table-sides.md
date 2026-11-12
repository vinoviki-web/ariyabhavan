# SRS v1.2 update: shared tables, independent side release

**Project:** Ariyabhavan Queue Management and Intelligent Seating System
**Version:** 1.2 – change to SRS v1.1 (Approval Copy, Revision 3, 08 November 2026)
**Date:** 12 November 2026
**Status:** Decisions S1–S5 approved by the product owner on 12 November 2026. This document is awaiting the product owner's review.
**Decision source:** product owner, "Shared Table Independent Side Release", decisions 1–5

## About this document

This project has no full copy of the SRS. The base document is `SRS-v1.1-approval.md`, which is kept in the
separate `ariyabhavan-v2` project. As the product owner decided on 12 November 2026, this file records the
changes here instead of editing that file. **v1.1 plus this file together make up SRS v1.2.**

- Every requirement in v1.1 that is not named below is unchanged.
- Existing requirement IDs are kept. Changed requirements are marked *(v1.2 – S\<n\>)*.
- New requirements are numbered **FR-128 to FR-134**, the next free numbers after FR-127.
- The code in this project refers to the original decisions as Q-numbers. The matching ones here are **Q26
  and Q27** (freeing tables), Q6 (staff confirm suggestions), Q7 and Q14 (sharing) and Q29 (FIFO). Each
  requirement below lists both sets of IDs.

## Change log (v1.1 → v1.2)

| Decision | Summary | Requirements changed or added |
|---|---|---|
| S1 | Only groups that agreed to share may take a freed side | FR-130 (new); FR-026, FR-027 unchanged |
| S2 | The system suggests; staff confirm; FIFO among eligible groups | FR-131 (new); FR-033, FR-037, FR-056 unchanged |
| S3 | Each seated group has its own Complete dining action | FR-045, FR-046 (changed); FR-128 (new) |
| S4 | A freed side stays available, even with nobody waiting | FR-129, FR-132 (new); FR-043 unchanged |
| S5 | The table resets when both sides are empty | FR-133 (new); FR-041 unchanged |
| S1–S5 | Audit and real-time updates for side release | FR-134 (new) |
| S3 | Business rule 12, status model §7.5 | Changed |

**Superseded from v1.1:** decision **F4** said shared tables become available only after both groups leave,
and individual departures are not tracked. S3–S5 replace it. FR-045, FR-046, business rule 12 and the §7.5
bullet that relied on F4 are reworded below.

**Not decided:** what happens after an accidental Complete dining tap. This is product-owner question 6:
whether to confirm first, and whether to allow undo. This update does **not** decide it. See "Open question".

---

## §5.3 Intelligent Seating Allocation: added

**FR-130** *(new – S1; Q7, Q14)*: When a side becomes available while the opposite side is occupied or
held, it shall be recommended **only** to a waiting group that agreed to share when it registered, on
WhatsApp or as a walk-in. The group must also fit one side under FR-026 and FR-027: 1–2 people on a
four-seater side, 1–3 people on a six-seater side.
- A group that chose **no sharing** shall never be recommended for that side.
- The system shall not change any customer's sharing preference to make them eligible. A preference changes
  only through the existing staff-approved change process (FR-107).

**FR-131** *(new – S2; Q6, Q29)*: The recommendation for an available side shall follow FIFO among
**eligible** groups only (business rules 1 and 3).
- The oldest waiting group that is eligible under FR-130 is recommended first.
- An older group that is not eligible (no sharing, or too large for one side) keeps its place in the queue,
  but does not block a later eligible group from that side.
- The recommendation shall appear as a staff-facing suggestion. The allocation shall happen **only** when staff
  confirm it (FR-037, FR-038). The system shall never seat or hold a group on that side without staff
  confirmation.
- On confirmation, the system shall check again, in the same transaction, that the side is still available
  and that the group is still waiting and eligible. If either has changed, the confirmation is refused and
  nothing is allocated.
- When two staff confirm allocations for the same side at the same moment, only one shall succeed (FR-056).

## §5.4 Allocation Confirmation and Table Lifecycle: changed and added

**FR-045** *(v1.2 – S3; replaces the v1.1 F4 wording; Q26, Q27)*: Each group at a shared table shall finish
independently. A shared table shall remain **partially occupied**, and not AVAILABLE as a whole, while at least
one of its sides is occupied or held. Individual group departures **shall** be tracked.

**FR-046** *(v1.2 – S3, S5; replaces the v1.1 F4 wording)*: Staff shall release a group's seating through that
group's own Complete dining action (FR-128). A shared table becomes AVAILABLE as a whole only when both sides
are empty (FR-133). The existing whole-table release, "mark available" (FR-041), remains for a table that was
occupied without a token (business rule 13). A whole-table party is completed through its own Complete dining
action, which frees the whole table.

**FR-128** *(new – S3)*: Every seated token shall have its own **Complete dining** action. For example, table 1
has token 22 on side A and token 23 on side B. When staff complete dining for token 22:
1. Token 22 shall become COMPLETED and leave the active seated list.
2. Only the seating allocated to token 22 shall be released. Here, that is side A, which becomes available at
   once (FR-129).
3. Side B shall keep its occupant, token 23, and its state, unchanged.
4. Table 1 shall not be treated as AVAILABLE as a whole while side B is occupied.

The action shall work on the token's own allocation, never on the whole table. Completing one token shall never
release another token's side. Complete dining shall be refused, with nothing changed, for a token that is not
seated. A group of 7 or more seated on joined whole tables frees all of its tables at once.

**FR-129** *(new – S4)*: A side released while the opposite side is still occupied or held shall stay
**available for sharing** (business state SHARING_PENDING, shown to staff as "Open to a sharer"), whether or
not an eligible group is waiting.
- The system shall not wait for the other side to become empty before offering the released side.
- No hold, timer, countdown or automatic expiry shall be created for that side (FR-043, business rule 6).

**FR-132** *(new – S4)*: The recommendation shall be evaluated again whenever the floor or the queue changes.
When a new eligible group joins the queue, by WhatsApp or as a walk-in, while a side is available, the system
shall recommend that side to them under FR-130 and FR-131. Staff then confirm it (FR-131).

**FR-133** *(new – S5)*: When the second group at a shared table completes dining and both sides are empty, the
table shall return to its normal AVAILABLE state.
- No sharing association, partner link or side state shall remain from the previous groups.
- The normal seating rules (FR-025 to FR-031) apply to the table again. For example, it may be recommended
  whole to a group of 3 or 4, or a side of it to a new sharing group.

## §5.9 Dashboard and §5.10 Audit History: added

**FR-134** *(new – S1–S5; FR-087, FR-096)*:
- Each Complete dining action shall be recorded in the audit history. The record holds the token, the staff
  member, the time, and exactly which seating was released (table and side).
- Each confirmed allocation of a released side shall be recorded with its table and side.
- All signed-in dashboards shall show the new state of both sides without a page refresh, using the existing
  real-time update.

## §6 Business Rules: changed

12. *(v1.2 – S3, S5; replaces the v1.1 F4 wording)* Each group at a shared table finishes independently, and its
    side becomes available to a group that agreed to share. The table becomes AVAILABLE as a whole only when both
    sides are empty.

The other business rules are unchanged. Rules 1, 3, 4, 6 and 9 apply directly to released sides.

## §7.5 Status-model constraints: changed

- ~~A shared table stays unavailable until both groups have left and staff release it (FR-045, FR-046).~~
  *(v1.2 – S3–S5)* A shared table is partially occupied while either side is used. A released side is
  SHARING_PENDING. The table is AVAILABLE only when both sides are empty (FR-045, FR-128, FR-129, FR-133).

---

## Acceptance scenario (FR-128 to FR-133)

| Step | Action | Expected result |
|---|---|---|
| 0 | Table 1: token 22 on side A and token 23 on side B, both seated. | Table SHARED (partially occupied). |
| 1 | Staff complete dining for token 22. | Token 22 COMPLETED. Side A available for sharing. Side B still occupied by token 23. Table not AVAILABLE. |
| 2 | Nobody eligible is waiting. | Side A stays available. Nothing is allocated. No timer. |
| 3 | A new group that agreed to share joins the queue. | The system suggests side A of table 1 for that group. |
| 4 | Staff confirm the suggestion. | The new group is allocated to side A. Side B still has token 23. |
| 5 | Token 23 completes dining. | Side B available for sharing. Side A keeps the new group. Table still partially occupied. |
| 6 | The new group completes dining. | Both sides empty. Table AVAILABLE, with no sharing state left. Normal seating rules resume. |

## Traceability

| Requirement | How the code meets it | Tests |
|---|---|---|
| FR-128 | `completeToken` in `server/src/engine/lifecycle.ts`; `completeDining` in `server/src/floor/service.ts`; `POST /api/tokens/:id/complete`; the Complete dining buttons in `web/src/floor/TokenPanel.tsx` and `TablePanel.tsx` | `server/test/engine/side-release.test.ts`, `server/test/side-release.test.ts`, plus the existing completion tests |
| FR-129, FR-133 | The table and side state is worked out from the active allocations each time (`deriveTableStates` in `server/src/engine/floor.ts`), so no shared-table state is stored that could go stale | same |
| FR-130, FR-131 | `preferences`, `suggest` and `validateAllocation` in `server/src/engine/allocate.ts`: only a sharing group that fits may take a pending side; FIFO, skipping ineligible groups | same |
| FR-131 (concurrency) | `allocate` in `server/src/floor/service.ts` runs under a floor lock (`pg_advisory_xact_lock`) and checks the allocation again; the database allows one active party per table side (`allocations_active_seat_uq`) | `server/test/side-release.test.ts` |
| FR-132 | Suggestions are worked out again for every floor view, after every change | same |
| FR-134 | Audit actions `TOKEN_COMPLETED` (with the freed table and side) and `SUGGESTION_CONFIRMED` / `TABLE_ALLOCATED` (with the table and side); the `floor:changed` real-time event | same |

## Open question (not part of this update)

**Question 6, an accidental Complete dining tap, is not decided.** The current behaviour is unchanged by this
update. Both Complete dining buttons ask for one confirmation ("Token N finished dining?" → "Yes, they have
left"). There is no undo. A COMPLETED token cannot be given a table again. A group completed by mistake has
to be registered again as a new token, and its released side may already have been suggested to someone else.
