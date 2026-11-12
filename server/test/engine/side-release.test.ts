import { describe, expect, it } from 'vitest';
import { applyAllocation, suggest, validateAllocation } from '../../src/engine/allocate.js';
import { deriveTableStates } from '../../src/engine/floor.js';
import { checkInvariants } from '../../src/engine/invariants.js';
import { completeToken, markArrived, seat } from '../../src/engine/lifecycle.js';
import type { FloorState, QueueToken } from '../../src/engine/types.js';
import { floor, fmt, tokenId } from './builder.js';

/**
 * SRS v1.2, FR-128 to FR-133: each side of a shared table is released on its own.
 * Table 1 starts with two seated sharing groups, 101 on side A and 102 on side B
 * (tokens 22 and 23 in the product owner's example). Every other table is taken,
 * so the released side is the only seating on the floor.
 */
const NOW = 60 * 60_000;
const ok = (r: { ok: true; state: FloorState } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const table1 = (s: FloorState) => deriveTableStates(s).find((t) => t.table.number === 1)!;
const tokenOf = (s: FloorState, id: string) => s.tokens.find((t) => t.id === id)!;
/** Table 1 shared by 101 (side A) and 102 (side B); all other tables taken. */
const sharedFloor = () => floor().occupy(1, 'A', { size: 2 }).occupy(1, 'B', { size: 2 }).freeOnly();
const A = tokenId(101);
const B = tokenId(102);

/** Adds a waiting party joining after everyone else. */
function join(s: FloorState, number: number, partySize: number, sharing: boolean, minute: number): FloorState {
  const t: QueueToken = { id: tokenId(number), number, partySize, sharing, status: 'WAITING', queuedAt: minute * 60_000, arrivedAt: null };
  return { ...s, tokens: [...s.tokens, t] };
}
/** Staff confirm a suggestion: validated first, exactly as the server does. */
function confirm(s: FloorState, id: string, tableId: number, placement: 'A' | 'B' | 'WHOLE'): FloorState {
  const v = validateAllocation(s, id, [{ tableId, placement }]);
  if (!v.ok) throw new Error(v.errors.join('; '));
  return applyAllocation(s, [{ id: `alloc-${id}`, tokenId: id, tableId, placement }]);
}
const seatNow = (s: FloorState, id: string) => ok(seat(ok(markArrived(s, id, NOW)), id, NOW));

describe('completing one group at a shared table (FR-128)', () => {
  it('1–3: completing side A releases only side A; side B keeps its group; the table is not AVAILABLE', () => {
    const s = ok(completeToken(sharedFloor().build(), A));
    expect(tokenOf(s, A).status).toBe('COMPLETED');
    expect(tokenOf(s, B).status).toBe('SEATED');
    const t = table1(s);
    expect(t.sides.A).toEqual({ status: 'SHARING_PENDING' });
    expect(t.sides.B).toMatchObject({ status: 'OCCUPIED', tokenId: B });
    expect(t.status).toBe('SHARING_PENDING');
    expect(t.status).not.toBe('AVAILABLE');
    expect(s.allocations.filter((a) => a.tableId === 1)).toEqual([expect.objectContaining({ tokenId: B, placement: 'B' })]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('completing side B first works the same way and never touches side A', () => {
    const s = ok(completeToken(sharedFloor().build(), B));
    expect(table1(s).sides.A).toMatchObject({ status: 'OCCUPIED', tokenId: A });
    expect(table1(s).sides.B).toEqual({ status: 'SHARING_PENDING' });
  });

  it('refuses a group that is not seated, and changes nothing', () => {
    const start = join(sharedFloor().build(), 1, 2, true, 1);
    const r = completeToken(start, tokenId(1));
    expect(r.ok).toBe(false);
    expect(completeToken(start, 'no-such-token').ok).toBe(false);
  });
});

describe('a released side and the waiting queue (FR-129 to FR-132)', () => {
  const released = () => ok(completeToken(sharedFloor().build(), A));

  it('4: with nobody waiting, side A stays available and nothing is allocated (no timers)', () => {
    const s = released();
    expect(suggest(s)).toEqual([]);
    // The state is plain data: nothing changes on its own, however often suggestions are worked out.
    const again = structuredClone(s);
    suggest(s);
    expect(s).toEqual(again);
    expect(table1(s).sides.A).toEqual({ status: 'SHARING_PENDING' });
  });

  it('5 and 9: a group that agreed to share joins later and is suggested side A', () => {
    let s = released();
    expect(suggest(s)).toEqual([]);
    s = join(s, 1, 2, true, 1);
    expect(suggest(s).map(fmt)).toEqual(['#1 → 1/A']);
    s = join(released(), 1, 1, true, 1);
    expect(suggest(s).map(fmt)).toEqual(['#1 → 1/A']);
  });

  it('6: a group that chose no sharing is never suggested the side, and cannot be given it', () => {
    const s = join(released(), 1, 2, false, 1);
    expect(suggest(s)).toEqual([]);
    const v = validateAllocation(s, tokenId(1), [{ tableId: 1, placement: 'A' }]);
    expect(v.ok).toBe(false);
    expect(v.errors).toContain('Token 1 did not agree to share');
    // Their preference is left exactly as they chose it.
    expect(tokenOf(s, tokenId(1)).sharing).toBe(false);
  });

  it('a sharing group too large for one side is not eligible either', () => {
    const s = join(released(), 1, 3, true, 1); // 3 people, side A of a 4-seater has 2 seats
    expect(suggest(s)).toEqual([]);
    expect(validateAllocation(s, tokenId(1), [{ tableId: 1, placement: 'A' }]).ok).toBe(false);
  });

  it('a group of 3 that agreed to share may take a released side of a 6-seater', () => {
    let s = floor().occupy(11, 'A', { size: 3 }).occupy(11, 'B', { size: 3 }).freeOnly().build();
    s = ok(completeToken(s, tokenId(101)));
    s = join(s, 1, 3, true, 1);
    expect(suggest(s).map(fmt)).toEqual(['#1 → 11/A']);
  });

  it('7: FIFO among eligible groups: the oldest sharer is suggested first', () => {
    let s = released();
    s = join(s, 1, 2, true, 1);
    s = join(s, 2, 1, true, 2);
    expect(suggest(s).map(fmt)).toEqual(['#1 → 1/A']);
  });

  it('8: an older group that cannot share does not block a later sharer', () => {
    let s = released();
    s = join(s, 1, 2, false, 1); // oldest, no sharing
    s = join(s, 2, 3, true, 2); // shares, but too big for a 4-seater side
    s = join(s, 3, 2, true, 3); // eligible
    expect(suggest(s).map(fmt)).toEqual(['#3 → 1/A']);
    // The older groups keep their places in the queue.
    expect(tokenOf(s, tokenId(1)).status).toBe('WAITING');
    expect(tokenOf(s, tokenId(2)).status).toBe('WAITING');
  });

  it('11: a suggestion alone allocates nothing; only confirmation does', () => {
    const s = join(released(), 1, 2, true, 1);
    expect(suggest(s)).toHaveLength(1);
    expect(tokenOf(s, tokenId(1)).status).toBe('WAITING');
    expect(table1(s).sides.A).toEqual({ status: 'SHARING_PENDING' });
  });

  it('10 and 12: confirming puts the group on side A; a second confirmation for the side is refused', () => {
    let s = released();
    s = join(s, 1, 2, true, 1);
    s = join(s, 2, 2, true, 2);
    s = confirm(s, tokenId(1), 1, 'A');
    expect(table1(s).sides.A).toMatchObject({ status: 'HELD', tokenId: tokenId(1) });
    expect(table1(s).sides.B).toMatchObject({ status: 'OCCUPIED', tokenId: B });
    // Checked again at confirmation: the side is no longer free.
    const v = validateAllocation(s, tokenId(2), [{ tableId: 1, placement: 'A' }]);
    expect(v.ok).toBe(false);
    expect(v.errors).toContain('Table 1 side A is taken');
    // And a whole-table allocation is refused while side B is used.
    expect(validateAllocation(s, tokenId(2), [{ tableId: 1, placement: 'WHOLE' }]).errors).toContain('Table 1 is not empty');
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe('the full scenario, and the reset when both sides are empty (FR-133)', () => {
  it('steps 1–6: sides are used and released independently, then the table resets', () => {
    // Step 1: token 101 (side A) finishes.
    let s = ok(completeToken(sharedFloor().build(), A));
    expect(table1(s).status).toBe('SHARING_PENDING');
    // Step 2: nobody eligible waiting.
    expect(suggest(s)).toEqual([]);
    // Step 3: a sharing group joins and is suggested side A.
    s = join(s, 1, 2, true, 1);
    expect(suggest(s).map(fmt)).toEqual(['#1 → 1/A']);
    // Step 4: staff confirm; the group arrives and sits.
    s = seatNow(confirm(s, tokenId(1), 1, 'A'), tokenId(1));
    expect(table1(s).sides.A).toMatchObject({ status: 'OCCUPIED', tokenId: tokenId(1) });
    expect(table1(s).sides.B).toMatchObject({ status: 'OCCUPIED', tokenId: B });
    expect(table1(s).status).toBe('SHARED');
    // Step 5: token 102 (side B) finishes; side A keeps the new group.
    s = ok(completeToken(s, B));
    expect(table1(s).sides.A).toMatchObject({ status: 'OCCUPIED', tokenId: tokenId(1) });
    expect(table1(s).sides.B).toEqual({ status: 'SHARING_PENDING' });
    expect(table1(s).status).toBe('SHARING_PENDING');
    // Step 6: the new group finishes; both sides are empty and the table is AVAILABLE again.
    s = ok(completeToken(s, tokenId(1)));
    const t = table1(s);
    expect(t.status).toBe('AVAILABLE');
    expect(t.sides).toEqual({ A: { status: 'FREE' }, B: { status: 'FREE' } });
    expect(t.whole).toBeNull();
    expect(s.allocations.filter((a) => a.tableId === 1)).toEqual([]);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('15–16: after the reset, normal seating rules apply to the table again', () => {
    let s = ok(completeToken(sharedFloor().build(), A));
    s = ok(completeToken(s, B));
    expect(table1(s).status).toBe('AVAILABLE');
    // A group of 4 (which could never use a single side) is offered the whole table.
    expect(suggest(join(s, 1, 4, false, 1)).map(fmt)).toEqual(['#1 → 1']);
    // A pair that chose no sharing gets the whole table, as on any empty 4-seater.
    expect(suggest(join(s, 1, 2, false, 1)).map(fmt)).toEqual(['#1 → 1']);
    // A sharing pair opens side A of the empty table, leaving side B open for a sharer, as before.
    expect(suggest(join(s, 1, 2, true, 1)).map(fmt)).toEqual(['#1 → 1/A']);
  });
});

describe('tables that are not shared are unchanged (18)', () => {
  it('completing a whole-table party frees the whole table at once', () => {
    let s = floor().occupy(3, 'WHOLE', { size: 4 }).build();
    s = ok(completeToken(s, tokenId(101)));
    const t = deriveTableStates(s).find((x) => x.table.number === 3)!;
    expect(t.status).toBe('AVAILABLE');
    expect(t.sides).toEqual({ A: { status: 'FREE' }, B: { status: 'FREE' } });
  });

  it('a sharing group alone on a table frees the whole table when it leaves', () => {
    let s = floor().occupy(1, 'A', { size: 2 }).build();
    expect(table1(s).status).toBe('SHARING_PENDING');
    s = ok(completeToken(s, tokenId(101)));
    expect(table1(s).status).toBe('AVAILABLE');
  });
});
