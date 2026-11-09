import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client.js';
import { allocations, floorMeta, restaurantTables, tokens } from '../db/schema.js';
import { checkInvariants } from '../engine/invariants.js';
import type { FloorState, Placement, QueueToken, TokenStatus } from '../engine/types.js';
import { AppError } from '../errors.js';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

const ACTIVE: TokenStatus[] = ['WAITING', 'HELD', 'ARRIVED', 'SEATED'];

/** Serialises every floor change: one at a time, so two staff can never seat on the same seat (Q30). */
export async function lockFloor(tx: Tx) {
  await tx.execute(sql`select pg_advisory_xact_lock(4242)`);
}

export async function floorVersion(db: DbOrTx): Promise<number> {
  const [row] = await db.select().from(floorMeta).where(eq(floorMeta.id, 1));
  return row?.version ?? 0;
}

/** Loads the floor and active queue as an engine state. Token rows are returned for display. */
export async function loadFloor(db: DbOrTx) {
  const tableRows = await db.select().from(restaurantTables);
  const allocRows = await db.select().from(allocations).where(isNull(allocations.endedAt));
  const allocTokenIds = allocRows.map((a) => a.tokenId);
  const reservedIds = tableRows.flatMap((t) => (t.reservedForTokenId ? [t.reservedForTokenId] : []));
  const extraIds = [...allocTokenIds, ...reservedIds];
  const tokenRows = await db
    .select()
    .from(tokens)
    .where(extraIds.length ? or(inArray(tokens.status, ACTIVE), inArray(tokens.id, extraIds)) : inArray(tokens.status, ACTIVE));

  const state: FloorState = {
    tables: tableRows.map((t) => ({
      id: t.id,
      number: t.number,
      capacity: t.capacity as 4 | 6,
      active: t.active,
      locked: t.lockedAt !== null,
      manualOccupied: t.manualOccupiedAt !== null,
      reservedFor: t.reservedForTokenId,
    })),
    tokens: tokenRows.map(
      (t): QueueToken => ({
        id: t.id,
        number: t.number,
        partySize: t.partySize,
        sharing: t.sharing,
        status: t.status,
        queuedAt: t.queuedAt.getTime(),
        arrivedAt: t.arrivedAt?.getTime() ?? null,
      }),
    ),
    allocations: allocRows.map((a) => ({ id: a.id, tokenId: a.tokenId, tableId: a.tableId, placement: a.placement })),
  };
  return { state, tableRows, tokenRows, allocRows };
}

export type PersistContext = {
  /** Staff member, or null for the system (e.g. a customer acting on WhatsApp). */
  actorId: string | null;
  now: Date;
  /** Recorded with cancellations and locks. */
  reason?: string;
  /** Why allocations that disappear in this change ended (default: worked out from the token). */
  endReason?: 'COMPLETED' | 'RELEASED' | 'MOVED' | 'CANCELLED';
};

/**
 * Saves the difference between two engine states. Refuses (and rolls back) if the
 * new state breaks a floor rule that the old state did not.
 */
export async function persistChange(tx: Tx, before: FloorState, after: FloorState, ctx: PersistContext) {
  const known = new Set(checkInvariants(before));
  const fresh = checkInvariants(after).filter((p) => !known.has(p));
  if (fresh.length > 0) throw new AppError(409, 'FLOOR_RULE_BROKEN', fresh.join('; '), { problems: fresh });

  const { actorId, now } = ctx;
  let floorChanged = false;

  // Tables: lock, manual occupancy, big-group hold.
  const beforeTables = new Map(before.tables.map((t) => [t.id, t]));
  for (const t of after.tables) {
    const b = beforeTables.get(t.id)!;
    const set: Partial<typeof restaurantTables.$inferInsert> = {};
    if (b.locked !== t.locked) {
      Object.assign(set, t.locked
        ? { lockedAt: now, lockedBy: actorId, lockReason: ctx.reason ?? null }
        : { lockedAt: null, lockedBy: null, lockReason: null });
    }
    if (b.manualOccupied !== t.manualOccupied) {
      Object.assign(set, t.manualOccupied
        ? { manualOccupiedAt: now, manualOccupiedBy: actorId }
        : { manualOccupiedAt: null, manualOccupiedBy: null });
    }
    if (b.reservedFor !== t.reservedFor) {
      Object.assign(set, t.reservedFor
        ? { reservedForTokenId: t.reservedFor, reservedAt: now, reservedBy: actorId }
        : { reservedForTokenId: null, reservedAt: null, reservedBy: null });
    }
    if (Object.keys(set).length > 0) {
      await tx.update(restaurantTables).set(set).where(eq(restaurantTables.id, t.id));
      floorChanged = true;
    }
  }

  // Tokens: status, arrival, party details.
  const beforeTokens = new Map(before.tokens.map((t) => [t.id, t]));
  for (const t of after.tokens) {
    const b = beforeTokens.get(t.id);
    if (!b) continue;
    const set: Partial<typeof tokens.$inferInsert> = {};
    if (b.status !== t.status) {
      set.status = t.status;
      if (t.status === 'SEATED') Object.assign(set, { seatedAt: now, seatedBy: actorId });
      if (t.status === 'COMPLETED') set.completedAt = now;
      if (t.status === 'CANCELLED') Object.assign(set, { cancelledAt: now, cancelledBy: actorId, cancelReason: ctx.reason ?? null });
    }
    if (b.arrivedAt !== t.arrivedAt && t.arrivedAt !== null) Object.assign(set, { arrivedAt: new Date(t.arrivedAt), arrivedBy: actorId });
    if (b.partySize !== t.partySize) set.partySize = t.partySize;
    if (b.sharing !== t.sharing) set.sharing = t.sharing;
    if (Object.keys(set).length > 0) {
      await tx.update(tokens).set({ ...set, updatedAt: now }).where(eq(tokens.id, t.id));
    }
  }

  // Allocations: end the ones that disappeared, insert the new ones.
  const afterIds = new Set(after.allocations.map((a) => a.id));
  const beforeIds = new Set(before.allocations.map((a) => a.id));
  const afterTokens = new Map(after.tokens.map((t) => [t.id, t]));
  for (const a of before.allocations) {
    if (afterIds.has(a.id)) continue;
    const tokenAfter = afterTokens.get(a.tokenId);
    const endReason =
      ctx.endReason ??
      (tokenAfter?.status === 'COMPLETED' ? 'COMPLETED' : tokenAfter?.status === 'CANCELLED' ? 'CANCELLED' : 'RELEASED');
    await tx
      .update(allocations)
      .set({ endedAt: now, endedBy: actorId, endReason })
      .where(and(eq(allocations.id, a.id), isNull(allocations.endedAt)));
    floorChanged = true;
  }
  const inserted: { tokenId: string; tableId: number; placement: Placement }[] = [];
  for (const a of after.allocations) {
    if (beforeIds.has(a.id)) continue;
    inserted.push({ tokenId: a.tokenId, tableId: a.tableId, placement: a.placement });
  }
  if (inserted.length > 0) {
    await tx.insert(allocations).values(inserted.map((a) => ({ ...a, createdBy: actorId, createdAt: now })));
    floorChanged = true;
  }

  if (floorChanged) {
    await tx
      .insert(floorMeta)
      .values({ id: 1, version: 1 })
      .onConflictDoUpdate({ target: floorMeta.id, set: { version: sql`${floorMeta.version} + 1` } });
  }
  return { floorChanged };
}
