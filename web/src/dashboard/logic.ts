import type { CancelledToken, FloorView, Placement, SeatView, Suggestion, TableView, TokenView } from '../api';
import { seatLabel } from '../floor/format';

/*
 * Pure helpers for the Dashboard (approved "Dashboard · Desktop" board).
 * Everything here only reads the floor view the server sends; nothing decides seating.
 */

export type StatusTab = 'waiting' | 'assigned' | 'arrived' | 'seated' | 'cancelled';

export const STATUS_TABS: { key: StatusTab; label: string }[] = [
  { key: 'waiting', label: 'Waiting' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'arrived', label: 'Arrived' },
  { key: 'seated', label: 'Seated' },
  { key: 'cancelled', label: 'Cancelled' },
];

/** Tokens per status tab. Assigned = HELD (the server's status), in the design's words. */
export function tokensByStatus(floor: FloorView) {
  return {
    waiting: floor.queue,
    assigned: floor.atTables.filter((t) => t.status === 'HELD'),
    arrived: floor.atTables.filter((t) => t.status === 'ARRIVED'),
    seated: floor.atTables.filter((t) => t.status === 'SEATED'),
    cancelled: floor.cancelled,
  } satisfies Record<StatusTab, (TokenView | CancelledToken)[]>;
}

export function sourceLabel(t: Pick<TokenView, 'source' | 'paperRef'>) {
  if (t.source === 'WHATSAPP') return 'WhatsApp';
  if (t.source === 'WALKIN') return 'Walk-in';
  return t.paperRef ? `Paper ${t.paperRef}` : 'Paper';
}

export const displayName = (name: string | null) => (name && name.trim() ? name : 'No name');

const seatsOfTable = (t: TableView): SeatView[] => (t.whole ? [t.whole] : [t.sides.A, t.sides.B]);

/** "Table 3, side A" labels for where a token is held or sitting. */
export function seatsOf(floor: FloorView, tokenId: string): string[] {
  const out: string[] = [];
  for (const t of floor.tables) {
    if (t.whole?.token?.id === tokenId) out.push(seatLabel(t.number, 'WHOLE'));
    for (const side of ['A', 'B'] as const) if (!t.whole && t.sides[side].token?.id === tokenId) out.push(seatLabel(t.number, side));
  }
  return out;
}

/** One cell of the "Free tables" strip, in table-number order. */
export type StripKind = 'seated' | 'assigned' | 'free' | 'locked' | 'release';

export function stripKind(t: TableView): StripKind {
  const seats = seatsOfTable(t);
  if (t.needsRelease) return 'release';
  if (t.status === 'LOCKED' || t.status === 'RESERVED') return 'locked';
  if (seats.some((s) => s.status === 'HELD')) return 'assigned';
  if (t.status === 'AVAILABLE') return 'free';
  return 'seated';
}

const STRIP_WORDS: Record<StripKind, string> = {
  seated: 'seated',
  assigned: 'assigned',
  free: 'free',
  locked: 'locked or on hold',
  release: 'need release',
};

/** The four "Service at a glance" tiles. Counts match the old overview where they overlap. */
export function summary(floor: FloorView) {
  const active = floor.tables.filter((t) => t.status !== 'INACTIVE').sort((a, b) => a.number - b.number);
  const strip = active.map((t) => ({ number: t.number, kind: stripKind(t) }));
  const counts = strip.reduce<Partial<Record<StripKind, number>>>((c, s) => ({ ...c, [s.kind]: (c[s.kind] ?? 0) + 1 }), {});
  const stripLabel =
    active.length === 0
      ? 'No tables in use'
      : `Tables ${active[0]!.number} to ${active.at(-1)!.number}: ` +
        (['seated', 'assigned', 'free', 'locked', 'release'] as const)
          .filter((k) => counts[k])
          .map((k) => `${counts[k]} ${STRIP_WORDS[k]}`)
          .join(', ');
  const waits = floor.queue.map((t) => t.waitingMinutes ?? 0);
  const release = floor.tables.filter((t) => t.needsRelease).map((t) => t.number);
  return {
    waiting: floor.queue.length,
    longestWait: waits.length ? Math.max(...waits) : null,
    atEntrance: floor.queue.filter((t) => t.arrived).length,
    ready: floor.suggestions.length,
    free: floor.tables.filter((t) => t.status === 'AVAILABLE').length,
    tablesInUse: active.length,
    strip,
    stripLabel,
    assignedTables: floor.tables.filter((t) => seatsOfTable(t).some((s) => s.status === 'HELD')).length,
    release,
  };
}

/** "1 needs release · Table 18" / "2 need release · Tables 18, 19" */
export function releaseText(tables: number[]) {
  if (tables.length === 0) return null;
  return tables.length === 1 ? `1 needs release · Table ${tables[0]}` : `${tables.length} need release · Tables ${tables.join(', ')}`;
}

export type SuggestionParty = { tokenId: string; tokenNumber: number; placement: Placement; token: TokenView | undefined };

export function suggestionParties(s: Suggestion, floor: FloorView): SuggestionParty[] {
  const byId = new Map(floor.queue.map((t) => [t.id, t]));
  return s.kind === 'PAIR'
    ? s.parties.map((p) => ({ ...p, token: byId.get(p.tokenId) }))
    : [{ tokenId: s.tokenId, tokenNumber: s.tokenNumber, placement: s.placement, token: byId.get(s.tokenId) }];
}

/** Where the suggestion seats them: "52 on side A · 56 on B", "Whole table" or "Side A". */
export function placementText(parties: SuggestionParty[]) {
  if (parties.length > 1) return parties.map((p, i) => `${p.tokenNumber} on ${i === 0 ? 'side ' : ''}${p.placement}`).join(' · ');
  const p = parties[0];
  return !p || p.placement === 'WHOLE' ? 'Whole table' : `Side ${p.placement}`;
}

/** "Table 5 · A + B", "Table 9", "Table 3, side A": used in the confirmation message. */
export function seatText(tableNumber: number, parties: SuggestionParty[]) {
  if (parties.length > 1) return `Table ${tableNumber} · ${parties.map((p) => p.placement).join(' + ')}`;
  return seatLabel(tableNumber, parties[0]?.placement ?? 'WHOLE');
}

/** "customer left · still holds Table 18" / "cancelled on WhatsApp" */
export function cancelledMeta(t: CancelledToken) {
  const why = t.cancelledBy === null ? 'cancelled on WhatsApp' : (t.cancelReason ?? 'cancelled by staff').toLowerCase();
  const holds = t.stillHolds.length ? ` · still holds ${t.stillHolds.map((h) => seatLabel(h.table, h.placement)).join(' + ')}` : '';
  return why + holds;
}
