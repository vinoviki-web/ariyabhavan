/**
 * Core types for the queue and seating engine. The engine is pure: it takes a
 * snapshot of the floor and the queue and returns decisions, never touching the
 * database or the clock itself.
 */

export type Side = 'A' | 'B';

/** Where a party sits: the whole table, or one side of it when sharing. */
export type Placement = 'WHOLE' | Side;

export type TokenStatus =
  | 'WAITING' // in the queue
  | 'HELD' // a table (or side) has been allocated; customer notified
  | 'ARRIVED' // customer is at the host stand; table still held for them
  | 'SEATED' // eating (table OCCUPIED)
  | 'COMPLETED' // left; table marked AVAILABLE
  | 'CANCELLED';

export const ACTIVE_STATUSES: readonly TokenStatus[] = ['WAITING', 'HELD', 'ARRIVED', 'SEATED'];

export type TableInfo = {
  id: number;
  number: number;
  capacity: 4 | 6;
  active: boolean;
  locked: boolean;
  /** Staff occupied (part of) the table without a token; blocks the whole table (Q15). */
  manualOccupied: boolean;
  /** Held empty for a waiting group of 7+ until staff can join a second table (Finding 4). */
  reservedFor: string | null;
};

export type QueueToken = {
  id: string;
  /** Number shown to the customer, e.g. Token 47. */
  number: number;
  partySize: number;
  /** Customer agreed to share a table with another group. */
  sharing: boolean;
  status: TokenStatus;
  /** Queue order key (ms). Registration time, or actual arrival time for offline entries. */
  queuedAt: number;
  /** Set when staff mark the customer as at the host stand (may be before allocation). */
  arrivedAt: number | null;
};

/** An active allocation of a token to a table or one side of it. Ended allocations are not in the state. */
export type Allocation = {
  id: string;
  tokenId: string;
  tableId: number;
  placement: Placement;
};

export type FloorState = {
  tables: TableInfo[];
  tokens: QueueToken[];
  allocations: Allocation[];
};

export const seatsPerSide = (table: Pick<TableInfo, 'capacity'>) => table.capacity / 2;
