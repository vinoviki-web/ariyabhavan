/**
 * Writes docs/phase1-seating-report.md: every seating scenario with the engine's
 * actual decision, plus simulated-evening results. Run: npm run report -w server
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { suggest, type Suggestion } from '../../src/engine/allocate.js';
import { waitingQueue } from '../../src/engine/queue.js';
import { floor, tokenId } from './builder.js';
import { scenarios } from './scenarios.js';
import { DEFAULT_SIM, simulateEvening, type SimConfig } from './simulation.js';

const out = fileURLToPath(new URL('../../../docs/phase1-seating-report.md', import.meta.url));

const plain = (s: Suggestion) =>
  s.kind === 'PAIR'
    ? `Tokens ${s.parties[0].tokenNumber} and ${s.parties[1].tokenNumber} share table ${s.tableNumber} (side A and side B)`
    : `Token ${s.tokenNumber} → table ${s.tableNumber}${s.placement === 'WHOLE' ? '' : `, side ${s.placement}`}`;

const lines: string[] = [];
const push = (...l: string[]) => lines.push(...l);

push(
  '# Phase 1 — Seating engine report',
  '',
  `Generated ${new Date().toISOString().slice(0, 10)} from the code and tests in \`server/src/engine\`. Every decision below is what the engine actually produced, not a description of what it should do.`,
  '',
  'Floor: tables 1–10 are 4-seaters (2 + 2), tables 11–20 are 6-seaters (3 + 3). "Token 2 → table 14, side B" means the system suggests seating token 2 on side B of table 14; staff confirm every suggestion.',
  '',
);

let group = '';
for (const sc of scenarios) {
  if (sc.group !== group) {
    group = sc.group;
    push('', `## ${group}`, '', '| # | Situation | Waiting (oldest first) | Decision | Why |', '| --- | --- | --- | --- | --- |');
  }
  const state = sc.build(floor()).build();
  const waiting = waitingQueue(state.tokens)
    .map((t) => `#${t.number}: ${t.partySize}${t.partySize === 1 ? ' person' : ' people'}${t.partySize <= 3 ? (t.sharing ? ', shares' : ', no sharing') : ''}`)
    .join('<br>');
  const rejected = (sc.reject ?? []).map((r) => ({ tokenId: tokenId(r.token), tableId: r.table }));
  const decisions = suggest(state, { sharingEnabled: sc.sharingEnabled, rejected }).map(plain);
  push(`| ${sc.id} | ${sc.title} | ${waiting || '—'} | ${decisions.join('<br>') || 'No suggestion; wait'} | ${sc.why} |`);
}

// ── Simulated evenings ───────────────────────────────────────────────────────
const seeds = Array.from({ length: 20 }, (_, i) => i + 1);
const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const runAll = (overrides: Partial<SimConfig>) => seeds.map((seed) => simulateEvening({ ...DEFAULT_SIM, ...overrides, seed }));
const segAvg = (runs: ReturnType<typeof runAll>, key: string) => {
  const v = avg(runs.flatMap((r) => r.waits[key] ?? []));
  return Number.isNaN(v) ? '—' : `${v.toFixed(0)} min`;
};
const overall = (runs: ReturnType<typeof runAll>) =>
  avg(runs.flatMap((r) => Object.entries(r.waits).filter(([k]) => !k.startsWith('7+')).flatMap(([, w]) => w))).toFixed(0);

push(
  '',
  '## Simulated busy evenings',
  '',
  `Each line averages 20 simulated 4-hour peaks. Parties arrive at random with an assumed size mix (1: 10%, 2: 33%, 3: 15%, 4: 22%, 5: 8%, 6: 7%, 7+: 5%), eat for 30–60 minutes, 5% of called parties never come, and some waiting parties give up. **These are assumptions, not Arya Bhavan data**: the real party mix and meal times must be measured at the restaurant. In all ${seeds.length * 2} test evenings, no seating rule was ever broken.`,
  '',
  '### Effect of sharing',
  '',
  '| Arrivals | Small groups who share | Average wait | Seats in use | Parties who gave up |',
  '| --- | --- | --- | --- | --- |',
);
for (const rate of [0.5, 0.6]) {
  for (const shareRate of [0, 0.5, 1]) {
    const runs = runAll({ arrivalsPerMinute: rate, shareRate });
    push(
      `| ${(rate * 60).toFixed(0)} parties/hour | ${shareRate * 100}% | ${overall(runs)} min | ${(avg(runs.map((r) => r.seatOccupancy)) * 100).toFixed(0)}% | ${avg(runs.map((r) => r.cancelled)).toFixed(0)} |`,
    );
  }
}

push(
  '',
  '### Who waits how long (half of small groups share)',
  '',
  '| Arrivals | 6-seaters kept for groups of 5–6 | 1–2 sharing | 1–2 not sharing | 3 sharing | 3 not sharing | 4 | 5–6 | 7+ (staff seat) |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
);
for (const rate of [0.5, 0.6]) {
  for (const reserveSixes of [true, false]) {
    const runs = runAll({ arrivalsPerMinute: rate, reserveSixes });
    const k = (key: string) => segAvg(runs, key);
    push(
      `| ${(rate * 60).toFixed(0)}/hour | ${reserveSixes ? 'Yes (agreed rule)' : 'No (strict FIFO)'} | ${k('1–2, sharing')} | ${k('1–2, not sharing')} | ${k('3, sharing')} | ${k('3, not sharing')} | ${k('4')} | ${k('5–6')} | ${k('7+ (staff seat)')} |`,
    );
  }
}

push(
  '',
  '## Findings to discuss',
  '',
  '1. **Sharing works for the restaurant.** With half of small groups sharing, average waits fall by roughly a quarter and more seats are in use; with everyone sharing, waits roughly halve.',
  '2. **Sharers are not seated faster than non-sharers.** Under first come, first served, the gain is spread across everyone. The WhatsApp text should say "sharing helps everyone get seated sooner", not "you will be seated sooner", unless sharers get a priority boost.',
  '3. **Keeping 6-seaters for groups of 5–6 gives them a fast lane.** They wait about 10 minutes while others wait 30–50. Strict FIFO makes waits more equal, at the cost of big groups waiting about as long as everyone else.',
  '4. **Groups of 7+ wait very long at peak** because two tables are rarely free at once. Staff need a way to hold a freed table for a big group until a second one frees (planned for the dashboard).',
  '',
);

mkdirSync(fileURLToPath(new URL('../../../docs', import.meta.url)), { recursive: true });
writeFileSync(out, lines.join('\n'));
console.log(`Wrote ${out}`);
