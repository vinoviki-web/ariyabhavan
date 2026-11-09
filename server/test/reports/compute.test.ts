import { describe, expect, it } from 'vitest';
import { buildReport, type RawData } from '../../src/reports/compute.js';
import { addDays, istStart, periodOf, previousPeriod } from '../../src/reports/periods.js';

const DAY = '2026-11-02'; // a Monday
const at = (hhmm: string, date = DAY) => new Date(istStart(date).getTime() + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))) * 60_000);

type T = RawData['tokens'][number];
const token = (t: Partial<T> & Pick<T, 'id' | 'partySize' | 'queuedAt'>): T => ({
  businessDate: DAY,
  number: Number(t.id.slice(1)),
  sharing: false,
  source: 'WALKIN',
  status: 'COMPLETED',
  seatedAt: null,
  completedAt: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  ...t,
});

/**
 * A known day, open 10:00–14:00, with table 1 (4 seats) and table 2 (6 seats):
 * - t1: 2 people, sharing, walk-in. Joined 10:00, held 10:20, seated 10:30 on table 2 side A, left 11:30.
 * - t2: 3 people, sharing, WhatsApp. Joined 10:10, held 10:35, seated 10:40 on table 2 side B, left 11:10.
 * - t3: 4 people, walk-in. Joined 10:15, held 10:50, seated 11:00 on table 1, left 12:00.
 * - t4: 2 people, WhatsApp. Joined 10:20, cancelled on WhatsApp 10:45.
 * - t5: 6 people, walk-in. Joined 13:00, held 13:30 on table 2, no-show, cancelled by staff 13:45.
 */
function knownDay(): RawData {
  return {
    tokens: [
      token({ id: 't1', partySize: 2, sharing: true, queuedAt: at('10:00'), seatedAt: at('10:30'), completedAt: at('11:30') }),
      token({ id: 't2', partySize: 3, sharing: true, source: 'WHATSAPP', queuedAt: at('10:10'), seatedAt: at('10:40'), completedAt: at('11:10') }),
      token({ id: 't3', partySize: 4, queuedAt: at('10:15'), seatedAt: at('11:00'), completedAt: at('12:00') }),
      token({ id: 't4', partySize: 2, source: 'WHATSAPP', status: 'CANCELLED', queuedAt: at('10:20'), cancelledAt: at('10:45') }),
      token({ id: 't5', partySize: 6, status: 'CANCELLED', queuedAt: at('13:00'), cancelledAt: at('13:45'), cancelledBy: 'staff-2', cancelReason: 'Customer did not come' }),
    ],
    allocations: [
      { tokenId: 't1', tableId: 2, placement: 'A', createdAt: at('10:20'), endedAt: at('11:30') },
      { tokenId: 't2', tableId: 2, placement: 'B', createdAt: at('10:35'), endedAt: at('11:10') },
      { tokenId: 't3', tableId: 1, placement: 'WHOLE', createdAt: at('10:50'), endedAt: at('12:00') },
      { tokenId: 't5', tableId: 2, placement: 'WHOLE', createdAt: at('13:30'), endedAt: at('13:45') },
    ],
    tables: [
      { id: 1, number: 1, capacity: 4, active: true },
      { id: 2, number: 2, capacity: 6, active: true },
    ],
    audit: [
      { actorId: 'staff-1', action: 'TOKEN_REGISTERED', details: null },
      { actorId: 'staff-1', action: 'TOKEN_REGISTERED', details: null },
      { actorId: 'staff-1', action: 'TABLE_ALLOCATED', details: { warningsAcknowledged: ['skipped token 1'] } },
      { actorId: 'staff-1', action: 'TOKEN_SEATED', details: null },
      { actorId: 'staff-2', action: 'SUGGESTION_CONFIRMED', details: null },
      { actorId: 'staff-2', action: 'SUGGESTION_CONFIRMED', details: null },
      { actorId: 'staff-2', action: 'TOKEN_CANCELLED', details: null },
      { actorId: null, action: 'TOKEN_REGISTERED_WHATSAPP', details: null },
      { actorId: 'staff-1', action: 'LOGIN', details: null },
    ],
    staffNames: new Map([
      ['staff-1', 'Ravi'],
      ['staff-2', 'Meena'],
    ]),
    hours: { open: '10:00', close: '14:00' },
    now: at('09:00', addDays(DAY, 1)),
  };
}

describe('daily report on a known day', () => {
  const r = buildReport('DAY', DAY, DAY, knownDay());

  it('customers served, by channel', () => {
    expect(r.customers).toMatchObject({ parties: 3, people: 9 });
    expect(r.customers.byChannel.WALKIN).toEqual({ parties: 2, people: 6, registered: 3 });
    expect(r.customers.byChannel.WHATSAPP).toEqual({ parties: 1, people: 3, registered: 2 });
  });

  it('completed, cancelled (customer vs staff), no-shows and reasons', () => {
    expect(r.tokens).toMatchObject({ registered: 5, completed: 3, cancelled: 2, cancelledByCustomer: 1, cancelledByStaff: 1, noShows: 1, stillActive: 0 });
    expect(r.tokens.cancelReasons).toEqual([
      { reason: 'Customer cancelled on WhatsApp', count: 1 },
      { reason: 'Customer did not come', count: 1 },
    ]);
  });

  it('waiting times, overall and by party size', () => {
    expect(r.waits.overall).toEqual({ count: 3, avg: 35, median: 30, max: 45 });
    expect(r.waits.bySize.find((w) => w.group === '4')).toMatchObject({ count: 1, avg: 45 });
    expect(r.waits.bySize.find((w) => w.group === '5–6')).toMatchObject({ count: 0, avg: null });
  });

  it('seat use = people x minutes out of 10 seats x 240 minutes', () => {
    // (2x60 + 3x30 + 4x60) = 450 seat-minutes of 2400
    expect(r.tables.seatUsePct).toBe(18.8);
  });

  it('table use counts overlapping parties at one table only once', () => {
    // Table 2: 10:30–11:30 (the two sharing groups overlap); table 1: 11:00–12:00. 120 of 480 minutes.
    expect(r.tables.tableUsePct).toBe(25);
    expect(r.tables.perTable).toEqual([
      { number: 1, capacity: 4, parties: 1, minutesInUse: 60, usePct: 25 },
      { number: 2, capacity: 6, parties: 2, minutesInUse: 60, usePct: 25 },
    ]);
  });

  it('sharing: who agreed, who sat on a side, and the extra party seated', () => {
    expect(r.sharing).toEqual({ smallGroups: 3, agreed: 2, agreedPct: 66.7, seatedOnSide: 2, extraParties: 1 });
  });

  it('peak queue and the 15-minute queue timeline', () => {
    expect(r.queue).toMatchObject({ peakLength: 3, peakAt: '10:15' });
    const at15 = Object.fromEntries(r.queue.timeline.map((p) => [p.time, p.waiting]));
    expect(at15).toMatchObject({ '10:00': 1, '10:15': 3, '10:30': 3, '10:45': 1, '11:00': 0, '13:00': 1, '13:30': 0, '14:00': 0 });
  });

  it('arrivals by hour and the busiest hour', () => {
    expect(r.arrivalsByHour.find((h) => h.hour === 10)!.arrivals).toBe(4);
    expect(r.arrivalsByHour.find((h) => h.hour === 13)!.arrivals).toBe(1);
    expect(r.busiest.hour).toEqual({ hour: 10, arrivals: 4 });
  });

  it('staff activity counts per person; customer actions and logins are not staff work', () => {
    expect(r.staff).toEqual([
      { name: 'Meena', registered: 0, confirmed: 2, manual: 0, skipped: 0, seated: 0, cancelled: 1, moved: 0, freed: 0, overrides: 0 },
      { name: 'Ravi', registered: 2, confirmed: 0, manual: 1, skipped: 0, seated: 1, cancelled: 0, moved: 0, freed: 0, overrides: 1 },
    ]);
  });
});

describe('a day still in progress', () => {
  it('counts a seated party up to now, and the elapsed opening time only', () => {
    const raw = knownDay();
    raw.now = at('11:00');
    raw.tokens[0] = { ...raw.tokens[0]!, status: 'SEATED', completedAt: null };
    raw.allocations[0] = { ...raw.allocations[0]!, endedAt: null };
    const r = buildReport('DAY', DAY, DAY, raw);
    expect(r.tables.openMinutes).toBe(60); // 10:00–11:00 so far
    expect(r.tokens.stillActive).toBe(1);
  });
});

describe('weekly report', () => {
  it('adds a day-by-day table and the busiest day', () => {
    const raw = knownDay();
    const tue = addDays(DAY, 1);
    raw.tokens.push(token({ id: 't9', businessDate: tue, partySize: 4, queuedAt: at('10:00', tue), seatedAt: at('10:10', tue), completedAt: at('11:00', tue) }));
    raw.now = at('09:00', addDays(DAY, 8));
    const r = buildReport('WEEK', DAY, addDays(DAY, 6), raw);
    expect(r.daily).toHaveLength(7);
    expect(r.daily[0]).toMatchObject({ date: DAY, parties: 3, people: 9, cancelled: 2, avgWait: 35 });
    expect(r.daily[1]).toMatchObject({ date: tue, parties: 1, avgWait: 10 });
    expect(r.busiest.day).toEqual({ date: DAY, parties: 3 });
    expect(r.customers.parties).toBe(4);
  });
});

describe('periods', () => {
  it('weeks run Monday to Sunday', () => {
    expect(periodOf('WEEK', '2026-11-08')).toEqual({ start: '2026-11-02', end: '2026-11-08' });
    expect(periodOf('WEEK', '2026-11-02')).toEqual({ start: '2026-11-02', end: '2026-11-08' });
    expect(previousPeriod('WEEK', '2026-11-02')).toEqual({ start: '2026-10-26', end: '2026-11-01' });
  });

  it('months, including February and year ends', () => {
    expect(periodOf('MONTH', '2027-02-15')).toEqual({ start: '2027-02-01', end: '2027-02-28' });
    expect(periodOf('MONTH', '2028-02-03')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(previousPeriod('MONTH', '2027-01-01')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });
});
