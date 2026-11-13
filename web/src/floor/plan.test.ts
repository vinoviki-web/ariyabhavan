import { describe, expect, it } from 'vitest';
import type { FloorView, SeatView, TableView, TokenView } from '../api';
import { planTable, planZones } from './plan';

const free: SeatView = { status: 'FREE', token: null, needsRelease: false, allocationId: null };
const tok = (number: number, status: TokenView['status'] = 'SEATED'): TokenView => ({
  id: `t${number}`,
  number,
  name: null,
  phone: '',
  partySize: 2,
  sharing: true,
  source: 'WALKIN',
  status,
  position: null,
  waitingMinutes: null,
  arrived: false,
  paperRef: null,
});
const seat = (status: SeatView['status'], t: TokenView | null, needsRelease = false): SeatView => ({ status, token: t, needsRelease, allocationId: 'x' });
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

describe('planTable', () => {
  it('draws a free table with A and B, and a NEXT tag when suggested', () => {
    const p = planTable(table({ number: 5 }), [52, 56]);
    expect(p.halves).toEqual([
      { kind: 'free', text: 'A' },
      { kind: 'free', text: 'B' },
    ]);
    expect([p.next, p.caption, p.tone]).toEqual([true, 'Next #52+56', 'next']);
    expect(p.aria).toBe('Table 5, 4 seats, free, suggested for tokens 52 and 56');
  });
  it('draws a whole-table party, assigned or arrived', () => {
    expect(planTable(table({ number: 7, status: 'HELD', whole: seat('HELD', tok(49, 'HELD')) }), undefined)).toMatchObject({
      halves: [{ kind: 'held', text: '#49' }],
      caption: 'Assigned',
      chairsA: 'held',
    });
    expect(planTable(table({ number: 12, status: 'HELD', whole: seat('HELD', tok(50, 'ARRIVED')) }), undefined).halves[0]).toEqual({ kind: 'arrived', text: '#50' });
  });
  it('draws two groups sharing, and one side assigned with the other open', () => {
    const shared = planTable(table({ number: 2, status: 'SHARED', sides: { A: seat('OCCUPIED', tok(44)), B: seat('OCCUPIED', tok(45)) } }), undefined);
    expect(shared.halves.map((h) => h.text)).toEqual(['A #44', 'B #45']);
    expect(shared.caption).toBe('Shared');
    const half = planTable(table({ number: 3, status: 'SHARING_PENDING', sides: { A: seat('HELD', tok(51, 'HELD')), B: seat('SHARING_PENDING', null) } }), undefined);
    expect(half.halves).toEqual([
      { kind: 'held', text: 'A #51' },
      { kind: 'open', text: 'B open' },
    ]);
    expect([half.caption, half.chairsA, half.chairsB]).toEqual(['A assigned', 'held', 'empty']);
  });
  it('draws locked, big-group hold, release, and occupied without a token', () => {
    expect(planTable(table({ status: 'LOCKED' }), undefined)).toMatchObject({ halves: [{ kind: 'locked', text: 'Locked' }], caption: 'Locked', chairsA: 'muted' });
    expect(planTable(table({ status: 'RESERVED', heldFor: tok(57, 'WAITING') }), undefined)).toMatchObject({ halves: [{ kind: 'big', text: 'Big #57' }], caption: 'Big group' });
    expect(planTable(table({ status: 'HELD', whole: seat('HELD', tok(48, 'CANCELLED'), true), needsRelease: true }), undefined)).toMatchObject({
      halves: [{ kind: 'release', text: 'Release' }],
      caption: 'Release',
      tone: 'alert',
    });
    expect(planTable(table({ status: 'OCCUPIED' }), undefined)).toMatchObject({ halves: [{ kind: 'seated', text: 'In use' }], caption: 'No token' });
  });
});

describe('planZones', () => {
  it('groups by capacity and labels the ranges from the real table numbers', () => {
    const floor = {
      tables: [table({ number: 2 }), table({ number: 1 }), table({ number: 11, capacity: 6 }), table({ number: 14, capacity: 6 })],
      suggestions: [],
    } as unknown as FloorView;
    const z = planZones(floor);
    expect(z.map((x) => [x.label, x.range, x.tables.map((t) => t.number)])).toEqual([
      ['4-seaters', 'Tables 1–2 · 2 per side', [1, 2]],
      ['6-seaters', 'Tables 11–14 · 3 per side', [11, 14]],
    ]);
  });
});
