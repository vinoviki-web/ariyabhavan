import { describe, expect, it } from 'vitest';
import { validateAllocation } from '../../src/engine/allocate.js';
import { floor, tokenId } from './builder.js';

const check = (b: ReturnType<typeof floor>, token: number, ...placements: [number, 'WHOLE' | 'A' | 'B'][]) =>
  validateAllocation(
    b.build(),
    tokenId(token),
    placements.map(([tableId, placement]) => ({ tableId, placement })),
  );

describe('staff allocation checks (manual choices and confirmed suggestions)', () => {
  it('accepts a normal whole-table allocation', () => {
    expect(check(floor().wait(4), 1, [1, 'WHOLE'])).toEqual({ ok: true, errors: [], warnings: [] });
  });

  it('refuses one side for a party that did not agree to share', () => {
    const r = check(floor().wait(2), 1, [1, 'A']);
    expect(r.ok).toBe(false);
    expect(r.errors).toContain('Token 1 did not agree to share');
  });

  it('refuses a group of 3 on one side of a 4-seater', () => {
    const r = check(floor().wait(3, { share: true }), 1, [1, 'A']);
    expect(r.errors).toContain('A group of 3 does not fit one side of Table 1 (2 seats)');
  });

  it('refuses a whole table when one side is already used', () => {
    const r = check(floor().occupy(1, 'A').wait(2), 1, [1, 'WHOLE']);
    expect(r.errors).toContain('Table 1 is not empty');
  });

  it('refuses a side that is already taken', () => {
    const r = check(floor().occupy(1, 'A').wait(2, { share: true }), 1, [1, 'A']);
    expect(r.errors).toContain('Table 1 side A is taken');
  });

  it('accepts the open side next to another sharing group', () => {
    expect(check(floor().occupy(1, 'A').wait(2, { share: true }), 1, [1, 'B']).ok).toBe(true);
  });

  it('refuses a side when the other side is a whole-table party', () => {
    const r = check(floor().occupy(1).wait(1, { share: true }), 1, [1, 'B']);
    expect(r.errors).toContain('Table 1 is not empty');
  });

  it('refuses locked, manually occupied and inactive tables', () => {
    expect(check(floor().lock(1).wait(2), 1, [1, 'WHOLE']).errors).toContain('Table 1 is locked');
    expect(check(floor().manual(1).wait(2), 1, [1, 'WHOLE']).errors).toContain('Table 1 is occupied');
    expect(check(floor().inactive(1).wait(2), 1, [1, 'WHOLE']).errors).toContain('Table 1 is not in use');
  });

  it('refuses sides while sharing is switched off', () => {
    const state = floor().wait(2, { share: true }).build();
    const r = validateAllocation(state, tokenId(1), [{ tableId: 1, placement: 'A' }], { sharingEnabled: false });
    expect(r.errors).toContain('Sharing is switched off');
  });

  it('refuses a token that is not waiting', () => {
    const r = validateAllocation(floor().occupy(1).build(), tokenId(101), [{ tableId: 2, placement: 'WHOLE' }]);
    expect(r.errors).toContain('Token 101 is SEATED, not WAITING');
  });

  it('refuses a table too small for the group', () => {
    expect(check(floor().wait(5), 1, [1, 'WHOLE']).errors).toContain('Not enough seats: 4 for a group of 5');
  });

  it('lets staff join two whole tables for a group of 7+', () => {
    expect(check(floor().wait(9), 1, [11, 'WHOLE'], [1, 'WHOLE']).ok).toBe(true);
    expect(check(floor().wait(9), 1, [1, 'WHOLE'], [2, 'WHOLE']).errors).toContain('Not enough seats: 8 for a group of 9');
  });

  it('does not let a group of 6 or fewer hold two tables', () => {
    expect(check(floor().wait(6), 1, [1, 'WHOLE'], [2, 'WHOLE']).errors).toContain(
      'Only a group of 7 or more can be given several tables',
    );
  });

  it('warns, but allows, a 6-seater for 4 people while a group of 5–6 waits', () => {
    const r = check(floor().freeOnly(11).wait(4).wait(6), 1, [11, 'WHOLE']);
    expect(r.ok).toBe(true);
    expect(r.warnings).toContain('A group of 5–6 is waiting for a 6-seater');
  });

  it('warns, but allows, skipping the party the engine suggested', () => {
    const r = check(floor().freeOnly(1).wait(2).wait(2), 2, [1, 'WHOLE']);
    expect(r.ok).toBe(true);
    expect(r.warnings).toContain('Table 1 was suggested for token 1, who is ahead in the queue');
  });

  it('gives no warnings when staff confirm exactly what was suggested', () => {
    expect(check(floor().freeOnly(11, 12).wait(4).wait(5), 1, [11, 'WHOLE']).warnings).toEqual([]);
  });
});
