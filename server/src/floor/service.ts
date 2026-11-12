import { and, eq, inArray, sql } from 'drizzle-orm';
import { recordAudit } from '../audit.js';
import type { Db } from '../db/client.js';
import { dailyCounters, floorMeta, restaurantTables, settings, suggestionRejections, tokens } from '../db/schema.js';
import { applyAllocation, MAX_AUTO_PARTY_SIZE, validateAllocation } from '../engine/allocate.js';
import { milestonesCoveredAtJoin, queuePositions } from '../engine/queue.js';
import * as life from '../engine/lifecycle.js';
import type { FloorState, Placement } from '../engine/types.js';
import { AppError, conflict, notFound } from '../errors.js';
import { normalizeIndianMobile } from './phone.js';
import { floorVersion, loadFloor, lockFloor, persistChange, type PersistContext, type Tx } from './store.js';
import { businessDate } from './time.js';

export type Actor = { id: string; role: 'ADMIN' | 'STAFF' };
/** null = the system, acting for a customer on WhatsApp. */
export type ActorOrSystem = Actor | null;
export type PlacementInput = { tableId: number; placement: Placement };

type EngineResult = { ok: true; state: FloorState } | { ok: false; error: string };

export type OperatingMode = 'OPEN' | 'CLOSED' | 'EMERGENCY';

export async function operatingMode(db: Db | Tx): Promise<OperatingMode> {
  const [row] = await db.select().from(settings).where(eq(settings.key, 'operatingMode'));
  return (row?.value as OperatingMode | undefined) ?? 'OPEN';
}

export async function sharingEnabled(db: Db | Tx) {
  const [row] = await db.select().from(settings).where(eq(settings.key, 'sharingEnabled'));
  return row ? row.value !== false : true;
}

/**
 * Every staff action on the queue and floor. Each runs in one transaction under
 * the floor lock: load → engine decision → rule check → save → audit. `onChange`
 * is called after commit so open dashboards refresh (Q65).
 */
export class FloorService {
  constructor(
    private readonly db: Db,
    private readonly onChange: () => void = () => {},
    private readonly clock: () => Date = () => new Date(),
  ) {}

  private async mutate<T>(fn: (tx: Tx, now: Date) => Promise<T>): Promise<T> {
    const result = await this.db.transaction(async (tx) => {
      await lockFloor(tx);
      return fn(tx, this.clock());
    });
    this.onChange();
    return result;
  }

  /** Runs one engine step on the locked floor and saves it. */
  private step(
    actor: ActorOrSystem,
    action: string,
    entity: { type: 'token' | 'table' | 'allocation'; id: string | number },
    run: (state: FloorState, now: number, tx: Tx) => EngineResult | Promise<EngineResult>,
    extra: Partial<PersistContext> & { details?: Record<string, unknown> } = {},
  ) {
    return this.mutate(async (tx, now) => {
      const { state } = await loadFloor(tx);
      const r = await run(state, now.getTime(), tx);
      if (!r.ok) throw conflict('NOT_ALLOWED', r.error);
      await persistChange(tx, state, r.state, { actorId: actor?.id ?? null, now, ...extra });
      await recordAudit(tx, {
        actorId: actor?.id ?? null,
        action,
        entityType: entity.type,
        entityId: entity.id,
        details: { ...(extra.reason ? { reason: extra.reason } : {}), ...extra.details },
      });
      return r.state;
    });
  }

  // ── Registration ──────────────────────────────────────────────────────────

  /** Walk-in registered by staff (Q36–Q37), or an offline paper entry typed in later (Q67). */
  async register(
    actor: ActorOrSystem,
    input: {
      phone: string;
      partySize: number;
      sharing: boolean;
      name?: string | null;
      source?: 'WALKIN' | 'OFFLINE' | 'WHATSAPP';
      /** Offline entries: when the customer actually arrived. */
      arrivedAt?: Date;
      paperRef?: string | null;
    },
  ) {
    const phone = normalizeIndianMobile(input.phone);
    if (!phone) throw new AppError(400, 'INVALID_PHONE', 'Enter a 10-digit Indian mobile number');
    if (!Number.isInteger(input.partySize) || input.partySize < 1 || input.partySize > 30) {
      throw new AppError(400, 'INVALID_PARTY_SIZE', 'Party size must be between 1 and 30');
    }
    const source = input.source ?? 'WALKIN';

    return this.mutate(async (tx, now) => {
      const mode = await operatingMode(tx);
      if (mode !== 'OPEN') {
        throw conflict(
          'QUEUE_CLOSED',
          mode === 'EMERGENCY' ? 'Emergency closure is on: no new tokens' : 'The queue is closed for new tokens; an admin can reopen it',
        );
      }
      const [existing] = await tx
        .select({ number: tokens.number, status: tokens.status })
        .from(tokens)
        .where(and(eq(tokens.phone, phone), inArray(tokens.status, ['WAITING', 'HELD', 'ARRIVED', 'SEATED'])));
      if (existing) {
        throw conflict('DUPLICATE_ACTIVE_TOKEN', `This number already has token ${existing.number} (${existing.status})`, {
          tokenNumber: existing.number,
        });
      }
      const day = businessDate(now);
      const [counter] = await tx
        .insert(dailyCounters)
        .values({ businessDate: day, lastNumber: 1 })
        .onConflictDoUpdate({ target: dailyCounters.businessDate, set: { lastNumber: sql`${dailyCounters.lastNumber} + 1` } })
        .returning();
      const queuedAt = source === 'OFFLINE' && input.arrivedAt ? input.arrivedAt : now;
      const [token] = await tx
        .insert(tokens)
        .values({
          businessDate: day,
          number: counter!.lastNumber,
          phone,
          name: input.name?.trim() || null,
          partySize: input.partySize,
          // Sharing only applies to groups that fit one side (1–3 people).
          sharing: input.partySize <= 3 ? input.sharing : false,
          source,
          queuedAt,
          paperRef: input.paperRef?.trim() || null,
          createdBy: actor?.id ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      // The customer is told their position now, so earlier milestones are not repeated later.
      const position = queuePositions((await loadFloor(tx)).state.tokens).get(token!.id) ?? 0;
      await tx.update(tokens).set({ milestonesSent: milestonesCoveredAtJoin(position) }).where(eq(tokens.id, token!.id));
      await recordAudit(tx, {
        actorId: actor?.id ?? null,
        action: source === 'OFFLINE' ? 'TOKEN_REGISTERED_OFFLINE' : source === 'WHATSAPP' ? 'TOKEN_REGISTERED_WHATSAPP' : 'TOKEN_REGISTERED',
        entityType: 'token',
        entityId: token!.id,
        details: { number: token!.number, partySize: token!.partySize, sharing: token!.sharing },
      });
      return { ...token!, position };
    });
  }

  // ── Allocation ────────────────────────────────────────────────────────────

  /**
   * Confirms a suggestion or a manual choice: one token, or a sharing pair, at
   * once (Q6, Q14). Warnings must be acknowledged; errors always block.
   */
  async allocate(
    actor: Actor,
    items: { tokenId: string; placements: PlacementInput[] }[],
    opts: { acknowledgeWarnings?: boolean; fromSuggestion?: boolean } = {},
  ) {
    return this.mutate(async (tx, now) => {
      const { state } = await loadFloor(tx);
      const share = await sharingEnabled(tx);
      let next = state;
      const warnings: string[] = [];
      for (const item of items) {
        const token = next.tokens.find((t) => t.id === item.tokenId);
        if (token && token.status !== 'WAITING') {
          throw conflict('ALREADY_ALLOCATED', `Token ${token.number} has already been given a table`);
        }
        const v = validateAllocation(next, item.tokenId, item.placements, { sharingEnabled: share });
        if (!v.ok) throw conflict('NOT_ALLOWED', v.errors.join('; '), { errors: v.errors });
        warnings.push(...v.warnings);
        next = applyAllocation(
          next,
          item.placements.map((p, i) => ({ id: `new-${item.tokenId}-${i}`, tokenId: item.tokenId, ...p })),
        );
      }
      if (warnings.length > 0 && !opts.acknowledgeWarnings) {
        throw conflict('NEEDS_CONFIRMATION', warnings.join('; '), { warnings });
      }
      await persistChange(tx, state, next, { actorId: actor.id, now });
      for (const item of items) {
        const token = state.tokens.find((t) => t.id === item.tokenId)!;
        await recordAudit(tx, {
          actorId: actor.id,
          action: opts.fromSuggestion ? 'SUGGESTION_CONFIRMED' : 'TABLE_ALLOCATED',
          entityType: 'token',
          entityId: item.tokenId,
          details: {
            number: token.number,
            tables: item.placements.map((p) => ({
              table: state.tables.find((t) => t.id === p.tableId)?.number,
              placement: p.placement,
            })),
            ...(warnings.length ? { warningsAcknowledged: warnings } : {}),
          },
        });
      }
      return { warnings };
    });
  }

  /** Staff reject a suggestion (Q16): the token keeps its place; the reason is recorded. */
  async rejectSuggestion(actor: Actor, input: { tokenIds: string[]; tableId: number; reason: string }) {
    const reason = input.reason.trim();
    if (!reason) throw new AppError(400, 'REASON_REQUIRED', 'Give a reason');
    return this.mutate(async (tx) => {
      const version = await floorVersion(tx);
      await tx.insert(suggestionRejections).values(
        input.tokenIds.map((tokenId) => ({ tokenId, tableId: input.tableId, reason, floorVersion: version, rejectedBy: actor.id })),
      );
      const numbers = await tx.select({ id: tokens.id, number: tokens.number }).from(tokens).where(inArray(tokens.id, input.tokenIds));
      await recordAudit(tx, {
        actorId: actor.id,
        action: 'SUGGESTION_REJECTED',
        entityType: 'table',
        entityId: input.tableId,
        details: { tokens: numbers.map((n) => n.number), reason },
      });
    });
  }

  // ── Token actions ─────────────────────────────────────────────────────────

  arrive = (actor: Actor, tokenId: string) =>
    this.step(actor, 'TOKEN_ARRIVED', { type: 'token', id: tokenId }, (s, now) => life.markArrived(s, tokenId, now));

  seat = (actor: Actor, tokenId: string) =>
    this.step(actor, 'TOKEN_SEATED', { type: 'token', id: tokenId }, (s, now) => life.seat(s, tokenId, now));

  /** Undo an allocation (wrong table etc.); the token goes back to its original place (Q31). */
  release = (actor: Actor, tokenId: string, reason: string) =>
    this.step(actor, 'ALLOCATION_RELEASED', { type: 'token', id: tokenId }, (s, now) => life.releaseAllocation(s, tokenId, now), {
      reason: required(reason),
      endReason: 'RELEASED',
    });

  /**
   * The customer cancels on WhatsApp (Q17). A held table is NOT released: it is
   * flagged on the dashboard for staff to release.
   */
  cancelByCustomer = (tokenId: string) =>
    this.step(
      null,
      'TOKEN_CANCELLED_BY_CUSTOMER',
      { type: 'token', id: tokenId },
      (s, now) => life.cancelToken(s, tokenId, now, { releaseTable: false }),
      { reason: 'Cancelled by the customer on WhatsApp' },
    );

  /** Staff cancel a token; any held table is released in the same step (Q22, Q25). */
  cancel = (actor: Actor, tokenId: string, reason: string) =>
    this.step(
      actor,
      'TOKEN_CANCELLED',
      { type: 'token', id: tokenId },
      (s, now) => life.cancelToken(s, tokenId, now, { releaseTable: true }),
      { reason: required(reason) },
    );

  changeParty = (actor: Actor, tokenId: string, changes: { partySize?: number; sharing?: boolean }, reason: string) =>
    this.step(
      actor,
      'PARTY_CHANGED',
      { type: 'token', id: tokenId },
      (s) => life.changeParty(s, tokenId, normaliseChanges(s, tokenId, changes)),
      { reason: required(reason), details: { changes } },
    );

  async move(
    actor: Actor,
    tokenId: string,
    placements: PlacementInput[],
    changes: { partySize?: number; sharing?: boolean },
    reason: string,
    acknowledgeWarnings = false,
  ) {
    return this.step(
      actor,
      'TOKEN_MOVED',
      { type: 'token', id: tokenId },
      async (s, _now, tx) => {
        const r = life.moveToken(s, tokenId, placements, normaliseChanges(s, tokenId, changes), {
          sharingEnabled: await sharingEnabled(tx),
        });
        if (!r.ok) return r;
        if (r.warnings.length > 0 && !acknowledgeWarnings) {
          throw conflict('NEEDS_CONFIRMATION', r.warnings.join('; '), { warnings: r.warnings });
        }
        return r;
      },
      { reason: required(reason), endReason: 'MOVED', details: { placements, changes } },
    );
  }

  // ── Table actions ─────────────────────────────────────────────────────────

  /** Everyone has left: complete all seated parties at the table and free both sides (Q26, Q27). */
  markAvailable = (actor: Actor, tableId: number) =>
    this.step(actor, 'TABLE_AVAILABLE', { type: 'table', id: tableId }, (s, now) => life.markTableAvailable(s, tableId, now));

  /**
   * One group finished and left: complete only this token and free only its
   * seats. The other group at a shared table stays seated (Q26, Q27; SRS v1.2
   * FR-128). The audit record names exactly which seats were freed (FR-134).
   */
  completeDining(actor: Actor, tokenId: string) {
    return this.mutate(async (tx, now) => {
      const { state } = await loadFloor(tx);
      const token = state.tokens.find((t) => t.id === tokenId);
      const tablesById = new Map(state.tables.map((t) => [t.id, t]));
      const freed = state.allocations
        .filter((a) => a.tokenId === tokenId)
        .map((a) => ({ table: tablesById.get(a.tableId)?.number ?? a.tableId, placement: a.placement }));
      const r = life.completeToken(state, tokenId);
      if (!r.ok) throw conflict('NOT_ALLOWED', r.error);
      await persistChange(tx, state, r.state, { actorId: actor.id, now, endReason: 'COMPLETED' });
      await recordAudit(tx, {
        actorId: actor.id,
        action: 'TOKEN_COMPLETED',
        entityType: 'token',
        entityId: tokenId,
        details: { number: token?.number, tables: freed },
      });
      return r.state;
    });
  }

  occupyManually = (actor: Actor, tableId: number) =>
    this.step(actor, 'TABLE_OCCUPIED_MANUALLY', { type: 'table', id: tableId }, (s) => life.occupyManually(s, tableId));

  lock = (actor: Actor, tableId: number, reason: string) =>
    this.step(actor, 'TABLE_LOCKED', { type: 'table', id: tableId }, (s) => life.lockTable(s, tableId), {
      reason: required(reason),
    });

  /** Only an admin can unlock (Q46). */
  unlock(actor: Actor, tableId: number) {
    if (actor.role !== 'ADMIN') throw new AppError(403, 'ADMIN_ONLY', 'Only an admin can unlock a table');
    return this.step(actor, 'TABLE_UNLOCKED', { type: 'table', id: tableId }, (s) => life.unlockTable(s, tableId));
  }

  reserve = (actor: Actor, tableId: number, tokenId: string) =>
    this.step(actor, 'TABLE_HELD_FOR_GROUP', { type: 'table', id: tableId }, (s) => life.reserveTable(s, tableId, tokenId), {
      details: { tokenId },
    });

  unreserve = (actor: Actor, tableId: number) =>
    this.step(actor, 'TABLE_HOLD_RELEASED', { type: 'table', id: tableId }, (s) => life.unreserveTable(s, tableId));

  /** Free a table still held by a customer who cancelled on WhatsApp (Q17). */
  releaseOrphan = (actor: Actor, allocationId: string) =>
    this.step(actor, 'ORPHAN_RELEASED', { type: 'allocation', id: allocationId }, (s) => life.releaseOrphan(s, allocationId), {
      endReason: 'CANCELLED',
    });
}

export class TableAdmin {
  constructor(
    private readonly db: Db,
    private readonly onChange: () => void,
  ) {}

  /** Adds a table to the floor (Q47). Numbers are unique; capacity is 4 or 6. */
  async add(actor: Actor, input: { number: number; capacity: 4 | 6 }) {
    const result = await this.db.transaction(async (tx) => {
      await lockFloor(tx);
      const [clash] = await tx.select().from(restaurantTables).where(eq(restaurantTables.number, input.number));
      if (clash) throw conflict('TABLE_NUMBER_TAKEN', `Table ${input.number} already exists`);
      const [table] = await tx.insert(restaurantTables).values(input).returning();
      await recordAudit(tx, { actorId: actor.id, action: 'TABLE_ADDED', entityType: 'table', entityId: table!.id, details: input });
      await bumpVersion(tx);
      return table!;
    });
    this.onChange();
    return result;
  }

  /** Takes a table out of use, or back into use. Only an empty, unheld table can be taken out. */
  async setActive(actor: Actor, tableId: number, active: boolean) {
    await this.db.transaction(async (tx) => {
      await lockFloor(tx);
      const { state } = await loadFloor(tx);
      const table = state.tables.find((t) => t.id === tableId);
      if (!table) throw notFound('Table');
      if (!active && (state.allocations.some((a) => a.tableId === tableId) || table.manualOccupied || table.reservedFor)) {
        throw conflict('TABLE_IN_USE', `Table ${table.number} is in use; free it first`);
      }
      await tx.update(restaurantTables).set({ active }).where(eq(restaurantTables.id, tableId));
      await recordAudit(tx, {
        actorId: actor.id,
        action: active ? 'TABLE_ACTIVATED' : 'TABLE_DEACTIVATED',
        entityType: 'table',
        entityId: tableId,
        details: { number: table.number },
      });
      await bumpVersion(tx);
    });
    this.onChange();
  }
}

async function bumpVersion(tx: Tx) {
  await tx
    .insert(floorMeta)
    .values({ id: 1, version: 1 })
    .onConflictDoUpdate({ target: floorMeta.id, set: { version: sql`${floorMeta.version} + 1` } });
}

function required(reason: string) {
  const r = reason?.trim();
  if (!r) throw new AppError(400, 'REASON_REQUIRED', 'Give a reason');
  return r;
}

/** Sharing only applies to 1–3 people; a group that grows past 3 stops sharing automatically. */
function normaliseChanges(state: FloorState, tokenId: string, changes: { partySize?: number; sharing?: boolean }) {
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) throw notFound('Token');
  const size = changes.partySize ?? token.partySize;
  if (size > MAX_AUTO_PARTY_SIZE * 5) throw new AppError(400, 'INVALID_PARTY_SIZE', 'Party size is too large');
  return size > 3 ? { ...changes, sharing: false } : changes;
}
