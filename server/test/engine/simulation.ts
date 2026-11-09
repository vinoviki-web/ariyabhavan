import { applyAllocation, suggest, validateAllocation, type Suggestion } from '../../src/engine/allocate.js';
import { isUsable } from '../../src/engine/floor.js';
import { checkInvariants } from '../../src/engine/invariants.js';
import { cancelToken, markArrived, markTableAvailable, seat } from '../../src/engine/lifecycle.js';
import { waitingQueue } from '../../src/engine/queue.js';
import type { Allocation, FloorState, Placement, QueueToken } from '../../src/engine/types.js';
import { floor } from './builder.js';

/** Small seeded random generator so every simulated evening can be replayed exactly. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type SimConfig = {
  seed: number;
  /** Minutes during which new parties arrive; afterwards the queue is drained. */
  minutes: number;
  /** Average new parties per minute. */
  arrivalsPerMinute: number;
  /** Share of 1–3 person parties who agree to share. */
  shareRate: number;
  /** Chance that staff reject a suggestion. */
  rejectRate: number;
  /** Chance that a called party never comes (staff cancel after 10 minutes). */
  noShowRate: number;
  /** Per-minute chance that a waiting party cancels on WhatsApp. */
  cancelRate: number;
  /** Engine option: keep empty 6-seaters for waiting groups of 5–6. */
  reserveSixes?: boolean;
};

export const DEFAULT_SIM: Omit<SimConfig, 'seed'> = {
  minutes: 240,
  arrivalsPerMinute: 0.6,
  shareRate: 0.5,
  rejectRate: 0.05,
  noShowRate: 0.05,
  cancelRate: 0.003,
};

// Rough party mix for a busy South Indian restaurant: an assumption to replace with real counts.
const SIZE_MIX: [size: number, weight: number][] = [
  [1, 10], [2, 33], [3, 15], [4, 22], [5, 8], [6, 7], [7, 2], [8, 2], [10, 1],
];

export type SimResult = {
  parties: number;
  seated: number;
  cancelled: number;
  /** Minutes from joining to being seated, per kind of party. */
  waits: Record<string, number[]>;
  /** Average share of the 100 seats in use while parties were still arriving. */
  seatOccupancy: number;
  sharedSeatings: number;
  peakQueue: number;
  violations: string[];
  /** Parties of 6 or fewer still not seated when the simulation ended. */
  unserved: number[];
};

export const segmentOf = (t: Pick<QueueToken, 'partySize' | 'sharing'>) =>
  t.partySize >= 7 ? '7+ (staff seat)' :
  t.partySize >= 5 ? '5–6' :
  t.partySize === 4 ? '4' :
  t.partySize === 3 ? (t.sharing ? '3, sharing' : '3, not sharing') :
  t.sharing ? '1–2, sharing' : '1–2, not sharing';

export function simulateEvening(config: SimConfig): SimResult {
  const rand = rng(config.seed);
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const pickSize = () => {
    const total = SIZE_MIX.reduce((s, [, w]) => s + w, 0);
    let r = rand() * total;
    for (const [size, w] of SIZE_MIX) if ((r -= w) < 0) return size;
    return 2;
  };

  let state: FloorState = floor().build();
  const meta = new Map<string, { heldAt?: number; arriveAt?: number; noShow?: boolean; seatedAt?: number; eatUntil?: number }>();
  let rejected: { tokenId: string; tableId: number }[] = [];
  const violations: string[] = [];
  const waits: Record<string, number[]> = {};
  let nextNumber = 1;
  let occupancySum = 0;
  let sharedSeatings = 0;
  let peakQueue = 0;

  const check = (minute: number, step: string) => {
    for (const p of checkInvariants(state)) violations.push(`minute ${minute}, ${step}: ${p}`);
  };
  const must = <T extends { ok: boolean }>(r: T, what: string) => {
    if (!r.ok) throw new Error(`${what}: ${(r as unknown as { error: string }).error}`);
    return (r as unknown as { state: FloorState }).state;
  };

  for (let m = 0; m < 2000; m++) {
    const arriving = m < config.minutes;
    const active = state.tokens.some((t) => ['WAITING', 'HELD', 'ARRIVED', 'SEATED'].includes(t.status));
    if (!arriving && !active) break;
    let floorChanged = false;

    // 1. New parties join.
    if (arriving) {
      let n = rand() < config.arrivalsPerMinute ? 1 : 0;
      if (rand() < config.arrivalsPerMinute * 0.3) n++;
      for (let i = 0; i < n; i++) {
        const size = pickSize();
        const number = nextNumber++;
        state.tokens.push({
          id: `s${number}`,
          number,
          partySize: size,
          sharing: size <= 3 && rand() < config.shareRate,
          status: 'WAITING',
          queuedAt: m * 60_000 + i,
          arrivedAt: null,
        });
        meta.set(`s${number}`, {});
      }
    }

    // 2. Some waiting customers give up and cancel on WhatsApp.
    for (const t of waitingQueue(state.tokens)) {
      if (rand() < config.cancelRate) state = must(cancelToken(state, t.id, m * 60_000, { releaseTable: false }), 'cancel');
    }

    // 3. Parties who finished eating leave; staff mark the table AVAILABLE once everyone has gone (Q27).
    for (const table of state.tables) {
      const here = state.allocations.filter((a) => a.tableId === table.id);
      if (here.length === 0) continue;
      const tokens = here.map((a) => state.tokens.find((t) => t.id === a.tokenId)!);
      const allDone = tokens.every((t) => t.status === 'SEATED' && (meta.get(t.id)?.eatUntil ?? Infinity) <= m);
      if (allDone) {
        state = must(markTableAvailable(state, table.id, m * 60_000), 'free table');
        floorChanged = true;
      }
    }

    // 4. Called parties arrive and sit down, or never come and are cancelled by staff.
    for (const t of state.tokens.filter((x) => x.status === 'HELD')) {
      const info = meta.get(t.id)!;
      if (info.noShow) {
        if (m - info.heldAt! >= 10) {
          state = must(cancelToken(state, t.id, m * 60_000, { releaseTable: true }), 'no-show');
          floorChanged = true;
        }
      } else if (m >= info.arriveAt!) {
        state = must(markArrived(state, t.id, m * 60_000), 'arrive');
        state = must(seat(state, t.id, m * 60_000), 'seat');
        const meal = between(30, 60);
        meta.set(t.id, { ...info, seatedAt: m, eatUntil: m + meal });
        (waits[segmentOf(t)] ??= []).push(m - Math.floor(t.queuedAt / 60_000));
      }
    }
    check(m, 'after arrivals and departures');

    // 5. Staff go through the suggestions: confirm most, reject a few.
    if (floorChanged) rejected = []; // rule 7: rejections last until the floor changes
    const suggestions = suggest(state, { rejected, reserveSixesForBigGroups: config.reserveSixes ?? true });
    checkFifo(state, suggestions, rejected, m, violations);
    for (const s of suggestions) {
      const parties = s.kind === 'PAIR'
        ? s.parties.map((p) => ({ tokenId: p.tokenId, placement: p.placement as Placement }))
        : [{ tokenId: s.tokenId, placement: s.placement }];
      if (rand() < config.rejectRate) {
        for (const p of parties) rejected.push({ tokenId: p.tokenId, tableId: s.tableId });
        continue;
      }
      for (const p of parties) {
        const v = validateAllocation(state, p.tokenId, [{ tableId: s.tableId, placement: p.placement }]);
        if (!v.ok) {
          violations.push(`minute ${m}: suggestion failed validation: ${v.errors.join('; ')}`);
          continue;
        }
        state = applyAllocation(state, [{ id: `a-${p.tokenId}`, tokenId: p.tokenId, tableId: s.tableId, placement: p.placement }]);
        meta.set(p.tokenId, { heldAt: m, arriveAt: m + between(1, 5), noShow: rand() < config.noShowRate });
      }
      if (s.kind === 'PAIR' || s.placement !== 'WHOLE') sharedSeatings += parties.length;
      floorChanged = true;
    }

    // 6. Staff join two empty tables for a waiting group of 7+, when they can.
    for (const t of waitingQueue(state.tokens).filter((x) => x.partySize > 6)) {
      const empty = state.tables
        .filter((tb) => isUsable(tb) && !state.allocations.some((a) => a.tableId === tb.id))
        .sort((a, b) => b.capacity - a.capacity);
      const pair = empty.slice(0, 2);
      if (pair.length < 2 || pair[0]!.capacity + pair[1]!.capacity < t.partySize) continue;
      const placements = pair.map((tb) => ({ tableId: tb.id, placement: 'WHOLE' as const }));
      const v = validateAllocation(state, t.id, placements);
      if (!v.ok) {
        violations.push(`minute ${m}: joined tables refused: ${v.errors.join('; ')}`);
        continue;
      }
      const allocs: Allocation[] = placements.map((p, i) => ({ id: `a-${t.id}-${i}`, tokenId: t.id, ...p }));
      state = applyAllocation(state, allocs);
      meta.set(t.id, { heldAt: m, arriveAt: m + between(1, 5), noShow: false });
    }
    check(m, 'after allocations');

    peakQueue = Math.max(peakQueue, waitingQueue(state.tokens).length);
    if (arriving) {
      const seatedPeople = state.tokens.filter((t) => t.status === 'SEATED').reduce((s, t) => s + t.partySize, 0);
      occupancySum += Math.min(seatedPeople, 100) / 100;
    }
  }

  return {
    parties: state.tokens.length,
    seated: state.tokens.filter((t) => t.status === 'SEATED' || t.status === 'COMPLETED').length,
    cancelled: state.tokens.filter((t) => t.status === 'CANCELLED').length,
    waits,
    seatOccupancy: occupancySum / config.minutes,
    sharedSeatings,
    peakQueue,
    violations,
    unserved: state.tokens
      .filter((t) => t.partySize <= 6 && ['WAITING', 'HELD', 'ARRIVED'].includes(t.status))
      .map((t) => t.number),
  };
}

/**
 * Queue-order check: a younger party may be suggested ahead of an older one only
 * if the older one has different needs (size or sharing) or was rejected for that
 * table. Two parties with identical needs are always served in order.
 */
function checkFifo(
  state: FloorState,
  suggestions: Suggestion[],
  rejected: { tokenId: string; tableId: number }[],
  minute: number,
  violations: string[],
) {
  const placed = new Set(suggestions.flatMap((s) => (s.kind === 'PAIR' ? s.parties.map((p) => p.tokenId) : [s.tokenId])));
  const queue = waitingQueue(state.tokens);
  for (const s of suggestions) {
    const ids = s.kind === 'PAIR' ? s.parties.map((p) => p.tokenId) : [s.tokenId];
    for (const id of ids) {
      const t = queue.find((x) => x.id === id)!;
      const skipped = queue.find(
        (u) =>
          u.queuedAt < t.queuedAt &&
          !placed.has(u.id) &&
          u.partySize === t.partySize &&
          u.sharing === t.sharing &&
          !rejected.some((r) => r.tokenId === u.id && r.tableId === s.tableId),
      );
      if (skipped) {
        violations.push(`minute ${minute}: token ${t.number} suggested before identical older token ${skipped.number}`);
      }
    }
  }
}
