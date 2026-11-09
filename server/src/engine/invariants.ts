import { MAX_AUTO_PARTY_SIZE } from './allocate.js';
import { seatsPerSide, type FloorState } from './types.js';

/**
 * Rules that must hold for every floor state, whatever happened before. Used by
 * the tests after every simulated step, and by the server as a last check
 * before saving a change. Returns human-readable violations (empty = healthy).
 */
export function checkInvariants(state: FloorState): string[] {
  const problems: string[] = [];
  const tables = new Map(state.tables.map((t) => [t.id, t]));
  const tokens = new Map(state.tokens.map((t) => [t.id, t]));

  for (const table of state.tables) {
    const here = state.allocations.filter((a) => a.tableId === table.id);
    const label = `Table ${table.number}`;
    const wholes = here.filter((a) => a.placement === 'WHOLE');
    if (wholes.length > 1) problems.push(`${label} is given whole to ${wholes.length} parties`);
    if (wholes.length > 0 && here.length > wholes.length) problems.push(`${label} is given whole and by side at once`);
    for (const side of ['A', 'B'] as const) {
      const n = here.filter((a) => a.placement === side).length;
      if (n > 1) problems.push(`${label} side ${side} has ${n} parties`);
    }
    if (here.length > 0 && table.manualOccupied) problems.push(`${label} is manually occupied and allocated`);
    if (here.length > 0 && table.locked) problems.push(`${label} is locked but allocated`);
    if (here.length > 0 && table.reservedFor) problems.push(`${label} is held for a big group but allocated`);
    if (table.reservedFor) {
      const holder = tokens.get(table.reservedFor);
      if (!holder || holder.status !== 'WAITING') problems.push(`${label} is held for a token that is not waiting`);
    }
  }

  for (const a of state.allocations) {
    const table = tables.get(a.tableId);
    const token = tokens.get(a.tokenId);
    if (!table || !token) {
      problems.push(`Allocation ${a.id} points to a missing ${table ? 'token' : 'table'}`);
      continue;
    }
    if (a.placement !== 'WHOLE') {
      if (!token.sharing) problems.push(`Token ${token.number} shares table ${table.number} without consent`);
      if (token.partySize > seatsPerSide(table)) {
        problems.push(`Token ${token.number} (${token.partySize}) does not fit side ${a.placement} of table ${table.number}`);
      }
    }
  }

  for (const token of state.tokens) {
    const mine = state.allocations.filter((a) => a.tokenId === token.id);
    const label = `Token ${token.number}`;
    switch (token.status) {
      case 'WAITING':
      case 'COMPLETED':
        if (mine.length > 0) problems.push(`${label} is ${token.status} but still has a table`);
        break;
      case 'HELD':
      case 'ARRIVED':
      case 'SEATED': {
        if (mine.length === 0) problems.push(`${label} is ${token.status} without a table`);
        const seats = mine.reduce((sum, a) => {
          const t = tables.get(a.tableId);
          return sum + (t ? (a.placement === 'WHOLE' ? t.capacity : seatsPerSide(t)) : 0);
        }, 0);
        if (mine.length > 0 && seats < token.partySize) {
          problems.push(`${label} has ${seats} seats for ${token.partySize} people`);
        }
        if (mine.length > 1 && (token.partySize <= MAX_AUTO_PARTY_SIZE || mine.some((a) => a.placement !== 'WHOLE'))) {
          problems.push(`${label} holds several tables`);
        }
        break;
      }
      case 'CANCELLED':
        // May keep a held table until staff release it (Q17); the floor flags it.
        break;
    }
  }
  return problems;
}
