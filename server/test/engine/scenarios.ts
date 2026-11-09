import type { FloorBuilder } from './builder.js';

/**
 * Named seating scenarios. Each one is a test (the engine must produce exactly
 * `expect`) and a line in the plain-English report (`npm run report -w server`).
 *
 * Notation in `expect`: "#2 → 5" = token 2 to the whole of table 5;
 * "#2 → 14/B" = token 2 to side B of table 14; "#3+#4 → 11/A+B" = a sharing pair.
 * Tables 1–10 are 4-seaters, 11–20 are 6-seaters.
 */
export type Scenario = {
  id: string;
  group: string;
  title: string;
  build: (b: FloorBuilder) => FloorBuilder;
  sharingEnabled?: boolean;
  /** Suggestions staff rejected, by token and table number. */
  reject?: { token: number; table: number }[];
  expect: string[];
  why: string;
};

export const scenarios: Scenario[] = [
  // ── A. Where each party size goes on an empty floor ──────────────────────
  {
    id: 'A1', group: 'Party sizes on an empty floor',
    title: 'One person who agrees to share',
    build: (b) => b.wait(1, { share: true }),
    expect: ['#1 → 1/A'],
    why: 'Sharers take one side, a 4-seater first (Q7); side B of table 1 is then open for another sharer.',
  },
  {
    id: 'A2', group: 'Party sizes on an empty floor',
    title: 'Two people who agree to share',
    build: (b) => b.wait(2, { share: true }),
    expect: ['#1 → 1/A'],
    why: 'Same as one person: one side of a 4-seater fits 2 exactly (Q7).',
  },
  {
    id: 'A3', group: 'Party sizes on an empty floor',
    title: 'Two people who do not want to share',
    build: (b) => b.wait(2),
    expect: ['#1 → 1'],
    why: 'Non-sharers always get a whole table, a 4-seater first (rule 1).',
  },
  {
    id: 'A4', group: 'Party sizes on an empty floor',
    title: 'Three people who agree to share',
    build: (b) => b.wait(3, { share: true }),
    expect: ['#1 → 1'],
    why: 'A group of 3 gets a whole 4-seater first, even if they would share (Q8, rule 4).',
  },
  {
    id: 'A5', group: 'Party sizes on an empty floor',
    title: 'Three people who do not want to share',
    build: (b) => b.wait(3),
    expect: ['#1 → 1'],
    why: 'Whole 4-seater first (Q9).',
  },
  {
    id: 'A6', group: 'Party sizes on an empty floor',
    title: 'Four people',
    build: (b) => b.wait(4),
    expect: ['#1 → 1'],
    why: 'Whole 4-seater first (Q10).',
  },
  {
    id: 'A7', group: 'Party sizes on an empty floor',
    title: 'Five people',
    build: (b) => b.wait(5),
    expect: ['#1 → 11'],
    why: 'Groups of 5–6 need a whole 6-seater (Q11).',
  },
  {
    id: 'A8', group: 'Party sizes on an empty floor',
    title: 'Six people',
    build: (b) => b.wait(6),
    expect: ['#1 → 11'],
    why: 'Whole 6-seater (Q11).',
  },
  {
    id: 'A9', group: 'Party sizes on an empty floor',
    title: 'Eight people',
    build: (b) => b.wait(8),
    expect: [],
    why: 'Groups larger than 6 are never suggested; staff arrange them manually (Q12).',
  },

  // ── B. When the 4-seaters are full ────────────────────────────────────────
  {
    id: 'B1', group: 'When the 4-seaters are full',
    title: 'Two non-sharers, only 6-seaters free, no big group waiting',
    build: (b) => b.freeOnly(11, 12).wait(2),
    expect: ['#1 → 11'],
    why: 'A whole 6-seater is the fallback for non-sharers when no group of 5–6 needs it (rule 1).',
  },
  {
    id: 'B2', group: 'When the 4-seaters are full',
    title: 'Two non-sharers ahead of a group of 6, one 6-seater free',
    build: (b) => b.freeOnly(11).wait(2).wait(6),
    expect: ['#2 → 11'],
    why: 'An empty 6-seater goes to a waiting group of 5–6 first; the pair keeps their place for the next 4-seater.',
  },
  {
    id: 'B3', group: 'When the 4-seaters are full',
    title: 'Four people ahead of a group of 5, one 6-seater free',
    build: (b) => b.freeOnly(11).wait(4).wait(5),
    expect: ['#2 → 11'],
    why: 'A group of 4 may take a 6-seater only when no group of 5–6 needs it (rule 5).',
  },
  {
    id: 'B4', group: 'When the 4-seaters are full',
    title: 'Four people ahead of a group of 5, two 6-seaters free',
    build: (b) => b.freeOnly(11, 12).wait(4).wait(5),
    expect: ['#1 → 11', '#2 → 12'],
    why: 'There is a 6-seater for each of them, so nobody waits.',
  },
  {
    id: 'B5', group: 'When the 4-seaters are full',
    title: 'Three sharers, only an empty 6-seater',
    build: (b) => b.freeOnly(11).wait(3, { share: true }),
    expect: ['#1 → 11/A'],
    why: 'No 4-seater, so one side of a 6-seater (Q8); side B stays open for another sharer.',
  },
  {
    id: 'B6', group: 'When the 4-seaters are full',
    title: 'Three sharers, an open side on table 14 and an empty table 11',
    build: (b) => b.occupy(14, 'A').freeOnly(11, 14).wait(3, { share: true }),
    expect: ['#1 → 14/B'],
    why: 'An open side is filled before a fresh table is used (rule 3).',
  },
  {
    id: 'B7', group: 'When the 4-seaters are full',
    title: 'Three non-sharers, only 6-seaters free',
    build: (b) => b.freeOnly(11).wait(3),
    expect: ['#1 → 11'],
    why: 'Whole 6-seater as the fallback (Q9).',
  },

  // ── C. Sharing and pairing ────────────────────────────────────────────────
  {
    id: 'C1', group: 'Sharing and pairing',
    title: 'Two pairs who both agree to share',
    build: (b) => b.wait(2, { share: true }).wait(2, { share: true }),
    expect: ['#1+#2 → 1/A+B'],
    why: 'Both consented, so they are suggested together on one 4-seater; staff confirm both at once (Q14).',
  },
  {
    id: 'C2', group: 'Sharing and pairing',
    title: 'One person and a pair, both sharing',
    build: (b) => b.wait(1, { share: true }).wait(2, { share: true }),
    expect: ['#1+#2 → 1/A+B'],
    why: 'Both fit one side of a 4-seater each.',
  },
  {
    id: 'C3', group: 'Sharing and pairing',
    title: 'A sharing pair; table 3 already has a sharer on side A',
    build: (b) => b.occupy(3, 'A').wait(2, { share: true }),
    expect: ['#1 → 3/B'],
    why: 'The open side of table 3 is filled before an empty table is opened (rule 3).',
  },
  {
    id: 'C4', group: 'Sharing and pairing',
    title: 'A sharing pair; the only open side is on 6-seater 14, but 4-seaters are empty',
    build: (b) => b.occupy(14, 'A').wait(2, { share: true }),
    expect: ['#1 → 14/B'],
    why: 'An open side beats opening a fresh table, even on a 6-seater; empty tables stay whole for others.',
  },
  {
    id: 'C5', group: 'Sharing and pairing',
    title: 'Three sharers; the only open side is on a 4-seater',
    build: (b) => b.occupy(3, 'A').freeOnly(3, 12).wait(3, { share: true }),
    expect: ['#1 → 12/A'],
    why: 'A side of a 4-seater has 2 seats, too small for 3; they take a side of 6-seater 12 instead.',
  },
  {
    id: 'C6', group: 'Sharing and pairing',
    title: 'Two groups of 3 sharers, only 6-seater 11 free',
    build: (b) => b.freeOnly(11).wait(3, { share: true }).wait(3, { share: true }),
    expect: ['#1+#2 → 11/A+B'],
    why: 'One side each of the 6-seater: 6 people at one table instead of two.',
  },
  {
    id: 'C7', group: 'Sharing and pairing',
    title: 'A sharing pair and three sharers, only 6-seater 11 free',
    build: (b) => b.freeOnly(11).wait(2, { share: true }).wait(3, { share: true }),
    expect: ['#1+#2 → 11/A+B'],
    why: 'Both fit a 3-seat side.',
  },
  {
    id: 'C8', group: 'Sharing and pairing',
    title: 'Non-sharers are never seated next to strangers',
    build: (b) => b.occupy(3, 'A').freeOnly(3).wait(2),
    expect: [],
    why: 'The only space is the open side of table 3; the pair did not agree to share, so they wait.',
  },
  {
    id: 'C9', group: 'Sharing and pairing',
    title: 'Sharing switched off by the manager',
    build: (b) => b.wait(2, { share: true }).wait(2, { share: true }),
    sharingEnabled: false,
    expect: ['#1 → 1', '#2 → 2'],
    why: 'With sharing off, everyone gets a whole table.',
  },
  {
    id: 'C10', group: 'Sharing and pairing',
    title: 'Sharing switched off while a table has an open side',
    build: (b) => b.occupy(3, 'A').freeOnly(3).wait(2, { share: true }),
    sharingEnabled: false,
    expect: [],
    why: 'The open side is not filled while sharing is off.',
  },

  // ── D. Queue order and fairness ───────────────────────────────────────────
  {
    id: 'D1', group: 'Queue order and fairness',
    title: 'Four people ahead of a sharing pair, one 4-seater free',
    build: (b) => b.freeOnly(1).wait(4).wait(2, { share: true }),
    expect: ['#1 → 1'],
    why: 'First come, first served among parties that fit (Q29).',
  },
  {
    id: 'D2', group: 'Queue order and fairness',
    title: 'A group of 6 at the front does not block a pair behind it',
    build: (b) => b.freeOnly(1).wait(6).wait(2),
    expect: ['#2 → 1'],
    why: 'The 6 cannot fit a 4-seater; the next party that fits is seated (FIFO among eligible).',
  },
  {
    id: 'D3', group: 'Queue order and fairness',
    title: 'Two identical pairs, one 4-seater',
    build: (b) => b.freeOnly(1).wait(2).wait(2),
    expect: ['#1 → 1'],
    why: 'Same needs, so the earlier one goes first.',
  },
  {
    id: 'D4', group: 'Queue order and fairness',
    title: 'Two groups of 6, one 6-seater',
    build: (b) => b.freeOnly(11).wait(6).wait(6),
    expect: ['#1 → 11'],
    why: 'Same needs, earlier first.',
  },
  {
    id: 'D5', group: 'Queue order and fairness',
    title: 'A group of 8 at the front does not hold up the queue',
    build: (b) => b.wait(8).wait(2),
    expect: ['#2 → 1'],
    why: 'Groups of 7+ wait for staff to arrange tables; others keep moving.',
  },
  {
    id: 'D6', group: 'Queue order and fairness',
    title: 'Busy moment: several tables free at once',
    build: (b) =>
      b.freeOnly(1, 2, 11, 12)
        .wait(4).wait(2, { share: true }).wait(6).wait(2, { share: true }).wait(3).wait(5),
    expect: ['#1 → 1', '#2+#4 → 2/A+B', '#3 → 11', '#6 → 12'],
    why: 'Each party takes its best fit in queue order; the 3 waits because both 6-seaters are needed by groups of 5–6.',
  },

  // ── E. Tables that are not available ──────────────────────────────────────
  {
    id: 'E1', group: 'Tables that are not available',
    title: 'Locked table',
    build: (b) => b.freeOnly(1, 2).lock(1).wait(2),
    expect: ['#1 → 2'],
    why: 'Locked tables are never suggested.',
  },
  {
    id: 'E2', group: 'Tables that are not available',
    title: 'Table occupied by staff without a token',
    build: (b) => b.freeOnly(1, 2).manual(1).wait(2, { share: true }),
    expect: ['#1 → 2/A'],
    why: 'Manual occupancy blocks the whole table, both sides (Q15).',
  },
  {
    id: 'E3', group: 'Tables that are not available',
    title: 'Table taken out of use',
    build: (b) => b.freeOnly(1, 2).inactive(1).wait(4),
    expect: ['#1 → 2'],
    why: 'Inactive tables are skipped.',
  },
  {
    id: 'E4', group: 'Tables that are not available',
    title: 'Customer cancelled while their table was held',
    build: (b) => b.cancelledHold(1).freeOnly(1, 2).wait(2),
    expect: ['#1 → 2'],
    why: 'The held table stays blocked until staff release it (Q17).',
  },
  {
    id: 'E7', group: 'Tables that are not available',
    title: 'Table 11 is held for a waiting group of 9',
    build: (b) => b.freeOnly(11, 12).wait(9).reserve(11, 1).wait(6),
    expect: ['#2 → 12'],
    why: 'A table held for a big group is skipped until staff seat that group or release the hold.',
  },
  {
    id: 'E5', group: 'Tables that are not available',
    title: 'Staff rejected table 1 for token 1',
    build: (b) => b.freeOnly(1, 2).wait(2),
    reject: [{ token: 1, table: 1 }],
    expect: ['#1 → 2'],
    why: 'A rejected suggestion is not repeated until the floor changes; token 1 keeps its place (Q16, rule 7).',
  },
  {
    id: 'E6', group: 'Tables that are not available',
    title: 'Staff rejected the only table for token 1',
    build: (b) => b.freeOnly(1).wait(2).wait(2),
    reject: [{ token: 1, table: 1 }],
    expect: ['#2 → 1'],
    why: 'The next party that fits is suggested; token 1 stays first in line for the next table.',
  },
];
