import { applyAllocation, MAX_AUTO_PARTY_SIZE, validateAllocation } from './allocate.js';
import type { FloorState, Placement, QueueToken, TokenStatus } from './types.js';

/**
 * Token lifecycle (Q16–Q25):
 *
 *   WAITING ──allocate──► HELD ──arrive──► ARRIVED ──seat──► SEATED ──table AVAILABLE──► COMPLETED
 *      ▲                   │                 │
 *      └──release (keeps queue position)─────┘
 *   WAITING / HELD / ARRIVED ──cancel──► CANCELLED
 *
 * Marking a WAITING customer as arrived records the time but keeps them WAITING
 * in their original place (rule 9). Staff may seat a HELD party directly; the
 * arrival time is then recorded at the same moment.
 */
export type TokenAction = 'ALLOCATE' | 'ARRIVE' | 'SEAT' | 'RELEASE' | 'CANCEL' | 'COMPLETE';

const TRANSITIONS: Record<TokenAction, Partial<Record<TokenStatus, TokenStatus>>> = {
  ALLOCATE: { WAITING: 'HELD' },
  ARRIVE: { WAITING: 'WAITING', HELD: 'ARRIVED' },
  SEAT: { HELD: 'SEATED', ARRIVED: 'SEATED' },
  RELEASE: { HELD: 'WAITING', ARRIVED: 'WAITING' },
  CANCEL: { WAITING: 'CANCELLED', HELD: 'CANCELLED', ARRIVED: 'CANCELLED' },
  COMPLETE: { SEATED: 'COMPLETED' },
};

export type TransitionResult = { ok: true; status: TokenStatus } | { ok: false; error: string };

export function transition(status: TokenStatus, action: TokenAction): TransitionResult {
  const next = TRANSITIONS[action][status];
  return next ? { ok: true, status: next } : { ok: false, error: `Cannot ${action.toLowerCase()} a ${status} token` };
}

type Result = { ok: true; state: FloorState } | { ok: false; error: string };

function updateToken(state: FloorState, tokenId: string, action: TokenAction, now: number): Result {
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) return { ok: false, error: 'Token not found' };
  const r = transition(token.status, action);
  if (!r.ok) return r;
  const arrivedAt = action === 'ARRIVE' || action === 'SEAT' ? (token.arrivedAt ?? now) : token.arrivedAt;
  const updated: QueueToken = { ...token, status: r.status, arrivedAt };
  return { ok: true, state: { ...state, tokens: state.tokens.map((t) => (t.id === tokenId ? updated : t)) } };
}

export const markArrived = (state: FloorState, tokenId: string, now: number) =>
  updateToken(state, tokenId, 'ARRIVE', now);

export const seat = (state: FloorState, tokenId: string, now: number) => updateToken(state, tokenId, 'SEAT', now);

/**
 * Undo an allocation (wrong table, sharing changed, staff correction): the
 * token returns to WAITING with its original queue position (Q16, Q31, Q32).
 */
export function releaseAllocation(state: FloorState, tokenId: string, now: number): Result {
  const r = updateToken(state, tokenId, 'RELEASE', now);
  if (!r.ok) return r;
  return { ok: true, state: { ...r.state, allocations: r.state.allocations.filter((a) => a.tokenId !== tokenId) } };
}

/**
 * Cancel a token (Q17, Q25). With `releaseTable`, any held table is freed in the
 * same step (staff action); without it (customer cancelling on WhatsApp) the
 * allocation stays and the table is flagged for staff to release.
 */
export function cancelToken(state: FloorState, tokenId: string, now: number, opts: { releaseTable: boolean }): Result {
  const r = updateToken(state, tokenId, 'CANCEL', now);
  if (!r.ok) return r;
  // Tables held for a cancelled big group are freed straight away; nobody is seated there yet.
  const tables = r.state.tables.map((t) => (t.reservedFor === tokenId ? { ...t, reservedFor: null } : t));
  if (!opts.releaseTable) return { ok: true, state: { ...r.state, tables } };
  return { ok: true, state: { ...r.state, tables, allocations: r.state.allocations.filter((a) => a.tokenId !== tokenId) } };
}

/**
 * Hold an empty table for a waiting group of 7+ (Finding 4) so it isn't given
 * away while staff wait for a neighbouring table to free up. The hold ends when
 * the group is allocated, cancelled, or staff release it.
 */
export function reserveTable(state: FloorState, tableId: number, tokenId: string): Result {
  const table = state.tables.find((t) => t.id === tableId);
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!table) return { ok: false, error: 'Table not found' };
  if (!token) return { ok: false, error: 'Token not found' };
  if (token.status !== 'WAITING') return { ok: false, error: `Token ${token.number} is not waiting` };
  if (token.partySize <= MAX_AUTO_PARTY_SIZE) {
    return { ok: false, error: 'Tables can only be held for a group of 7 or more' };
  }
  if (!table.active || table.locked || table.manualOccupied || table.reservedFor) {
    return { ok: false, error: `Table ${table.number} is not available` };
  }
  if (state.allocations.some((a) => a.tableId === tableId)) return { ok: false, error: `Table ${table.number} is not empty` };
  return { ok: true, state: { ...state, tables: state.tables.map((t) => (t.id === tableId ? { ...t, reservedFor: tokenId } : t)) } };
}

export function unreserveTable(state: FloorState, tableId: number): Result {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table) return { ok: false, error: 'Table not found' };
  if (!table.reservedFor) return { ok: false, error: `Table ${table.number} is not held` };
  return { ok: true, state: { ...state, tables: state.tables.map((t) => (t.id === tableId ? { ...t, reservedFor: null } : t)) } };
}

type MoveResult = { ok: true; state: FloorState; warnings: string[] } | { ok: false; error: string; errors: string[] };

/**
 * Move an allocated party to a different table or side (Q31–Q35), optionally
 * updating party size or sharing at the same time. The party keeps its status
 * (HELD, ARRIVED or SEATED); any sharing partner is not disturbed.
 */
export function moveToken(
  state: FloorState,
  tokenId: string,
  placements: ReadonlyArray<{ tableId: number; placement: Placement }>,
  changes: { partySize?: number; sharing?: boolean } = {},
  options: { sharingEnabled?: boolean } = {},
): MoveResult {
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) return { ok: false, error: 'Token not found', errors: ['Token not found'] };
  if (!['HELD', 'ARRIVED', 'SEATED'].includes(token.status)) {
    const error = `Token ${token.number} has no table to move from`;
    return { ok: false, error, errors: [error] };
  }
  // Check the new seats as if the party were waiting, without their old seats.
  const asWaiting: FloorState = {
    ...state,
    tokens: state.tokens.map((t) => (t.id === tokenId ? { ...t, ...changes, status: 'WAITING' } : t)),
    allocations: state.allocations.filter((a) => a.tokenId !== tokenId),
  };
  const v = validateAllocation(asWaiting, tokenId, placements, options);
  if (!v.ok) return { ok: false, error: v.errors.join('; '), errors: v.errors };
  const moved = applyAllocation(
    asWaiting,
    placements.map((p, i) => ({ id: `move-${tokenId}-${i}`, tokenId, ...p })),
  );
  return {
    ok: true,
    warnings: v.warnings,
    state: { ...moved, tokens: moved.tokens.map((t) => (t.id === tokenId ? { ...t, status: token.status } : t)) },
  };
}

/**
 * Change party size or sharing preference (Q20, Q21, Q33–Q35). Staff approve
 * every change. The queue position never changes. An allocated party must still
 * fit its current seats; otherwise staff move them (moveToken) instead.
 */
export function changeParty(
  state: FloorState,
  tokenId: string,
  changes: { partySize?: number; sharing?: boolean },
): Result {
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) return { ok: false, error: 'Token not found' };
  if (token.status === 'COMPLETED' || token.status === 'CANCELLED') {
    return { ok: false, error: `Token ${token.number} is ${token.status}` };
  }
  if (changes.partySize !== undefined && (!Number.isInteger(changes.partySize) || changes.partySize < 1)) {
    return { ok: false, error: 'Party size must be at least 1' };
  }
  const updated = { ...token, ...changes };
  const next: FloorState = { ...state, tokens: state.tokens.map((t) => (t.id === tokenId ? updated : t)) };
  const mine = state.allocations.filter((a) => a.tokenId === tokenId);
  if (mine.length > 0) {
    const tables = new Map(state.tables.map((t) => [t.id, t]));
    const seats = mine.reduce((s, a) => {
      const t = tables.get(a.tableId)!;
      return s + (a.placement === 'WHOLE' ? t.capacity : t.capacity / 2);
    }, 0);
    if (updated.partySize > seats) {
      return { ok: false, error: `${updated.partySize} people do not fit the current ${seats} seats; move them to another table` };
    }
    if (!updated.sharing && mine.some((a) => a.placement !== 'WHOLE')) {
      return { ok: false, error: 'They are on a shared table; move them to a table of their own' };
    }
  }
  // A big group that shrinks to 6 or fewer no longer needs a held table.
  if (updated.partySize <= MAX_AUTO_PARTY_SIZE) {
    next.tables = next.tables.map((t) => (t.reservedFor === tokenId ? { ...t, reservedFor: null } : t));
  }
  return { ok: true, state: next };
}

/** Free an allocation left behind by a cancelled token (the "release" button on a flagged table). */
export function releaseOrphan(state: FloorState, allocationId: string): Result {
  const alloc = state.allocations.find((a) => a.id === allocationId);
  if (!alloc) return { ok: false, error: 'Allocation not found' };
  const token = state.tokens.find((t) => t.id === alloc.tokenId);
  if (token && token.status !== 'CANCELLED') return { ok: false, error: 'This allocation belongs to an active token' };
  return { ok: true, state: { ...state, allocations: state.allocations.filter((a) => a.id !== allocationId) } };
}

/**
 * Staff mark a table AVAILABLE once everyone has left (Q26, Q27): every seated
 * party there is COMPLETED and the whole table, both sides, is free again.
 * Refused while a party is still HELD or ARRIVED there; staff must cancel or move
 * them first, so nobody is silently dropped (Q58).
 */
export function markTableAvailable(
  state: FloorState,
  tableId: number,
  now: number,
): (Result & { completed?: string[] }) | { ok: false; error: string; heldTokens: number[] } {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table) return { ok: false, error: 'Table not found' };
  const here = state.allocations.filter((a) => a.tableId === tableId);
  const tokens = here.map((a) => state.tokens.find((t) => t.id === a.tokenId));
  const held = tokens.filter((t): t is QueueToken => t?.status === 'HELD' || t?.status === 'ARRIVED');
  if (held.length > 0) {
    return {
      ok: false,
      error: `Table ${table.number} is held for token ${held.map((t) => t.number).join(', ')}; cancel or move them first`,
      heldTokens: held.map((t) => t.number),
    };
  }

  const completedIds = new Set(tokens.filter((t) => t?.status === 'SEATED').map((t) => t!.id));
  // A token of 7+ can hold several tables; it completes when its last table is freed.
  for (const id of completedIds) {
    if (state.allocations.some((a) => a.tokenId === id && a.tableId !== tableId)) completedIds.delete(id);
  }
  return {
    ok: true,
    completed: [...completedIds],
    state: {
      ...state,
      tables: state.tables.map((t) => (t.id === tableId ? { ...t, manualOccupied: false } : t)),
      tokens: state.tokens.map((t) => (completedIds.has(t.id) ? { ...t, status: 'COMPLETED' } : t)),
      allocations: state.allocations.filter((a) => a.tableId !== tableId),
    },
  };
}

/**
 * One group has finished eating and left (Q26, Q27; SRS v1.2 FR-128): halves of
 * a shared table free independently. Only this token's seats are freed. Another
 * group at the same table stays seated; the freed side is at once open to a
 * waiting group that agreed to share (FR-129). The table is AVAILABLE as a whole
 * only when both sides are empty (FR-133). A group of 7+ on joined tables frees
 * all of its tables at once.
 */
export function completeToken(state: FloorState, tokenId: string): Result {
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) return { ok: false, error: 'Token not found' };
  const r = transition(token.status, 'COMPLETE');
  if (!r.ok) return { ok: false, error: `Token ${token.number} is not seated, so dining cannot be completed` };
  if (!state.allocations.some((a) => a.tokenId === tokenId)) {
    return { ok: false, error: `Token ${token.number} has no table to free` };
  }
  return {
    ok: true,
    state: {
      ...state,
      tokens: state.tokens.map((t) => (t.id === tokenId ? { ...t, status: r.status } : t)),
      allocations: state.allocations.filter((a) => a.tokenId !== tokenId),
    },
  };
}

/** Staff occupy an empty table without a token (Q15). Blocks the whole table. */
export function occupyManually(state: FloorState, tableId: number): Result {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table) return { ok: false, error: 'Table not found' };
  if (table.locked) return { ok: false, error: `Table ${table.number} is locked` };
  if (table.reservedFor) return { ok: false, error: `Table ${table.number} is held for a big group` };
  if (table.manualOccupied || state.allocations.some((a) => a.tableId === tableId)) {
    return { ok: false, error: `Table ${table.number} is not empty` };
  }
  return { ok: true, state: { ...state, tables: state.tables.map((t) => (t.id === tableId ? { ...t, manualOccupied: true } : t)) } };
}

/** Lock an empty table (broken, reserved, staff use). Only an admin may unlock (Q46). */
export function lockTable(state: FloorState, tableId: number): Result {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table) return { ok: false, error: 'Table not found' };
  if (table.locked) return { ok: false, error: `Table ${table.number} is already locked` };
  if (table.reservedFor) return { ok: false, error: `Table ${table.number} is held for a big group` };
  if (table.manualOccupied || state.allocations.some((a) => a.tableId === tableId)) {
    return { ok: false, error: `Table ${table.number} is in use; free it before locking` };
  }
  return { ok: true, state: { ...state, tables: state.tables.map((t) => (t.id === tableId ? { ...t, locked: true } : t)) } };
}

export function unlockTable(state: FloorState, tableId: number): Result {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table) return { ok: false, error: 'Table not found' };
  if (!table.locked) return { ok: false, error: `Table ${table.number} is not locked` };
  return { ok: true, state: { ...state, tables: state.tables.map((t) => (t.id === tableId ? { ...t, locked: false } : t)) } };
}
