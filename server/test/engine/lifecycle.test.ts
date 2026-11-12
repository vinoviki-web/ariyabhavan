import { describe, expect, it } from 'vitest';
import { applyAllocation, validateAllocation } from '../../src/engine/allocate.js';
import { deriveTableStates } from '../../src/engine/floor.js';
import { checkInvariants } from '../../src/engine/invariants.js';
import {
  cancelToken,
  changeParty,
  completeToken,
  lockTable,
  moveToken,
  reserveTable,
  unreserveTable,
  markArrived,
  markTableAvailable,
  occupyManually,
  releaseAllocation,
  releaseOrphan,
  seat,
  transition,
  unlockTable,
} from '../../src/engine/lifecycle.js';
import { queuePositions } from '../../src/engine/queue.js';
import type { FloorState } from '../../src/engine/types.js';
import { floor, tokenId } from './builder.js';

const NOW = 10 * 60_000;
const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error((r as unknown as { error: string }).error);
  return (r as unknown as { state: FloorState }).state;
};
const statusOf = (s: FloorState, n: number) => s.tokens.find((t) => t.id === tokenId(n))!.status;
const tableOf = (s: FloorState, n: number) => deriveTableStates(s).find((t) => t.table.number === n)!;
const hold = (s: FloorState, token: number, table: number, placement: 'WHOLE' | 'A' | 'B' = 'WHOLE') =>
  applyAllocation(s, [{ id: `x${token}`, tokenId: tokenId(token), tableId: table, placement }]);

describe('token lifecycle', () => {
  it('runs WAITING → HELD → ARRIVED → SEATED → COMPLETED', () => {
    let s = floor().wait(4).build();
    s = hold(s, 1, 1);
    expect(statusOf(s, 1)).toBe('HELD');
    expect(tableOf(s, 1).status).toBe('HELD');

    s = ok(markArrived(s, tokenId(1), NOW));
    expect(statusOf(s, 1)).toBe('ARRIVED');
    s = ok(seat(s, tokenId(1), NOW));
    expect(statusOf(s, 1)).toBe('SEATED');
    expect(tableOf(s, 1).status).toBe('OCCUPIED');

    const r = markTableAvailable(s, 1, NOW);
    s = ok(r);
    expect(statusOf(s, 1)).toBe('COMPLETED');
    expect(tableOf(s, 1).status).toBe('AVAILABLE');
    expect(checkInvariants(s)).toEqual([]);
  });

  it('lets staff seat a held party directly, recording the arrival time', () => {
    let s = hold(floor().wait(4).build(), 1, 1);
    s = ok(seat(s, tokenId(1), NOW));
    expect(s.tokens[0]!.arrivedAt).toBe(NOW);
  });

  it('early arrival is recorded but keeps the customer WAITING in the same place (rule 9)', () => {
    let s = floor().wait(2).wait(2).wait(2).build();
    const before = queuePositions(s.tokens);
    s = ok(markArrived(s, tokenId(3), NOW));
    expect(statusOf(s, 3)).toBe('WAITING');
    expect(s.tokens[2]!.arrivedAt).toBe(NOW);
    expect(queuePositions(s.tokens)).toEqual(before);
  });

  it('releasing an allocation returns the token to WAITING in its original place (Q16, Q31)', () => {
    let s = floor().wait(2).wait(2).wait(2).build();
    s = hold(s, 1, 1);
    expect(queuePositions(s.tokens).get(tokenId(2))).toBe(1);
    s = ok(releaseAllocation(s, tokenId(1), NOW));
    expect(statusOf(s, 1)).toBe('WAITING');
    expect(queuePositions(s.tokens).get(tokenId(1))).toBe(1);
    expect(tableOf(s, 1).status).toBe('AVAILABLE');
  });

  it('a customer who cancels on WhatsApp while held leaves the table flagged for staff (Q17)', () => {
    let s = hold(floor().wait(2).build(), 1, 1);
    s = ok(cancelToken(s, tokenId(1), NOW, { releaseTable: false }));
    expect(statusOf(s, 1)).toBe('CANCELLED');
    const t = tableOf(s, 1);
    expect(t.status).toBe('HELD');
    expect(t.needsRelease).toBe(true);

    s = ok(releaseOrphan(s, s.allocations[0]!.id));
    expect(tableOf(s, 1).status).toBe('AVAILABLE');
  });

  it('staff cancelling an arrived customer releases the table in the same step (Q25)', () => {
    let s = hold(floor().wait(2).build(), 1, 1);
    s = ok(markArrived(s, tokenId(1), NOW));
    s = ok(cancelToken(s, tokenId(1), NOW, { releaseTable: true }));
    expect(statusOf(s, 1)).toBe('CANCELLED');
    expect(tableOf(s, 1).status).toBe('AVAILABLE');
  });

  it('refuses to release an allocation that belongs to an active token', () => {
    const s = hold(floor().wait(2).build(), 1, 1);
    expect(releaseOrphan(s, s.allocations[0]!.id).ok).toBe(false);
  });

  it('cannot cancel a seated party or seat a waiting one', () => {
    expect(transition('SEATED', 'CANCEL').ok).toBe(false);
    expect(transition('WAITING', 'SEAT').ok).toBe(false);
    expect(transition('COMPLETED', 'ALLOCATE').ok).toBe(false);
    expect(transition('CANCELLED', 'ARRIVE').ok).toBe(false);
  });
});

describe('table actions', () => {
  it('a shared table is freed only when staff mark it AVAILABLE, completing both groups (Q27)', () => {
    let s = floor().wait(2, { share: true }).wait(2, { share: true }).build();
    s = hold(s, 1, 1, 'A');
    s = hold(s, 2, 1, 'B');
    expect(tableOf(s, 1).status).toBe('SHARED');
    s = ok(seat(s, tokenId(1), NOW));
    s = ok(seat(s, tokenId(2), NOW));

    const r = markTableAvailable(s, 1, NOW);
    s = ok(r);
    expect((r as { completed: string[] }).completed.sort()).toEqual([tokenId(1), tokenId(2)]);
    expect(tableOf(s, 1).status).toBe('AVAILABLE');
  });

  it('shows a sharing side as SHARING_PENDING until a partner is seated (Q13)', () => {
    const s = hold(floor().wait(2, { share: true }).build(), 1, 1, 'A');
    const t = tableOf(s, 1);
    expect(t.status).toBe('SHARING_PENDING');
    expect(t.sides.B.status).toBe('SHARING_PENDING');
  });

  it('refuses to free a table while a party there is still held (no silent drops)', () => {
    let s = floor().wait(2, { share: true }).wait(2, { share: true }).build();
    s = hold(s, 1, 1, 'A');
    s = hold(s, 2, 1, 'B');
    s = ok(seat(s, tokenId(1), NOW));
    const r = markTableAvailable(s, 1, NOW);
    expect(r.ok).toBe(false);
    expect((r as { heldTokens: number[] }).heldTokens).toEqual([2]);
  });

  it('frees a table left by a party who walked out without telling staff (Q26)', () => {
    let s = floor().occupy(5).build();
    s = ok(markTableAvailable(s, 5, NOW));
    expect(tableOf(s, 5).status).toBe('AVAILABLE');
  });

  it('a group of 7+ on two tables completes only when both are free', () => {
    let s = floor().wait(9).build();
    s = applyAllocation(s, [
      { id: 'x1', tokenId: tokenId(1), tableId: 11, placement: 'WHOLE' },
      { id: 'x2', tokenId: tokenId(1), tableId: 1, placement: 'WHOLE' },
    ]);
    s = ok(seat(s, tokenId(1), NOW));
    s = ok(markTableAvailable(s, 11, NOW));
    expect(statusOf(s, 1)).toBe('SEATED');
    s = ok(markTableAvailable(s, 1, NOW));
    expect(statusOf(s, 1)).toBe('COMPLETED');
  });

  it('manual occupancy blocks the whole table and clears when marked AVAILABLE (Q15)', () => {
    let s = ok(occupyManually(floor().build(), 3));
    expect(tableOf(s, 3).status).toBe('OCCUPIED');
    expect(occupyManually(s, 3).ok).toBe(false);
    s = ok(markTableAvailable(s, 3, NOW));
    expect(tableOf(s, 3).status).toBe('AVAILABLE');
  });

  it('locks only empty tables; unlocking is a separate (admin) action', () => {
    expect(lockTable(floor().occupy(2).build(), 2).ok).toBe(false);
    let s = ok(lockTable(floor().build(), 2));
    expect(tableOf(s, 2).status).toBe('LOCKED');
    s = ok(unlockTable(s, 2));
    expect(tableOf(s, 2).status).toBe('AVAILABLE');
  });
});

describe('holding tables for a group of 7+ (Finding 4)', () => {
  it('holds an empty table, then seats the group across it and a second table', () => {
    let s = floor().wait(9).wait(2).build();
    s = ok(reserveTable(s, 11, tokenId(1)));
    expect(tableOf(s, 11).status).toBe('RESERVED');
    expect(checkInvariants(s)).toEqual([]);

    // Others cannot be given the held table…
    const blocked = validateAllocation(s, tokenId(2), [{ tableId: 11, placement: 'WHOLE' }]);
    expect(blocked.errors).toContain('Table 11 is held for token 1');
    // …but the group can, together with a second table.
    const placements = [{ tableId: 11, placement: 'WHOLE' as const }, { tableId: 1, placement: 'WHOLE' as const }];
    expect(validateAllocation(s, tokenId(1), placements).ok).toBe(true);
    s = applyAllocation(s, placements.map((p, i) => ({ id: `x${i}`, tokenId: tokenId(1), ...p })));
    expect(tableOf(s, 11).table.reservedFor).toBeNull();
    expect(checkInvariants(s)).toEqual([]);
  });

  it('only for groups of 7+, only on empty tables', () => {
    expect(reserveTable(floor().wait(6).build(), 11, tokenId(1)).ok).toBe(false);
    expect(reserveTable(floor().occupy(11).wait(8).build(), 11, tokenId(1)).ok).toBe(false);
  });

  it('frees the hold when the group cancels or staff release it', () => {
    let s = ok(reserveTable(floor().wait(8).build(), 11, tokenId(1)));
    expect(tableOf(ok(unreserveTable(s, 11)), 11).status).toBe('AVAILABLE');
    s = ok(cancelToken(s, tokenId(1), NOW, { releaseTable: false }));
    expect(tableOf(s, 11).status).toBe('AVAILABLE');
    expect(checkInvariants(s)).toEqual([]);
  });

  it('a held table cannot be locked or occupied manually', () => {
    const s = ok(reserveTable(floor().wait(8).build(), 11, tokenId(1)));
    expect(lockTable(s, 11).ok).toBe(false);
    expect(occupyManually(s, 11).ok).toBe(false);
  });
});

describe('moving parties and changing their details (Q20–Q21, Q31–Q35)', () => {
  it('moves a seated party to another table, keeping SEATED and not disturbing others', () => {
    let s = floor().wait(2, { share: true }).wait(2, { share: true }).build();
    s = hold(s, 1, 1, 'A');
    s = hold(s, 2, 1, 'B');
    s = ok(seat(s, tokenId(1), NOW));
    const r = moveToken(s, tokenId(1), [{ tableId: 2, placement: 'WHOLE' }], { sharing: false });
    expect(r.ok).toBe(true);
    s = (r as { state: FloorState }).state;
    expect(statusOf(s, 1)).toBe('SEATED');
    expect(tableOf(s, 2).status).toBe('OCCUPIED');
    expect(tableOf(s, 1).sides.B).toMatchObject({ tokenId: tokenId(2) }); // partner untouched (Q32)
    expect(checkInvariants(s)).toEqual([]);
  });

  it('registered 2, arrived 4: moved to a bigger table with the new size (Q35)', () => {
    let s = hold(floor().wait(2).build(), 1, 1);
    expect(changeParty(s, tokenId(1), { partySize: 5 }).ok).toBe(false);
    const r = moveToken(s, tokenId(1), [{ tableId: 11, placement: 'WHOLE' }], { partySize: 5 });
    s = (r as { state: FloorState }).state;
    expect(s.tokens[0]).toMatchObject({ partySize: 5, status: 'HELD' });
    expect(checkInvariants(s)).toEqual([]);
  });

  it('registered 4, only 2 arrived: keeps the same table (Q34)', () => {
    const s = ok(changeParty(hold(floor().wait(4).build(), 1, 1), tokenId(1), { partySize: 2 }));
    expect(tableOf(s, 1).whole?.tokenId).toBe(tokenId(1));
  });

  it('a sharer who stops sharing must be moved to a table of their own', () => {
    const s = hold(floor().wait(2, { share: true }).build(), 1, 1, 'A');
    const r = changeParty(s, tokenId(1), { sharing: false });
    expect(r.ok).toBe(false);
  });

  it('changing a waiting party keeps its queue position (Q20)', () => {
    let s = floor().wait(2).wait(2).wait(2).build();
    s = ok(changeParty(s, tokenId(2), { partySize: 6, sharing: false }));
    expect(queuePositions(s.tokens).get(tokenId(2))).toBe(2);
  });

  it('refuses a move into an occupied table', () => {
    const s = hold(floor().occupy(2).wait(2).build(), 1, 1);
    const r = moveToken(s, tokenId(1), [{ tableId: 2, placement: 'WHOLE' }]);
    expect(r.ok).toBe(false);
  });
});

describe('completing one group (halves of a shared table free independently)', () => {
  const sharedTable = () => {
    let s = floor().wait(2, { share: true }).wait(2, { share: true }).build();
    s = hold(s, 1, 1, 'A');
    s = hold(s, 2, 1, 'B');
    s = ok(seat(s, tokenId(1), NOW));
    return ok(seat(s, tokenId(2), NOW));
  };

  it('frees only that group\'s side; the other group stays seated and the table stays occupied', () => {
    let s = sharedTable();
    s = ok(completeToken(s, tokenId(1)));
    expect(statusOf(s, 1)).toBe('COMPLETED');
    expect(statusOf(s, 2)).toBe('SEATED');
    const t = tableOf(s, 1);
    expect(t.sides.B).toMatchObject({ status: 'OCCUPIED', tokenId: tokenId(2) });
    expect(t.sides.A.status).not.toBe('OCCUPIED');
    expect(t.status).not.toBe('AVAILABLE');
    expect(checkInvariants(s)).toEqual([]);
  });

  it('the table becomes available only when both groups have completed', () => {
    let s = sharedTable();
    s = ok(completeToken(s, tokenId(2)));
    expect(tableOf(s, 1).status).not.toBe('AVAILABLE');
    s = ok(completeToken(s, tokenId(1)));
    expect(tableOf(s, 1).status).toBe('AVAILABLE');
    expect(checkInvariants(s)).toEqual([]);
  });

  it('a whole-table party completes and frees the table', () => {
    let s = hold(floor().wait(4).build(), 1, 3);
    s = ok(seat(s, tokenId(1), NOW));
    s = ok(completeToken(s, tokenId(1)));
    expect(statusOf(s, 1)).toBe('COMPLETED');
    expect(tableOf(s, 3).status).toBe('AVAILABLE');
  });

  it('a group of 7+ on joined tables frees all of them at once', () => {
    let s = floor().wait(9).build();
    s = applyAllocation(s, [
      { id: 'x1', tokenId: tokenId(1), tableId: 11, placement: 'WHOLE' },
      { id: 'x2', tokenId: tokenId(1), tableId: 1, placement: 'WHOLE' },
    ]);
    s = ok(seat(s, tokenId(1), NOW));
    s = ok(completeToken(s, tokenId(1)));
    expect(statusOf(s, 1)).toBe('COMPLETED');
    expect(tableOf(s, 11).status).toBe('AVAILABLE');
    expect(tableOf(s, 1).status).toBe('AVAILABLE');
  });

  it('refuses a group that is not seated yet, and changes nothing', () => {
    const s = hold(floor().wait(4).build(), 1, 1);
    const r = completeToken(s, tokenId(1));
    expect(r.ok).toBe(false);
    expect(statusOf(s, 1)).toBe('HELD');
  });
});
