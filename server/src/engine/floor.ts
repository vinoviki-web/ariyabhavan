import type { FloorState, Placement, QueueToken, Side, TableInfo } from './types.js';

export type SideState =
  | { status: 'FREE' }
  /** Free, but the other side has a sharing group: only another sharing group may sit here. */
  | { status: 'SHARING_PENDING' }
  | { status: 'HELD' | 'OCCUPIED'; tokenId: string; tokenNumber: number; partySize: number; needsRelease: boolean };

export type TableStatus =
  | 'AVAILABLE'
  | 'HELD' // whole table held for one party
  | 'OCCUPIED' // whole table, party eating (or manually occupied)
  | 'SHARING_PENDING' // one side used by a sharing group, other side open to a sharer
  | 'SHARED' // both sides used by two sharing groups
  | 'RESERVED' // empty, held for a waiting group of 7+
  | 'LOCKED'
  | 'INACTIVE';

export type TableState = {
  table: TableInfo;
  status: TableStatus;
  /** The whole-table party, if any. */
  whole: Extract<SideState, { tokenId: string }> | null;
  sides: Record<Side, SideState>;
  manual: boolean;
  /** Some allocation here belongs to a cancelled token; staff must release it (Q17). */
  needsRelease: boolean;
};

function occupantState(token: QueueToken | undefined, tokenId: string) {
  const status = token?.status;
  return {
    status: status === 'SEATED' ? ('OCCUPIED' as const) : ('HELD' as const),
    tokenId,
    tokenNumber: token?.number ?? 0,
    partySize: token?.partySize ?? 0,
    needsRelease: status === 'CANCELLED' || status === 'COMPLETED' || token === undefined,
  };
}

export function deriveTableStates(state: FloorState): TableState[] {
  const tokensById = new Map(state.tokens.map((t) => [t.id, t]));
  const allocsByTable = new Map<number, { tokenId: string; placement: Placement }[]>();
  for (const a of state.allocations) {
    const list = allocsByTable.get(a.tableId) ?? [];
    list.push(a);
    allocsByTable.set(a.tableId, list);
  }

  return [...state.tables]
    .sort((a, b) => a.number - b.number)
    .map((table) => {
      const allocs = allocsByTable.get(table.id) ?? [];
      const wholeAlloc = allocs.find((a) => a.placement === 'WHOLE');
      const whole = wholeAlloc ? occupantState(tokensById.get(wholeAlloc.tokenId), wholeAlloc.tokenId) : null;

      const sideOf = (side: Side): SideState => {
        if (whole) return whole;
        const a = allocs.find((x) => x.placement === side);
        return a ? occupantState(tokensById.get(a.tokenId), a.tokenId) : { status: 'FREE' };
      };
      const sides = { A: sideOf('A'), B: sideOf('B') };
      // A free side next to a sharing group is reserved for another sharing group.
      if (!whole) {
        if (sides.A.status === 'FREE' && 'tokenId' in sides.B) sides.A = { status: 'SHARING_PENDING' };
        if (sides.B.status === 'FREE' && 'tokenId' in sides.A) sides.B = { status: 'SHARING_PENDING' };
      }

      const used = [sides.A, sides.B].filter((s) => 'tokenId' in s).length;
      let status: TableStatus;
      if (!table.active) status = 'INACTIVE';
      else if (table.locked) status = 'LOCKED';
      else if (table.manualOccupied) status = 'OCCUPIED';
      else if (whole) status = whole.status;
      else if (used === 2) status = 'SHARED';
      else if (used === 1) status = 'SHARING_PENDING';
      else if (table.reservedFor) status = 'RESERVED';
      else status = 'AVAILABLE';

      return {
        table,
        status,
        whole,
        sides,
        manual: table.manualOccupied,
        needsRelease: (whole?.needsRelease ?? false) || allocs.some((a) => occupantState(tokensById.get(a.tokenId), a.tokenId).needsRelease),
      };
    });
}

/** A table that can take new parties at all (not locked, inactive or manually occupied). */
export const isUsable = (table: TableInfo) =>
  table.active && !table.locked && !table.manualOccupied && table.reservedFor === null;
