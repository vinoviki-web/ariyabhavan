import { describe, expect, it } from 'vitest';
import { DEFAULT_SIM, simulateEvening } from './simulation.js';

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);

describe('simulated busy evenings', () => {
  for (const [label, arrivalsPerMinute] of [['busy', 0.6], ['overloaded', 0.9]] as const) {
    describe(label, () => {
      for (const seed of SEEDS) {
        it(`evening #${seed}: rules hold at every step and everyone is served`, () => {
          const r = simulateEvening({ ...DEFAULT_SIM, arrivalsPerMinute, seed });
          expect(r.violations).toEqual([]);
          expect(r.unserved).toEqual([]);
          expect(r.parties).toBeGreaterThan(100);
          expect(r.seated + r.cancelled).toBe(r.parties);
        });
      }
    });
  }

  it('groups of 5–6 are not starved by smaller groups', () => {
    for (const seed of SEEDS) {
      const r = simulateEvening({ ...DEFAULT_SIM, arrivalsPerMinute: 0.9, seed });
      const all = Object.entries(r.waits).filter(([k]) => !k.startsWith('7+')).flatMap(([, w]) => w);
      const big = r.waits['5–6'] ?? [];
      const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
      // A 5–6 group waits longer on average (only 10 tables fit them), but not wildly longer.
      expect(avg(big)).toBeLessThan(avg(all) * 3);
    }
  });

  it('replays exactly with the same seed', () => {
    const a = simulateEvening({ ...DEFAULT_SIM, seed: 7 });
    const b = simulateEvening({ ...DEFAULT_SIM, seed: 7 });
    expect(a).toEqual(b);
  });
});
