import { describe, expect, it } from 'vitest';
import type { CancelledToken, FloorView, SeatView, TableView, TokenView } from '../api';
import { applyFilter, cancelText, filterCounts, matchesQuery, ordinal, partyText, queueText, seatChoices } from './logic';

const tok = (o: Partial<TokenView> = {}): TokenView => ({
  id: `t${o.number ?? 1}`,
  number: 1,
  name: null,
  phone: '+91 90000 00054',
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
const free: SeatView = { status: 'FREE', token: null, needsRelease: false, allocationId: null };
const table = (o: Partial<TableView>): TableView => ({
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

describe('filters', () => {
  const list = [
    tok({ number: 1, arrived: true, sharing: true, source: 'WHATSAPP' }),
    tok({ number: 2, partySize: 4 }),
    tok({ number: 3, partySize: 9, source: 'OFFLINE', paperRef: 'P-03' }),
    tok({ number: 4, partySize: 3 }),
  ];
  it('counts each chip', () => {
    expect(filterCounts(list)).toEqual({ all: 4, here: 1, share: 1, own: 1, big: 1, WHATSAPP: 1, WALKIN: 2, OFFLINE: 1 });
  });
  it('keeps the server order when filtering', () => {
    expect(applyFilter(list, 'WALKIN').map((t) => t.number)).toEqual([2, 4]);
  });
});

describe('search', () => {
  const t = tok({ number: 54, name: 'Meena S', paperRef: 'P-07' });
  it('finds by token number, mobile, paper number or name', () => {
    expect(matchesQuery(t, '54')).toBe(true);
    expect(matchesQuery(t, '#54')).toBe(true);
    expect(matchesQuery(t, '5')).toBe(false);
    expect(matchesQuery(t, '00054')).toBe(true);
    expect(matchesQuery(t, 'p-07')).toBe(true);
    expect(matchesQuery(t, 'meena')).toBe(true);
    expect(matchesQuery(t, 'ravi')).toBe(false);
    expect(matchesQuery(t, '  ')).toBe(true);
  });
});

describe('texts', () => {
  it('describes the party and queue place', () => {
    expect(partyText({ partySize: 3, sharing: false })).toBe('3 people · wants own table');
    expect(partyText({ partySize: 2, sharing: true })).toBe('2 people · agrees to share');
    expect(partyText({ partySize: 9, sharing: false })).toBe('9 people · needs joined tables');
    expect(partyText({ partySize: 5, sharing: false })).toBe('5 people');
    expect(queueText(tok({ position: 3, waitingMinutes: 21, arrived: true }))).toBe('3rd · 21 min · at the entrance');
    expect([ordinal(1), ordinal(2), ordinal(11), ordinal(22), ordinal(13)]).toEqual(['1st', '2nd', '11th', '22nd', '13th']);
  });
  it('explains a cancellation', () => {
    const c: CancelledToken = {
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
      stillHolds: [{ table: 18, placement: 'WHOLE', allocationId: 'a' }],
    };
    expect(cancelText(c)).toBe('Cancelled by Ravi · Customer left. The token still holds Table 18 until someone releases it.');
    expect(cancelText({ ...c, cancelledBy: null, stillHolds: [] })).toBe('Cancelled on WhatsApp by the customer. No table was held.');
  });
});

describe('seatChoices', () => {
  it('uses the same seats as the old picker, shaped as cards', () => {
    const floor = {
      tables: [
        table({ number: 5 }),
        table({ number: 3, status: 'SHARING_PENDING', sides: { A: { ...free, status: 'OCCUPIED' }, B: { ...free, status: 'SHARING_PENDING' } } }),
        table({ number: 10, status: 'LOCKED' }),
      ],
      suggestions: [],
    } as unknown as FloorView;
    const choices = seatChoices(floor, { id: 'x', partySize: 2, sharing: true });
    expect(choices.map((c) => [c.title, c.sub])).toEqual([
      ['Table 5', '4 seats · whole table'],
      ['Table 5, side A', '2 seats'],
      ['Table 5, side B', '2 seats'],
      ['Table 3, side B', 'Next to a sharer'],
    ]);
  });
});
