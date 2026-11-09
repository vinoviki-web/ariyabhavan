import { and, eq, inArray, sql } from 'drizzle-orm';
import { recordAudit } from '../audit.js';
import type { Db } from '../db/client.js';
import { allocations, dailyCounters, tokens } from '../db/schema.js';
import { applyAllocation, validateAllocation } from '../engine/allocate.js';
import { cancelToken, seat } from '../engine/lifecycle.js';
import { AppError, conflict } from '../errors.js';
import { normalizeIndianMobile } from './phone.js';
import { sharingEnabled, type Actor, type PlacementInput } from './service.js';
import { loadFloor, lockFloor, persistChange } from './store.js';
import { businessDate } from './time.js';

/** What happened to a paper customer by the time the internet came back. */
export type PaperOutcome =
  | { kind: 'WAITING' }
  | { kind: 'SEATED'; placements: PlacementInput[]; seatedAt: Date }
  | { kind: 'LEFT'; placements: PlacementInput[]; seatedAt: Date; leftAt: Date }
  | { kind: 'CANCELLED'; at?: Date };

export type PaperEntry = {
  paperRef: string;
  arrivedAt: Date;
  phone: string;
  partySize: number;
  sharing: boolean;
  name?: string | null;
  outcome: PaperOutcome;
  /** How to handle a customer who already has an active token (e.g. also joined on WhatsApp). */
  resolveDuplicate?: 'KEEP_EXISTING' | 'KEEP_PAPER';
};

const ACTIVE = ['WAITING', 'HELD', 'ARRIVED', 'SEATED'] as const;

/**
 * Typing paper entries back in after an outage (Q66, Q67). Each entry is one
 * locked transaction: duplicate checks, then the token is created in its true
 * arrival order and brought to the state it reached on paper. Live tables are
 * checked before anyone is placed on them; people who already left are kept as
 * history only and never touch the live floor.
 */
export class OfflineEntryService {
  constructor(
    private readonly db: Db,
    private readonly onChange: () => void = () => {},
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async enter(actor: Actor, entry: PaperEntry) {
    const now = this.clock();
    const phone = normalizeIndianMobile(entry.phone);
    if (!phone) throw new AppError(400, 'INVALID_PHONE', 'Enter a 10-digit Indian mobile number');
    const paperRef = entry.paperRef.trim().toUpperCase();
    if (!paperRef) throw new AppError(400, 'PAPER_REF_REQUIRED', 'Enter the paper number (e.g. P-07)');
    checkTimes(entry, now);

    const result = await this.db.transaction(async (tx) => {
      await lockFloor(tx);
      const day = businessDate(entry.arrivedAt);

      // The same paper row typed twice.
      const [sameRef] = await tx
        .select({ number: tokens.number })
        .from(tokens)
        .where(and(eq(tokens.businessDate, day), eq(tokens.paperRef, paperRef)));
      if (sameRef) throw conflict('PAPER_REF_ALREADY_ENTERED', `${paperRef} was already entered as token ${sameRef.number}`, { tokenNumber: sameRef.number });

      // The same customer already in the system (Q66: check for duplicate registrations).
      const [existing] = await tx
        .select()
        .from(tokens)
        .where(and(eq(tokens.phone, phone), inArray(tokens.status, [...ACTIVE])));
      if (existing) {
        if (!entry.resolveDuplicate) {
          throw conflict('POSSIBLE_DUPLICATE', `This number already has token ${existing.number}`, {
            existing: {
              number: existing.number,
              source: existing.source,
              status: existing.status,
              joinedAt: existing.queuedAt.toISOString(),
            },
            // Whoever joined first keeps their place.
            suggestion: existing.queuedAt <= entry.arrivedAt ? 'KEEP_EXISTING' : 'KEEP_PAPER',
          });
        }
        if (entry.resolveDuplicate === 'KEEP_EXISTING') {
          await recordAudit(tx, {
            actorId: actor.id,
            action: 'OFFLINE_ENTRY_SKIPPED_DUPLICATE',
            entityType: 'token',
            entityId: existing.id,
            details: { number: existing.number, paperRef },
          });
          return { skipped: true as const, keptTokenNumber: existing.number };
        }
        // KEEP_PAPER: cancel the system token as a duplicate, freeing any table it held.
        if (existing.status === 'SEATED') {
          throw conflict('DUPLICATE_IS_SEATED', `Token ${existing.number} is seated; sort this out at the table first`);
        }
        const { state } = await loadFloor(tx);
        const r = cancelToken(state, existing.id, now.getTime(), { releaseTable: true });
        if (!r.ok) throw conflict('NOT_ALLOWED', r.error);
        await persistChange(tx, state, r.state, { actorId: actor.id, now, reason: `Duplicate of paper entry ${paperRef}` });
      }

      const [counter] = await tx
        .insert(dailyCounters)
        .values({ businessDate: day, lastNumber: 1 })
        .onConflictDoUpdate({ target: dailyCounters.businessDate, set: { lastNumber: sql`${dailyCounters.lastNumber} + 1` } })
        .returning();
      const o = entry.outcome;
      const [token] = await tx
        .insert(tokens)
        .values({
          businessDate: day,
          number: counter!.lastNumber,
          phone,
          name: entry.name?.trim() || null,
          partySize: entry.partySize,
          sharing: entry.partySize <= 3 ? entry.sharing : false,
          source: 'OFFLINE',
          paperRef,
          // Q67: queue order follows when the customer actually arrived.
          queuedAt: entry.arrivedAt,
          status: o.kind === 'LEFT' ? 'COMPLETED' : o.kind === 'CANCELLED' ? 'CANCELLED' : 'WAITING',
          arrivedAt: entry.arrivedAt,
          arrivedBy: actor.id,
          ...(o.kind === 'LEFT' ? { seatedAt: o.seatedAt, seatedBy: actor.id, completedAt: o.leftAt } : {}),
          ...(o.kind === 'CANCELLED'
            ? { cancelledAt: o.at ?? entry.arrivedAt, cancelledBy: actor.id, cancelReason: 'Left before being seated (paper)' }
            : {}),
          milestonesSent: [5, 3, 1],
          createdBy: actor.id,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      if (o.kind === 'LEFT' && o.placements.length > 0) {
        // History only: where they sat, for reports. Never placed on the live floor.
        await tx.insert(allocations).values(
          o.placements.map((p) => ({
            tokenId: token!.id,
            ...p,
            createdBy: actor.id,
            createdAt: o.seatedAt,
            endedAt: o.leftAt,
            endedBy: actor.id,
            endReason: 'COMPLETED' as const,
          })),
        );
      }

      if (o.kind === 'SEATED') {
        // Q67: verify the table is free in the system before seating them there.
        const { state } = await loadFloor(tx);
        const v = validateAllocation(state, token!.id, o.placements, { sharingEnabled: await sharingEnabled(tx) });
        if (!v.ok) throw conflict('TABLE_CONFLICT', v.errors.join('; '), { errors: v.errors });
        const held = applyAllocation(
          state,
          o.placements.map((p, i) => ({ id: `paper-${token!.id}-${i}`, tokenId: token!.id, ...p })),
        );
        const seated = seat(held, token!.id, o.seatedAt.getTime());
        if (!seated.ok) throw conflict('NOT_ALLOWED', seated.error);
        await persistChange(tx, state, seated.state, { actorId: actor.id, now });
        // Record the real times from the paper sheet, not the time of typing.
        await tx.update(tokens).set({ seatedAt: o.seatedAt }).where(eq(tokens.id, token!.id));
        await tx.update(allocations).set({ createdAt: o.seatedAt }).where(eq(allocations.tokenId, token!.id));
      }

      await recordAudit(tx, {
        actorId: actor.id,
        action: 'TOKEN_REGISTERED_OFFLINE',
        entityType: 'token',
        entityId: token!.id,
        details: { number: token!.number, paperRef, outcome: o.kind, partySize: entry.partySize },
      });
      return { skipped: false as const, token: { id: token!.id, number: token!.number }, outcome: o.kind };
    });
    this.onChange();
    return result;
  }

  /** Paper entries typed in for a day, to tick off against the sheet. */
  async list(day: string) {
    return this.db
      .select({
        id: tokens.id,
        number: tokens.number,
        paperRef: tokens.paperRef,
        partySize: tokens.partySize,
        status: tokens.status,
        queuedAt: tokens.queuedAt,
      })
      .from(tokens)
      .where(and(eq(tokens.businessDate, day), eq(tokens.source, 'OFFLINE')))
      .orderBy(tokens.queuedAt);
  }
}

function checkTimes(entry: PaperEntry, now: Date) {
  const bad = (message: string) => new AppError(400, 'INVALID_TIME', message);
  const t = now.getTime();
  if (entry.arrivedAt.getTime() > t) throw bad('Arrival time is in the future');
  if (t - entry.arrivedAt.getTime() > 24 * 3600_000) throw bad('Arrival time is more than a day ago');
  if (!Number.isInteger(entry.partySize) || entry.partySize < 1 || entry.partySize > 30) {
    throw new AppError(400, 'INVALID_PARTY_SIZE', 'Party size must be between 1 and 30');
  }
  const o = entry.outcome;
  if (o.kind === 'SEATED' || o.kind === 'LEFT') {
    if (o.placements.length === 0 && o.kind === 'SEATED') throw new AppError(400, 'TABLE_REQUIRED', 'Choose the table they are sitting at');
    if (o.seatedAt < entry.arrivedAt) throw bad('Seated time is before arrival time');
    if (o.seatedAt.getTime() > t) throw bad('Seated time is in the future');
  }
  if (o.kind === 'LEFT') {
    if (o.leftAt < o.seatedAt) throw bad('Left time is before seated time');
    if (o.leftAt.getTime() > t) throw bad('Left time is in the future');
  }
  if (o.kind === 'CANCELLED' && o.at && (o.at < entry.arrivedAt || o.at.getTime() > t)) throw bad('Leaving time must be between arrival and now');
}
