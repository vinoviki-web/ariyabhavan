import { describe, expect, it } from 'vitest';
import { applyAllocation, suggest, type Suggestion } from '../../src/engine/allocate.js';
import { checkInvariants } from '../../src/engine/invariants.js';
import type { Allocation } from '../../src/engine/types.js';
import { floor, fmt, tokenId } from './builder.js';
import { scenarios } from './scenarios.js';

export function toAllocations(s: Suggestion): Allocation[] {
  if (s.kind === 'PAIR') {
    return s.parties.map((p) => ({ id: `new-${p.tokenId}`, tokenId: p.tokenId, tableId: s.tableId, placement: p.placement }));
  }
  return [{ id: `new-${s.tokenId}`, tokenId: s.tokenId, tableId: s.tableId, placement: s.placement }];
}

describe('seating scenarios', () => {
  for (const sc of scenarios) {
    it(`${sc.id} ${sc.title}`, () => {
      const state = sc.build(floor()).build();
      expect(checkInvariants(state), 'scenario setup is valid').toEqual([]);

      const rejected = (sc.reject ?? []).map((r) => ({ tokenId: tokenId(r.token), tableId: r.table }));
      const suggestions = suggest(state, { sharingEnabled: sc.sharingEnabled, rejected });
      expect(suggestions.map(fmt)).toEqual(sc.expect);

      // Confirming every suggestion must leave a valid floor.
      const after = applyAllocation(state, suggestions.flatMap(toAllocations));
      expect(checkInvariants(after)).toEqual([]);
    });
  }
});

describe('suggestions are consistent', () => {
  it('never suggests the same token or the same seat twice', () => {
    const state = floor()
      .wait(2, { share: true }).wait(1, { share: true }).wait(3, { share: true }).wait(2)
      .wait(4).wait(6).wait(5).wait(2, { share: true }).wait(3).wait(1)
      .build();
    const allocs = suggest(state).flatMap(toAllocations);
    expect(new Set(allocs.map((a) => a.tokenId)).size).toBe(allocs.length);
    expect(checkInvariants(applyAllocation(state, allocs))).toEqual([]);
  });

  it('every suggestion explains itself for the staff screen', () => {
    const state = floor().wait(2, { share: true }).wait(2, { share: true }).wait(4).build();
    for (const s of suggest(state)) expect(s.reason.length).toBeGreaterThan(10);
  });

  it('does not change the state it was given', () => {
    const state = floor().wait(2).wait(6).build();
    const copy = structuredClone(state);
    suggest(state);
    expect(state).toEqual(copy);
  });
});
