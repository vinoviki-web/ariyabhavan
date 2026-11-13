import type { CancelledToken, FloorView, TableView, TokenView } from '../api';
import { sourceLabel } from '../dashboard/logic';
import { people, seatLabel } from '../floor/format';
import { seatOptions } from '../floor/seats';

/*
 * Pure helpers for the Queue page (approved "Queue + token panel · Desktop" board).
 * Filters and search only narrow what the screen shows; queue order still comes from the server.
 */

export type FilterKey = 'all' | 'here' | 'share' | 'own' | 'big' | 'WHATSAPP' | 'WALKIN' | 'OFFLINE';

export const FILTERS: { key: FilterKey; label: string; test: (t: TokenView) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'here', label: 'At the entrance', test: (t) => t.arrived },
  { key: 'share', label: 'Can share', test: (t) => t.partySize <= 3 && t.sharing },
  { key: 'own', label: 'Own table', test: (t) => t.partySize <= 3 && !t.sharing },
  { key: 'big', label: '7+ groups', test: (t) => t.partySize > 6 },
  { key: 'WHATSAPP', label: 'WhatsApp', test: (t) => t.source === 'WHATSAPP' },
  { key: 'WALKIN', label: 'Walk-in', test: (t) => t.source === 'WALKIN' },
  { key: 'OFFLINE', label: 'Paper', test: (t) => t.source === 'OFFLINE' },
];

export function filterCounts(waiting: TokenView[]) {
  return Object.fromEntries(FILTERS.map((f) => [f.key, waiting.filter(f.test).length])) as Record<FilterKey, number>;
}

export function applyFilter(waiting: TokenView[], key: FilterKey) {
  const f = FILTERS.find((x) => x.key === key) ?? FILTERS[0]!;
  return waiting.filter(f.test);
}

type Searchable = Pick<TokenView, 'number' | 'name' | 'phone' | 'paperRef'>;

/** Token number, paper number, mobile digits or name. An empty query matches everything. */
export function matchesQuery(t: Searchable, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  if (/^#?\d{1,4}$/.test(q) && String(t.number) === digits) return true;
  if (digits.length >= 3 && t.phone.replace(/\D/g, '').includes(digits)) return true;
  if (t.paperRef && t.paperRef.toLowerCase().replace(/\s/g, '').includes(q.replace(/\s/g, ''))) return true;
  return !!t.name && t.name.toLowerCase().includes(q);
}

export const ordinal = (n: number) => {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
};

/** "3 people · wants own table" / "· agrees to share" / "· needs joined tables" */
export function partyText(t: Pick<TokenView, 'partySize' | 'sharing'>) {
  const extra = t.partySize > 6 ? ' · needs joined tables' : t.partySize <= 3 ? (t.sharing ? ' · agrees to share' : ' · wants own table') : '';
  return people(t.partySize) + extra;
}

/** "3rd · 21 min · at the entrance" */
export function queueText(t: TokenView) {
  return [t.position ? ordinal(t.position) : null, t.waitingMinutes !== null ? `${t.waitingMinutes} min` : null, t.arrived ? 'at the entrance' : null]
    .filter(Boolean)
    .join(' · ');
}

export type SeatChoice = { value: string; tableId: number; title: string; sub: string; whole: boolean };

/**
 * The seats the old picker offered (seatOptions, unchanged), shaped as the design's option cards:
 * "Table 5 · 4 seats · whole table", "Table 3, side B · Next to a sharer", "Table 15 · 6 seats · held for this group".
 */
export function seatChoices(floor: FloorView, token: Pick<TokenView, 'id' | 'partySize' | 'sharing'>, ignoreOwn = false): SeatChoice[] {
  const byId = new Map<number, TableView>(floor.tables.map((t) => [t.id, t]));
  return seatOptions(floor, token, ignoreOwn).map((o) => {
    const [id, placement] = o.value.split(':');
    const t = byId.get(Number(id))!;
    const whole = placement === 'WHOLE';
    const sub = whole
      ? t.status === 'RESERVED'
        ? `${t.capacity} seats · held for this group`
        : `${t.capacity} seats · whole table`
      : o.label.endsWith('next to a sharer')
        ? 'Next to a sharer'
        : `${t.capacity / 2} seats`;
    return { value: o.value, tableId: t.id, title: whole ? `Table ${t.number}` : `Table ${t.number}, side ${placement}`, sub, whole };
  });
}

/** Right side of a list row: where the token is now. */
export function placeText(floor: FloorView, t: TokenView) {
  const seats: string[] = [];
  for (const table of floor.tables) {
    if (table.whole?.token?.id === t.id) seats.push(seatLabel(table.number, 'WHOLE'));
    for (const side of ['A', 'B'] as const) if (!table.whole && table.sides[side].token?.id === t.id) seats.push(seatLabel(table.number, side));
  }
  return seats.join(' + ') || 'No table';
}

export function cancelledPlace(t: CancelledToken) {
  return t.stillHolds.length ? `Still holds ${t.stillHolds.map((h) => seatLabel(h.table, h.placement)).join(' + ')}` : 'No table';
}

/** "Cancelled by staff · Customer left. The token still holds Table 18 until someone releases it." */
export function cancelText(t: CancelledToken) {
  const who = t.cancelledBy === null ? 'Cancelled on WhatsApp by the customer.' : `Cancelled by ${t.cancelledBy}${t.cancelReason ? ` · ${t.cancelReason}` : ''}.`;
  const holds = t.stillHolds.length
    ? ` The token still holds ${t.stillHolds.map((h) => seatLabel(h.table, h.placement)).join(' + ')} until someone releases it.`
    : ' No table was held.';
  return who + holds;
}

export const rowMeta = (t: Pick<TokenView, 'partySize' | 'source' | 'paperRef'>) => `${people(t.partySize)} · ${sourceLabel(t)}`;
