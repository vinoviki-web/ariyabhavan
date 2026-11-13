import { describe, expect, it } from 'vitest';
import type { CancelledToken, FloorView, SeatView, TableView, TokenView } from '../api';
import { cancelledMeta, placementText, releaseText, seatText, sourceLabel, stripKind, suggestionParties, summary, tokensByStatus } from './logic';

const free: SeatView = { status: 'FREE', token: null, needsRelease: false, allocationId: null };
const token = (o: Partial<TokenView> = {}): TokenView => ({
  id: `t${o.number ?? 1}`,
  number: 1,
  name: null,
  phone: '+919876543210',
  partySize: 2,
  sharing: false,
  source: 'WALKIN',
  status: 'WAITING',
  position: 1,
  waitingMinutes: 5,
  arrived: false,
  paperRef: null,
  ...o,
});
const table = (o: Partial<TableView> = {}): TableView => ({
  id: o.number ?? 1,
  number: 1,
  capacity: 4,
  status: 'AVAILABLE',
  whole: null,
  sides: { A: free, B: free },
  needsRelease: false,
  heldFor: null,
  ...o,
});
const floor = (o: Partial<FloorView> = {}): FloorView => ({
  version: 1,
  whatsappMode: 'simulator',
  operatingMode: 'OPEN',
  changeRequests: [],
  businessDate: '2026-11-12',
  sharingEnabled: true,
  tables: [],
  queue: [],
  atTables: [],
  cancelled: [],
  suggestions: [],
  activity: [],
  ...o,
});

describe('tokensByStatus', () => {
  it('splits tokens at tables by their server status', () => {
    const f = floor({
      queue: [token({ number: 1 })],
      atTables: [token({ number: 2, status: 'HELD' }), token({ number: 3, status: 'ARRIVED' }), token({ number: 4, status: 'SEATED' })],
    });
    const t = tokensByStatus(f);
    expect(t.waiting.map((x) => x.number)).toEqual([1]);
    expect(t.assigned.map((x) => x.number)).toEqual([2]);
    expect(t.arrived.map((x) => x.number)).toEqual([3]);
    expect(t.seated.map((x) => x.number)).toEqual([4]);
  });
});

describe('summary', () => {
  const held: SeatView = { status: 'HELD', token: token({ number: 9, status: 'HELD' }), needsRelease: false, allocationId: 'a' };
  const seated: SeatView = { status: 'OCCUPIED', token: token({ number: 8, status: 'SEATED' }), needsRelease: false, allocationId: 'b' };
  const f = floor({
    queue: [token({ number: 1, waitingMinutes: 28, arrived: true }), token({ number: 2, waitingMinutes: 4 })],
    tables: [
      table({ number: 1 }),
      table({ number: 2, status: 'HELD', whole: held }),
      table({ number: 3, status: 'OCCUPIED', whole: seated }),
      table({ number: 4, status: 'LOCKED' }),
      table({ number: 5, status: 'HELD', whole: { ...held, needsRelease: true }, needsRelease: true }),
      table({ number: 6, status: 'INACTIVE' }),
    ],
  });
  const s = summary(f);
  it('counts waiting, longest wait and people at the entrance', () => {
    expect([s.waiting, s.longestWait, s.atEntrance]).toEqual([2, 28, 1]);
  });
  it('counts free tables against tables in use (out-of-use excluded)', () => {
    expect([s.free, s.tablesInUse]).toEqual([1, 5]);
  });
  it('builds the strip in number order with release first', () => {
    expect(s.strip.map((c) => c.kind)).toEqual(['free', 'assigned', 'seated', 'locked', 'release']);
    expect(s.stripLabel).toBe('Tables 1 to 5: 1 seated, 1 assigned, 1 free, 1 locked or on hold, 1 need release');
  });
  it('counts assigned tables like the old overview (any held seat), and lists releases', () => {
    expect(s.assignedTables).toBe(2);
    expect(s.release).toEqual([5]);
    expect(releaseText(s.release)).toBe('1 needs release · Table 5');
    expect(releaseText([5, 7])).toBe('2 need release · Tables 5, 7');
    expect(releaseText([])).toBeNull();
  });
  it('treats a shared table with an open side as seated', () => {
    expect(stripKind(table({ status: 'SHARING_PENDING', sides: { A: seated, B: { ...free, status: 'SHARING_PENDING' } } }))).toBe('seated');
  });
});

describe('suggestion text', () => {
  const f = floor({ queue: [token({ number: 52, id: 'a' }), token({ number: 56, id: 'b' })] });
  it('describes a pair on both sides', () => {
    const parties = suggestionParties(
      { kind: 'PAIR', tableId: 5, tableNumber: 5, reason: '', parties: [{ tokenId: 'a', tokenNumber: 52, placement: 'A' }, { tokenId: 'b', tokenNumber: 56, placement: 'B' }] },
      f,
    );
    expect(parties.map((p) => p.token?.number)).toEqual([52, 56]);
    expect(placementText(parties)).toBe('52 on side A · 56 on B');
    expect(seatText(5, parties)).toBe('Table 5 · A + B');
  });
  it('describes a whole table and a single side', () => {
    const whole = suggestionParties({ kind: 'SINGLE', tokenId: 'a', tokenNumber: 52, tableId: 9, tableNumber: 9, placement: 'WHOLE', reason: '' }, f);
    expect([placementText(whole), seatText(9, whole)]).toEqual(['Whole table', 'Table 9']);
    const side = suggestionParties({ kind: 'SINGLE', tokenId: 'a', tokenNumber: 52, tableId: 3, tableNumber: 3, placement: 'B', reason: '' }, f);
    expect([placementText(side), seatText(3, side)]).toEqual(['Side B', 'Table 3, side B']);
  });
});

describe('labels', () => {
  it('names the source, keeping the paper number', () => {
    expect(sourceLabel({ source: 'OFFLINE', paperRef: 'P-03' })).toBe('Paper P-03');
    expect(sourceLabel({ source: 'WHATSAPP', paperRef: null })).toBe('WhatsApp');
    expect(sourceLabel({ source: 'WALKIN', paperRef: null })).toBe('Walk-in');
  });
  it('explains a cancellation and any seats it still holds', () => {
    const c = (o: Partial<CancelledToken>): CancelledToken => ({
      id: 'c',
      number: 48,
      name: null,
      phone: '',
      partySize: 4,
      sharing: false,
      source: 'WALKIN',
      paperRef: null,
      cancelledAt: null,
      cancelReason: 'Customer left',
      cancelledBy: 'Ravi',
      stillHolds: [],
      ...o,
    });
    expect(cancelledMeta(c({ stillHolds: [{ table: 18, placement: 'WHOLE', allocationId: 'x' }] }))).toBe('customer left · still holds Table 18');
    expect(cancelledMeta(c({ cancelledBy: null }))).toBe('cancelled on WhatsApp');
  });
});
