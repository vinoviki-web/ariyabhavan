import { datesBetween, istClock, istHour, openWindows, type ReportKind } from './periods.js';

/** The raw rows a report is built from (loaded by the report service). */
export type RawData = {
  tokens: {
    id: string;
    businessDate: string;
    number: number;
    partySize: number;
    sharing: boolean;
    source: 'WHATSAPP' | 'WALKIN' | 'OFFLINE';
    status: 'WAITING' | 'HELD' | 'ARRIVED' | 'SEATED' | 'COMPLETED' | 'CANCELLED';
    queuedAt: Date;
    seatedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    cancelledBy: string | null;
    cancelReason: string | null;
  }[];
  allocations: { tokenId: string; tableId: number; placement: 'WHOLE' | 'A' | 'B'; createdAt: Date; endedAt: Date | null }[];
  tables: { id: number; number: number; capacity: number; active: boolean }[];
  audit: { actorId: string | null; action: string; details: unknown }[];
  staffNames: Map<string, string>;
  hours: { open: string; close: string };
  now: Date;
};

type Interval = [number, number];
const MIN = 60_000;
const round1 = (n: number) => Math.round(n * 10) / 10;
const pct = (part: number, whole: number) => (whole > 0 ? round1((100 * part) / whole) : 0);

/** Total length of the overlap between a set of intervals and the opening windows (after merging overlaps). */
function coveredMinutes(intervals: Interval[], windows: Interval[]) {
  const merged: Interval[] = [];
  for (const [s, e] of [...intervals].filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  let total = 0;
  for (const [s, e] of merged) for (const [ws, we] of windows) total += Math.max(0, Math.min(e, we) - Math.max(s, ws));
  return total / MIN;
}

const overlapMinutes = (a: Interval, windows: Interval[]) => coveredMinutes([a], windows);

function stats(values: number[]) {
  if (values.length === 0) return { count: 0, avg: null, median: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return {
    count: values.length,
    avg: round1(values.reduce((s, v) => s + v, 0) / values.length),
    median: round1(sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2),
    max: round1(sorted.at(-1)!),
  };
}

export const sizeGroup = (n: number) => (n <= 2 ? '1–2' : n === 3 ? '3' : n === 4 ? '4' : n <= 6 ? '5–6' : '7+');
const SIZE_GROUPS = ['1–2', '3', '4', '5–6', '7+'];

const STAFF_ACTIONS: Record<string, keyof StaffRow> = {
  TOKEN_REGISTERED: 'registered',
  TOKEN_REGISTERED_OFFLINE: 'registered',
  SUGGESTION_CONFIRMED: 'confirmed',
  TABLE_ALLOCATED: 'manual',
  SUGGESTION_REJECTED: 'skipped',
  TOKEN_SEATED: 'seated',
  TOKEN_CANCELLED: 'cancelled',
  TOKEN_MOVED: 'moved',
  TABLE_AVAILABLE: 'freed',
  TOKEN_COMPLETED: 'freed',
};
type StaffRow = {
  name: string;
  registered: number;
  confirmed: number;
  manual: number;
  skipped: number;
  seated: number;
  cancelled: number;
  moved: number;
  freed: number;
  overrides: number;
};

export const NO_SHOW_REASON = 'Customer did not come';

/**
 * Builds a report for business dates [start, end] (Q62, Q64).
 *
 * - Served: parties that were seated (whether or not they have left yet).
 * - Seat use: people × minutes seated, out of all seats × opening minutes.
 * - Table use: minutes a table had anyone seated at it, out of tables × opening minutes.
 * - Waiting: from joining the queue to being seated.
 * - Queue length: a party is waiting from joining until it is first given a table (or cancels).
 */
export function buildReport(kind: ReportKind, start: string, end: string, raw: RawData) {
  const now = raw.now.getTime();
  const dates = datesBetween(start, end);
  const windowsByDate = openWindows(dates, raw.hours, raw.now);
  const windows: Interval[] = windowsByDate.map((w) => [w.start, w.end]);
  const openMinutes = windows.reduce((s, [a, b]) => s + (b - a) / MIN, 0);

  const tokens = raw.tokens;
  const seated = tokens.filter((t) => t.seatedAt);
  const allocsByToken = new Map<string, RawData['allocations']>();
  for (const a of raw.allocations) allocsByToken.set(a.tokenId, [...(allocsByToken.get(a.tokenId) ?? []), a]);

  // When each party left (or now, if still eating).
  const leftAt = (t: RawData['tokens'][number]) => (t.completedAt?.getTime() ?? (t.status === 'SEATED' ? now : t.seatedAt!.getTime()));

  // ── Customers and tokens ──────────────────────────────────────────────────
  const byChannel = Object.fromEntries(
    (['WHATSAPP', 'WALKIN', 'OFFLINE'] as const).map((src) => {
      const s = seated.filter((t) => t.source === src);
      return [src, { parties: s.length, people: s.reduce((n, t) => n + t.partySize, 0), registered: tokens.filter((t) => t.source === src).length }];
    }),
  ) as Record<'WHATSAPP' | 'WALKIN' | 'OFFLINE', { parties: number; people: number; registered: number }>;

  const cancelled = tokens.filter((t) => t.status === 'CANCELLED');
  const reasons = new Map<string, number>();
  for (const t of cancelled) {
    const r = t.cancelledBy ? (t.cancelReason ?? 'No reason') : 'Customer cancelled on WhatsApp';
    reasons.set(r, (reasons.get(r) ?? 0) + 1);
  }

  // ── Waiting times ─────────────────────────────────────────────────────────
  const waitOf = (t: RawData['tokens'][number]) => (t.seatedAt!.getTime() - t.queuedAt.getTime()) / MIN;
  const waits = {
    overall: stats(seated.map(waitOf)),
    bySize: SIZE_GROUPS.map((g) => ({ group: g, ...stats(seated.filter((t) => sizeGroup(t.partySize) === g).map(waitOf)) })),
  };

  // ── Tables: seat use and table use ────────────────────────────────────────
  const activeTables = raw.tables.filter((t) => t.active);
  const totalSeats = activeTables.reduce((s, t) => s + t.capacity, 0);
  const seatMinutesUsed = seated.reduce((s, t) => s + t.partySize * overlapMinutes([t.seatedAt!.getTime(), leftAt(t)], windows), 0);

  const seatedIntervalsByTable = new Map<number, { tokenId: string; interval: Interval; placement: string }[]>();
  for (const t of seated) {
    for (const a of allocsByToken.get(t.id) ?? []) {
      const from = Math.max(a.createdAt.getTime(), t.seatedAt!.getTime());
      const to = Math.min(a.endedAt?.getTime() ?? leftAt(t), leftAt(t));
      if (to <= from) continue;
      const list = seatedIntervalsByTable.get(a.tableId) ?? [];
      list.push({ tokenId: t.id, interval: [from, to], placement: a.placement });
      seatedIntervalsByTable.set(a.tableId, list);
    }
  }
  const perTable = raw.tables
    .filter((t) => t.active || seatedIntervalsByTable.has(t.id))
    .map((t) => {
      const list = seatedIntervalsByTable.get(t.id) ?? [];
      const minutesInUse = coveredMinutes(list.map((x) => x.interval), windows);
      return {
        number: t.number,
        capacity: t.capacity,
        parties: new Set(list.map((x) => x.tokenId)).size,
        minutesInUse: Math.round(minutesInUse),
        usePct: pct(minutesInUse, openMinutes),
      };
    })
    .sort((a, b) => a.number - b.number);
  const tableMinutesUsed = perTable.reduce((s, t) => s + t.minutesInUse, 0);

  // ── Sharing ───────────────────────────────────────────────────────────────
  const small = tokens.filter((t) => t.partySize <= 3);
  let sharedPairs = 0;
  for (const list of seatedIntervalsByTable.values()) {
    const sides = list.filter((x) => x.placement !== 'WHOLE');
    for (let i = 0; i < sides.length; i++) {
      for (let j = i + 1; j < sides.length; j++) {
        const [a, b] = [sides[i]!, sides[j]!];
        if (a.tokenId !== b.tokenId && a.placement !== b.placement && Math.min(a.interval[1], b.interval[1]) > Math.max(a.interval[0], b.interval[0])) sharedPairs++;
      }
    }
  }
  const seatedOnSide = seated.filter((t) => (allocsByToken.get(t.id) ?? []).some((a) => a.placement !== 'WHOLE')).length;

  // ── Queue length and arrivals ─────────────────────────────────────────────
  const waitingIntervals: Interval[] = tokens.map((t) => {
    const firstAlloc = Math.min(...(allocsByToken.get(t.id) ?? []).map((a) => a.createdAt.getTime()), Infinity);
    const endWait = Number.isFinite(firstAlloc) ? firstAlloc : (t.cancelledAt?.getTime() ?? (t.status === 'WAITING' ? now : t.queuedAt.getTime()));
    return [t.queuedAt.getTime(), endWait];
  });
  const waitingAt = (ms: number) => waitingIntervals.filter(([s, e]) => s <= ms && ms < e).length;

  // Exact peak: the queue only grows when someone joins.
  let peak = { length: 0, at: null as string | null, date: null as string | null };
  for (const [s] of waitingIntervals) {
    const n = waitingAt(s);
    if (n > peak.length) peak = { length: n, at: istClock(s), date: tokens.find((t) => t.queuedAt.getTime() === s)?.businessDate ?? null };
  }

  const timeline =
    kind === 'DAY'
      ? windowsByDate.flatMap((w) => {
          const points: { time: string; waiting: number }[] = [];
          for (let ms = w.start; ms <= w.end; ms += 15 * MIN) points.push({ time: istClock(ms), waiting: waitingAt(ms) });
          return points;
        })
      : [];

  const arrivalsByHour = Array.from({ length: 24 }, (_, hour) => ({ hour, arrivals: 0 }));
  for (const t of tokens) arrivalsByHour[istHour(t.queuedAt)]!.arrivals++;

  // ── Staff activity ────────────────────────────────────────────────────────
  const staff = new Map<string, StaffRow>();
  for (const e of raw.audit) {
    if (!e.actorId) continue;
    const key = STAFF_ACTIONS[e.action];
    const overrides = Array.isArray((e.details as { warningsAcknowledged?: unknown })?.warningsAcknowledged) ? 1 : 0;
    if (!key && !overrides) continue;
    const row =
      staff.get(e.actorId) ??
      { name: raw.staffNames.get(e.actorId) ?? 'Unknown', registered: 0, confirmed: 0, manual: 0, skipped: 0, seated: 0, cancelled: 0, moved: 0, freed: 0, overrides: 0 };
    if (key) (row[key] as number)++;
    row.overrides += overrides;
    staff.set(e.actorId, row);
  }

  // ── Day by day (weeks and months) ─────────────────────────────────────────
  const daily =
    kind === 'DAY'
      ? []
      : dates.map((d) => {
          const dayTokens = tokens.filter((t) => t.businessDate === d);
          const daySeated = dayTokens.filter((t) => t.seatedAt);
          return {
            date: d,
            parties: daySeated.length,
            people: daySeated.reduce((s, t) => s + t.partySize, 0),
            cancelled: dayTokens.filter((t) => t.status === 'CANCELLED').length,
            avgWait: stats(daySeated.map(waitOf)).avg,
          };
        });

  const busiestHour = arrivalsByHour.reduce((best, h) => (h.arrivals > best.arrivals ? h : best), { hour: -1, arrivals: 0 });
  const busiestDay = daily.reduce((best, d) => (d.parties > (best?.parties ?? 0) ? d : best), null as (typeof daily)[number] | null);

  return {
    kind,
    start,
    end,
    generatedAt: raw.now.toISOString(),
    hours: raw.hours,
    customers: {
      parties: seated.length,
      people: seated.reduce((s, t) => s + t.partySize, 0),
      byChannel,
    },
    tokens: {
      registered: tokens.length,
      completed: tokens.filter((t) => t.status === 'COMPLETED').length,
      cancelled: cancelled.length,
      cancelledByCustomer: cancelled.filter((t) => !t.cancelledBy).length,
      cancelledByStaff: cancelled.filter((t) => t.cancelledBy).length,
      noShows: cancelled.filter((t) => t.cancelReason === NO_SHOW_REASON).length,
      stillActive: tokens.filter((t) => ['WAITING', 'HELD', 'ARRIVED', 'SEATED'].includes(t.status)).length,
      cancelReasons: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
    },
    waits,
    tables: {
      openMinutes: Math.round(openMinutes),
      activeTables: activeTables.length,
      seats: totalSeats,
      seatUsePct: pct(seatMinutesUsed, totalSeats * openMinutes),
      tableUsePct: pct(tableMinutesUsed, activeTables.length * openMinutes),
      perTable,
    },
    sharing: {
      smallGroups: small.length,
      agreed: small.filter((t) => t.sharing).length,
      agreedPct: pct(small.filter((t) => t.sharing).length, small.length),
      seatedOnSide,
      extraParties: sharedPairs,
    },
    queue: { peakLength: peak.length, peakAt: peak.at, peakDate: peak.date, timeline },
    arrivalsByHour: arrivalsByHour.filter((h) => h.arrivals > 0 || (h.hour >= 6 && h.hour <= 23)),
    staff: [...staff.values()].sort((a, b) => a.name.localeCompare(b.name)),
    daily,
    busiest: {
      hour: busiestHour.hour >= 0 ? busiestHour : null,
      day: busiestDay && busiestDay.parties > 0 ? { date: busiestDay.date, parties: busiestDay.parties } : null,
    },
  };
}

export type Report = ReturnType<typeof buildReport>;

/** The headline numbers compared between two periods. */
export function headline(r: Report) {
  return {
    parties: r.customers.parties,
    people: r.customers.people,
    cancelled: r.tokens.cancelled,
    avgWait: r.waits.overall.avg,
    seatUsePct: r.tables.seatUsePct,
  };
}
