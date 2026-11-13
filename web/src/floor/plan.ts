import type { FloorView, SeatView, TableView } from '../api';

/*
 * How each table is drawn on the floor plan (approved "Floor plan · component" board).
 * Pure: reads only the floor view from the server.
 */

export type HalfKind = 'free' | 'open' | 'held' | 'arrived' | 'seated' | 'locked' | 'big' | 'release';
export type ChairKind = 'empty' | 'occ' | 'held' | 'muted';
export type CaptionTone = 'normal' | 'next' | 'alert';

export type PlanHalf = { kind: HalfKind; text: string };
export type PlanTable = {
  id: number;
  number: number;
  capacity: number;
  halves: PlanHalf[];
  chairsA: ChairKind;
  chairsB: ChairKind;
  next: boolean;
  caption: string;
  tone: CaptionTone;
  aria: string;
};

export const chairKind = (k: HalfKind): ChairKind =>
  k === 'seated' ? 'occ' : k === 'held' || k === 'arrived' ? 'held' : k === 'free' || k === 'open' ? 'empty' : 'muted';

function seatHalf(seat: SeatView, side: 'A' | 'B' | null): PlanHalf {
  const prefix = side ? `${side} ` : '';
  const num = seat.token ? `#${seat.token.number}` : '';
  if (seat.needsRelease) return { kind: 'release', text: side ? `${side} release` : 'Release' };
  if (seat.status === 'HELD') return { kind: seat.token?.status === 'ARRIVED' ? 'arrived' : 'held', text: prefix + num };
  if (seat.status === 'OCCUPIED') return { kind: 'seated', text: seat.token ? prefix + num : side ? `${side} in use` : 'In use' };
  if (seat.status === 'SHARING_PENDING') return { kind: 'open', text: `${side ?? ''} open`.trim() };
  return { kind: 'free', text: side ?? '' };
}

const WORD: Record<HalfKind, string> = {
  free: 'free',
  open: 'open to share',
  held: 'assigned',
  arrived: 'arrived',
  seated: 'seated',
  locked: 'locked',
  big: 'held for big group',
  release: 'needs release',
};
const CAPTION: Partial<Record<HalfKind, string>> = { seated: 'Seated', held: 'Assigned', arrived: 'Arrived', release: 'Release' };

/** Token numbers the server suggests for each table, in suggestion order. */
export function suggestedFor(floor: FloorView): Map<number, number[]> {
  const m = new Map<number, number[]>();
  for (const s of floor.suggestions) {
    const nums = s.kind === 'PAIR' ? s.parties.map((p) => p.tokenNumber) : [s.tokenNumber];
    m.set(s.tableId, [...(m.get(s.tableId) ?? []), ...nums]);
  }
  return m;
}

export function planTable(t: TableView, suggested: number[] | undefined): PlanTable {
  const base = { id: t.id, number: t.number, capacity: t.capacity };
  const describe = (d: string) => `Table ${t.number}, ${t.capacity} seats, ${d}`;
  const whole = (kind: HalfKind, text: string, caption: string, tone: CaptionTone, d: string): PlanTable => ({
    ...base,
    halves: [{ kind, text }],
    chairsA: chairKind(kind),
    chairsB: chairKind(kind),
    next: false,
    caption,
    tone,
    aria: describe(d),
  });

  if (t.status === 'INACTIVE') return whole('locked', 'Out of use', 'Out of use', 'normal', 'out of use');
  if (t.status === 'LOCKED') return whole('locked', 'Locked', 'Locked', 'normal', 'locked');
  if (t.status === 'RESERVED') {
    const n = t.heldFor?.number;
    return whole('big', n ? `Big #${n}` : 'Big group', 'Big group', 'normal', n ? `held for big group, token ${n}` : 'held for big group');
  }
  if (t.whole) {
    const h = seatHalf(t.whole, null);
    const n = t.whole.token?.number;
    const caption = t.whole.status === 'OCCUPIED' && !t.whole.token ? 'No token' : (CAPTION[h.kind] ?? 'Seated');
    return whole(h.kind, h.text, caption, h.kind === 'release' ? 'alert' : 'normal', `${WORD[h.kind]}${n ? `, token ${n}` : ''}`);
  }
  if (t.status === 'OCCUPIED') return whole('seated', 'In use', 'No token', 'normal', 'occupied without a token');

  const a = seatHalf(t.sides.A, 'A');
  const b = seatHalf(t.sides.B, 'B');
  const tokenA = t.sides.A.token?.number;
  const tokenB = t.sides.B.token?.number;
  const sideWords = [`side A ${WORD[a.kind]}${tokenA ? `, token ${tokenA}` : ''}`, `side B ${WORD[b.kind]}${tokenB ? `, token ${tokenB}` : ''}`].join(', ');
  const busy = (k: HalfKind) => k !== 'free' && k !== 'open';

  let caption: string;
  let tone: CaptionTone = 'normal';
  if (a.kind === 'release' || b.kind === 'release') {
    caption = 'Release';
    tone = 'alert';
  } else if (a.kind === 'seated' && b.kind === 'seated') caption = 'Shared';
  else if (busy(a.kind) && !busy(b.kind)) caption = `A ${WORD[a.kind]}`;
  else if (busy(b.kind) && !busy(a.kind)) caption = `B ${WORD[b.kind]}`;
  else if (busy(a.kind) && busy(b.kind)) caption = 'Shared';
  else caption = 'Free';

  const next = !!suggested?.length;
  if (next) {
    caption = `Next #${suggested!.join('+')}`;
    tone = 'next';
  }
  const all = !busy(a.kind) && !busy(b.kind) && a.kind === 'free' && b.kind === 'free';
  return {
    ...base,
    halves: [a, b],
    chairsA: chairKind(a.kind),
    chairsB: chairKind(b.kind),
    next,
    caption,
    tone,
    aria: describe(
      (all ? 'free' : sideWords) + (next ? `, suggested for token${suggested!.length > 1 ? 's' : ''} ${suggested!.join(' and ')}` : ''),
    ),
  };
}

export type Zone = { capacity: number; label: string; range: string; tables: PlanTable[] };

/** 4-seaters and 6-seaters, each with "Tables 1–10 · 2 per side" taken from the real tables. */
export function planZones(floor: FloorView): Zone[] {
  const suggested = suggestedFor(floor);
  const caps = [...new Set(floor.tables.map((t) => t.capacity))].sort((x, y) => x - y);
  return caps.map((capacity) => {
    const list = floor.tables.filter((t) => t.capacity === capacity).sort((x, y) => x.number - y.number);
    const first = list[0]?.number;
    const last = list.at(-1)?.number;
    return {
      capacity,
      label: `${capacity}-seaters`,
      range: `${first === last ? `Table ${first}` : `Tables ${first}–${last}`} · ${capacity / 2} per side`,
      tables: list.map((t) => planTable(t, suggested.get(t.id))),
    };
  });
}

/** Floor header counts: "11 seated", "4 assigned", "3 free", "2 locked or on hold". */
export function floorCounts(floor: FloorView) {
  const active = floor.tables.filter((t) => t.status !== 'INACTIVE');
  const seats = active.reduce((s, t) => s + t.capacity, 0);
  return { tables: active.length, seats };
}
