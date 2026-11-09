import { isUsable } from './floor.js';
import { waitingQueue } from './queue.js';
import {
  seatsPerSide,
  type Allocation,
  type FloorState,
  type Placement,
  type QueueToken,
  type Side,
  type TableInfo,
} from './types.js';

/**
 * Kinds of seating unit, named by what they are and the table size:
 * - WHOLE4 / WHOLE6:      an empty table for one party
 * - PENDING4 / PENDING6:  the free side of a table whose other side has a sharing group
 * - NEWSIDE4 / NEWSIDE6:  one side of an empty table; the other side becomes SHARING_PENDING
 */
export type UnitKind = 'WHOLE4' | 'WHOLE6' | 'PENDING4' | 'PENDING6' | 'NEWSIDE4' | 'NEWSIDE6';

export type SuggestOptions = {
  /** Restaurant-wide sharing switch. When off, everyone is seated at a whole table. */
  sharingEnabled?: boolean;
  /** Token/table pairs staff rejected; skipped until the caller clears them (rule 7). */
  rejected?: ReadonlyArray<{ tokenId: string; tableId: number }>;
  /**
   * Keep an empty 6-seater for each waiting group of 5–6 before smaller groups
   * may use it (agreed default: on). Off = strict first come, first served.
   */
  reserveSixesForBigGroups?: boolean;
};

export type Suggestion =
  | {
      kind: 'SINGLE';
      tokenId: string;
      tokenNumber: number;
      tableId: number;
      tableNumber: number;
      placement: Placement;
      reason: string;
    }
  | {
      /** Two sharing groups on the two sides of one empty table (Q14). */
      kind: 'PAIR';
      tableId: number;
      tableNumber: number;
      parties: [
        { tokenId: string; tokenNumber: number; placement: 'A' },
        { tokenId: string; tokenNumber: number; placement: 'B' },
      ];
      reason: string;
    };

export const MAX_AUTO_PARTY_SIZE = 6;

const isBigGroup = (t: QueueToken) => t.partySize >= 5 && t.partySize <= MAX_AUTO_PARTY_SIZE;

/**
 * Where a party may sit, best first (Q7–Q12 plus the agreed defaults):
 * - 5–6:                 whole 6-seater
 * - 4:                   whole 4-seater, then whole 6-seater
 * - 3 sharing:           whole 4-seater, then a side of a 6-seater (an open side first)
 * - 3 not sharing:       whole 4-seater, then whole 6-seater
 * - 1–2 sharing:         an open side (4-seater first), then a side of an empty 4-seater, then of a 6-seater
 * - 1–2 not sharing:     whole 4-seater, then whole 6-seater
 * - 7+:                  never suggested; staff seat them manually
 */
export function preferences(token: Pick<QueueToken, 'partySize' | 'sharing'>, sharingEnabled = true): UnitKind[] {
  const size = token.partySize;
  const share = token.sharing && sharingEnabled;
  if (size < 1 || size > MAX_AUTO_PARTY_SIZE) return [];
  if (size >= 5) return ['WHOLE6'];
  if (size === 4) return ['WHOLE4', 'WHOLE6'];
  if (size === 3) return share ? ['WHOLE4', 'PENDING6', 'NEWSIDE6'] : ['WHOLE4', 'WHOLE6'];
  return share ? ['PENDING4', 'PENDING6', 'NEWSIDE4', 'NEWSIDE6'] : ['WHOLE4', 'WHOLE6'];
}

/** Mutable view of what each table can still take, used during one suggestion pass. */
type Slot = {
  table: TableInfo;
  /** Sides taken (by real or suggested allocations); 'WHOLE' means the table is fully taken. */
  taken: Set<Placement>;
};

function buildSlots(state: FloorState): Map<number, Slot> {
  const slots = new Map<number, Slot>();
  for (const table of state.tables) slots.set(table.id, { table, taken: new Set() });
  for (const a of state.allocations) slots.get(a.tableId)?.taken.add(a.placement);
  return slots;
}

function unitOf(slot: Slot, sharingEnabled: boolean): { kind: UnitKind; placement: Placement }[] {
  const { table, taken } = slot;
  if (!isUsable(table) || taken.has('WHOLE')) return [];
  const six = table.capacity === 6;
  if (taken.size === 0) {
    const units: { kind: UnitKind; placement: Placement }[] = [{ kind: six ? 'WHOLE6' : 'WHOLE4', placement: 'WHOLE' }];
    if (sharingEnabled) units.push({ kind: six ? 'NEWSIDE6' : 'NEWSIDE4', placement: 'A' });
    return units;
  }
  if (taken.size === 1 && sharingEnabled) {
    const free: Side = taken.has('A') ? 'B' : 'A';
    return [{ kind: six ? 'PENDING6' : 'PENDING4', placement: free }];
  }
  return [];
}

const UNIT_LABEL: Record<UnitKind, string> = {
  WHOLE4: 'a free 4-seater',
  WHOLE6: 'a free 6-seater',
  PENDING4: 'the open side of a shared 4-seater',
  PENDING6: 'the open side of a shared 6-seater',
  NEWSIDE4: 'one side of a free 4-seater',
  NEWSIDE6: 'one side of a free 6-seater',
};

/**
 * The seating suggestions for the current floor: the oldest waiting party that
 * fits takes the best unit available to it (FIFO among eligible, Q29). An empty
 * 6-seater is kept for a waiting group of 5–6 before smaller groups may use it.
 * Staff confirm or reject every suggestion (Q6).
 */
export function suggest(state: FloorState, options: SuggestOptions = {}): Suggestion[] {
  const sharingEnabled = options.sharingEnabled ?? true;
  const reserveSixes = options.reserveSixesForBigGroups ?? true;
  const rejected = new Set((options.rejected ?? []).map((r) => `${r.tokenId}:${r.tableId}`));
  const slots = buildSlots(state);
  const queue = waitingQueue(state.tokens);

  // Big groups (5–6) still waiting for a table in this pass.
  let bigWaiting = queue.filter(isBigGroup).length;
  const emptySixes = () =>
    [...slots.values()].filter((s) => s.table.capacity === 6 && isUsable(s.table) && s.taken.size === 0).length;

  const picks: { token: QueueToken; slot: Slot; kind: UnitKind; placement: Placement }[] = [];

  for (const token of queue) {
    const prefs = preferences(token, sharingEnabled);
    if (prefs.length === 0) continue;

    // A smaller group may open an empty 6-seater only if one is left over for each big group waiting.
    const mayOpenSix = !reserveSixes || isBigGroup(token) || emptySixes() > bigWaiting;

    let chosen: (typeof picks)[number] | null = null;
    for (const kind of prefs) {
      if ((kind === 'WHOLE6' || kind === 'NEWSIDE6') && !mayOpenSix) continue;
      const candidates = [...slots.values()]
        .sort((a, b) => a.table.number - b.table.number)
        .flatMap((slot) => unitOf(slot, sharingEnabled).map((u) => ({ slot, ...u })))
        .filter((u) => u.kind === kind && !rejected.has(`${token.id}:${u.slot.table.id}`));
      const first = candidates[0];
      if (first) {
        chosen = { token, slot: first.slot, kind, placement: first.placement };
        break;
      }
    }
    if (!chosen) continue;

    chosen.slot.taken.add(chosen.placement);
    if (isBigGroup(token)) bigWaiting--;
    picks.push(chosen);
  }

  // Two sharing groups placed on the same empty table in this pass become one paired suggestion.
  const suggestions: Suggestion[] = [];
  const paired = new Set<QueueToken>();
  for (const pick of picks) {
    if (paired.has(pick.token)) continue;
    const isNewSide = pick.kind === 'NEWSIDE4' || pick.kind === 'NEWSIDE6';
    const partner = isNewSide
      ? picks.find((p) => p !== pick && p.slot === pick.slot && (p.kind === 'PENDING4' || p.kind === 'PENDING6'))
      : undefined;
    if (partner) {
      paired.add(partner.token);
      suggestions.push({
        kind: 'PAIR',
        tableId: pick.slot.table.id,
        tableNumber: pick.slot.table.number,
        parties: [
          { tokenId: pick.token.id, tokenNumber: pick.token.number, placement: 'A' },
          { tokenId: partner.token.id, tokenNumber: partner.token.number, placement: 'B' },
        ],
        reason: `Both groups agreed to share; one side each of a free ${pick.slot.table.capacity}-seater`,
      });
    } else {
      suggestions.push({
        kind: 'SINGLE',
        tokenId: pick.token.id,
        tokenNumber: pick.token.number,
        tableId: pick.slot.table.id,
        tableNumber: pick.slot.table.number,
        placement: pick.placement,
        reason: `Oldest waiting party that fits ${UNIT_LABEL[pick.kind]}`,
      });
    }
  }
  return suggestions;
}

export type ValidationResult = { ok: boolean; errors: string[]; warnings: string[] };

/**
 * Checks a staff allocation (confirmed suggestion or manual choice) against the
 * hard rules. Errors block it; warnings are shown but staff may proceed.
 * `placements` has one entry, except a group of 7+ may be given several whole tables.
 */
export function validateAllocation(
  state: FloorState,
  tokenId: string,
  placements: ReadonlyArray<{ tableId: number; placement: Placement }>,
  options: { sharingEnabled?: boolean } = {},
): ValidationResult {
  const sharingEnabled = options.sharingEnabled ?? true;
  const errors: string[] = [];
  const warnings: string[] = [];
  const token = state.tokens.find((t) => t.id === tokenId);
  if (!token) return { ok: false, errors: ['Token not found'], warnings };
  if (token.status !== 'WAITING') errors.push(`Token ${token.number} is ${token.status}, not WAITING`);
  if (placements.length === 0) errors.push('Choose a table');
  if (new Set(placements.map((p) => p.tableId)).size !== placements.length) errors.push('The same table was chosen twice');
  if (placements.length > 1) {
    if (token.partySize <= MAX_AUTO_PARTY_SIZE) errors.push('Only a group of 7 or more can be given several tables');
    if (placements.some((p) => p.placement !== 'WHOLE')) errors.push('Joined tables must be whole tables');
  }

  const slots = buildSlots(state);
  let seats = 0;
  for (const p of placements) {
    const slot = slots.get(p.tableId);
    if (!slot) {
      errors.push('Table not found');
      continue;
    }
    const { table, taken } = slot;
    const label = `Table ${table.number}`;
    if (!table.active) errors.push(`${label} is not in use`);
    if (table.locked) errors.push(`${label} is locked`);
    if (table.manualOccupied) errors.push(`${label} is occupied`);
    if (table.reservedFor && table.reservedFor !== token.id) {
      const holder = state.tokens.find((t) => t.id === table.reservedFor);
      errors.push(`${label} is held for token ${holder?.number ?? '?'}`);
    }

    if (p.placement === 'WHOLE') {
      if (taken.size > 0) errors.push(`${label} is not empty`);
      seats += table.capacity;
    } else {
      if (!sharingEnabled) errors.push('Sharing is switched off');
      if (!token.sharing) errors.push(`Token ${token.number} did not agree to share`);
      if (token.partySize > seatsPerSide(table)) {
        errors.push(`A group of ${token.partySize} does not fit one side of ${label} (${seatsPerSide(table)} seats)`);
      }
      if (taken.has('WHOLE')) errors.push(`${label} is not empty`);
      if (taken.has(p.placement)) errors.push(`${label} side ${p.placement} is taken`);
      seats += seatsPerSide(table);
    }
  }
  if (placements.length > 0 && seats < token.partySize && errors.length === 0) {
    errors.push(`Not enough seats: ${seats} for a group of ${token.partySize}`);
  }

  if (errors.length === 0) {
    // Soft checks: staff can override, but should see what they are overriding.
    const sixUsedBySmall = placements.some((p) => {
      const slot = slots.get(p.tableId)!;
      return slot.table.capacity === 6 && slot.taken.size === 0 && token.partySize <= 4;
    });
    const emptySixes = [...slots.values()].filter(
      (s) => s.table.capacity === 6 && isUsable(s.table) && s.taken.size === 0,
    ).length;
    const bigWaiting = waitingQueue(state.tokens).filter((t) => t.id !== token.id && isBigGroup(t)).length;
    if (sixUsedBySmall && emptySixes <= bigWaiting) {
      warnings.push('A group of 5–6 is waiting for a 6-seater');
    }
    const best = suggest(state, { sharingEnabled }).find((s) =>
      placements.some((p) => p.tableId === s.tableId),
    );
    if (best) {
      const ids = best.kind === 'PAIR' ? best.parties.map((x) => x.tokenId) : [best.tokenId];
      const numbers = best.kind === 'PAIR' ? best.parties.map((x) => x.tokenNumber) : [best.tokenNumber];
      if (!ids.includes(token.id)) {
        warnings.push(`Table ${best.tableNumber} was suggested for token ${numbers.join(' and ')}, who is ahead in the queue`);
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

/** Returns a new state with the allocation added and the token HELD. Call validateAllocation first. */
export function applyAllocation(state: FloorState, allocations: ReadonlyArray<Allocation>): FloorState {
  const tokenIds = new Set(allocations.map((a) => a.tokenId));
  return {
    ...state,
    tables: state.tables.map((t) => (t.reservedFor && tokenIds.has(t.reservedFor) ? { ...t, reservedFor: null } : t)),
    tokens: state.tokens.map((t) => (tokenIds.has(t.id) ? { ...t, status: 'HELD' as const } : t)),
    allocations: [...state.allocations, ...allocations],
  };
}
