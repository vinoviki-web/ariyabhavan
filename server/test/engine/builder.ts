import type { Suggestion } from '../../src/engine/allocate.js';
import type { Allocation, FloorState, Placement, QueueToken, TableInfo, TokenStatus } from '../../src/engine/types.js';

/**
 * Builds floor states for tests in restaurant terms. Tables are the pilot floor
 * (1–10 four-seaters, 11–20 six-seaters) with id = table number. Waiting tokens
 * are numbered 1, 2, 3… in queue order; parties already at tables are 101, 102…
 */
export class FloorBuilder {
  private tables: TableInfo[] = Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    number: i + 1,
    capacity: i < 10 ? 4 : 6,
    active: true,
    locked: false,
    manualOccupied: false,
    reservedFor: null,
  }));
  private tokens: QueueToken[] = [];
  private allocations: Allocation[] = [];
  private nextWaiting = 1;
  private nextSeated = 101;
  private minute = 0;

  /** Adds a waiting party; each one joins one minute after the previous. */
  wait(partySize: number, opts: { share?: boolean } = {}) {
    const number = this.nextWaiting++;
    this.tokens.push({
      id: tokenId(number),
      number,
      partySize,
      sharing: opts.share ?? false,
      status: 'WAITING',
      queuedAt: ++this.minute * 60_000,
      arrivedAt: null,
    });
    return this;
  }

  /** Puts a party at a table (whole, or one side when sharing). */
  occupy(
    tableNumber: number,
    placement: Placement = 'WHOLE',
    opts: { size?: number; status?: TokenStatus } = {},
  ) {
    const table = this.table(tableNumber);
    const number = this.nextSeated++;
    const size = opts.size ?? (placement === 'WHOLE' ? table.capacity : table.capacity / 2);
    this.tokens.push({
      id: tokenId(number),
      number,
      partySize: size,
      sharing: placement !== 'WHOLE',
      status: opts.status ?? 'SEATED',
      queuedAt: 0,
      arrivedAt: 0,
    });
    this.allocations.push({ id: `a${number}`, tokenId: tokenId(number), tableId: table.id, placement });
    return this;
  }

  /** Occupies every table except the listed ones (only tables that are still empty). */
  freeOnly(...tableNumbers: number[]) {
    for (const t of this.tables) {
      if (tableNumbers.includes(t.number)) continue;
      if (this.allocations.some((a) => a.tableId === t.id)) continue;
      this.occupy(t.number);
    }
    return this;
  }

  lock(tableNumber: number) {
    this.table(tableNumber).locked = true;
    return this;
  }

  manual(tableNumber: number) {
    this.table(tableNumber).manualOccupied = true;
    return this;
  }

  /** Holds an empty table for waiting token `token` (a group of 7+). */
  reserve(tableNumber: number, token: number) {
    this.table(tableNumber).reservedFor = tokenId(token);
    return this;
  }

  inactive(tableNumber: number) {
    this.table(tableNumber).active = false;
    return this;
  }

  /** A party that cancelled on WhatsApp while their table was held; staff haven't released it yet. */
  cancelledHold(tableNumber: number, placement: Placement = 'WHOLE') {
    this.occupy(tableNumber, placement, { status: 'CANCELLED' });
    return this;
  }

  build(): FloorState {
    return structuredClone({ tables: this.tables, tokens: this.tokens, allocations: this.allocations });
  }

  private table(n: number) {
    const t = this.tables.find((x) => x.number === n);
    if (!t) throw new Error(`no table ${n}`);
    return t;
  }
}

export const tokenId = (number: number) => `t${number}`;
export const floor = () => new FloorBuilder();

/** "#2 → 5" for a whole table, "#2 → 14/B" for a side, "#3+#4 → 11/A+B" for a pair. */
export function fmt(s: Suggestion): string {
  if (s.kind === 'PAIR') return `#${s.parties[0].tokenNumber}+#${s.parties[1].tokenNumber} → ${s.tableNumber}/A+B`;
  return `#${s.tokenNumber} → ${s.tableNumber}${s.placement === 'WHOLE' ? '' : `/${s.placement}`}`;
}
