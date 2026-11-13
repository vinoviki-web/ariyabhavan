import type { FloorView, Placement, PlacementInput, TokenView } from '../api';

type Option = { value: string; label: string };

/** Seats that could fit this party right now. The server re-checks everything. */
export function seatOptions(floor: FloorView, token: Pick<TokenView, 'id' | 'partySize' | 'sharing'>, ignoreOwn = false): Option[] {
  const options: Option[] = [];
  for (const t of floor.tables) {
    const own = (s: { token: { id: string } | null }) => ignoreOwn && s.token?.id === token.id;
    const wholeFree =
      (t.status === 'AVAILABLE' || (t.status === 'RESERVED' && t.heldFor?.id === token.id)) ||
      (ignoreOwn && t.whole && own(t.whole));
    if (wholeFree && (t.capacity >= token.partySize || token.partySize > 6)) {
      options.push({ value: `${t.id}:WHOLE`, label: `Table ${t.number} (${t.capacity} seats)` });
    }
    if (token.sharing && token.partySize <= t.capacity / 2 && !t.whole && t.status !== 'LOCKED' && t.status !== 'RESERVED' && t.status !== 'OCCUPIED') {
      for (const side of ['A', 'B'] as const) {
        const seat = t.sides[side];
        if (seat.status === 'FREE' || seat.status === 'SHARING_PENDING' || own(seat)) {
          const next = seat.status === 'SHARING_PENDING' ? ' next to a sharer' : '';
          options.push({ value: `${t.id}:${side}`, label: `Table ${t.number}, side ${side}${next}` });
        }
      }
    }
  }
  return options;
}

export const toPlacement = (v: string): PlacementInput => {
  const [tableId, placement] = v.split(':');
  return { tableId: Number(tableId), placement: placement as Placement };
};
