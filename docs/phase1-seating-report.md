# Phase 1 — Seating engine report

Generated 2026-11-08 from the code and tests in `server/src/engine`. Every decision below is what the engine actually produced, not a description of what it should do.

Floor: tables 1–10 are 4-seaters (2 + 2), tables 11–20 are 6-seaters (3 + 3). "Token 2 → table 14, side B" means the system suggests seating token 2 on side B of table 14; staff confirm every suggestion.


## Party sizes on an empty floor

| # | Situation | Waiting (oldest first) | Decision | Why |
| --- | --- | --- | --- | --- |
| A1 | One person who agrees to share | #1: 1 person, shares | Token 1 → table 1, side A | Sharers take one side, a 4-seater first (Q7); side B of table 1 is then open for another sharer. |
| A2 | Two people who agree to share | #1: 2 people, shares | Token 1 → table 1, side A | Same as one person: one side of a 4-seater fits 2 exactly (Q7). |
| A3 | Two people who do not want to share | #1: 2 people, no sharing | Token 1 → table 1 | Non-sharers always get a whole table, a 4-seater first (rule 1). |
| A4 | Three people who agree to share | #1: 3 people, shares | Token 1 → table 1 | A group of 3 gets a whole 4-seater first, even if they would share (Q8, rule 4). |
| A5 | Three people who do not want to share | #1: 3 people, no sharing | Token 1 → table 1 | Whole 4-seater first (Q9). |
| A6 | Four people | #1: 4 people | Token 1 → table 1 | Whole 4-seater first (Q10). |
| A7 | Five people | #1: 5 people | Token 1 → table 11 | Groups of 5–6 need a whole 6-seater (Q11). |
| A8 | Six people | #1: 6 people | Token 1 → table 11 | Whole 6-seater (Q11). |
| A9 | Eight people | #1: 8 people | No suggestion; wait | Groups larger than 6 are never suggested; staff arrange them manually (Q12). |

## When the 4-seaters are full

| # | Situation | Waiting (oldest first) | Decision | Why |
| --- | --- | --- | --- | --- |
| B1 | Two non-sharers, only 6-seaters free, no big group waiting | #1: 2 people, no sharing | Token 1 → table 11 | A whole 6-seater is the fallback for non-sharers when no group of 5–6 needs it (rule 1). |
| B2 | Two non-sharers ahead of a group of 6, one 6-seater free | #1: 2 people, no sharing<br>#2: 6 people | Token 2 → table 11 | An empty 6-seater goes to a waiting group of 5–6 first; the pair keeps their place for the next 4-seater. |
| B3 | Four people ahead of a group of 5, one 6-seater free | #1: 4 people<br>#2: 5 people | Token 2 → table 11 | A group of 4 may take a 6-seater only when no group of 5–6 needs it (rule 5). |
| B4 | Four people ahead of a group of 5, two 6-seaters free | #1: 4 people<br>#2: 5 people | Token 1 → table 11<br>Token 2 → table 12 | There is a 6-seater for each of them, so nobody waits. |
| B5 | Three sharers, only an empty 6-seater | #1: 3 people, shares | Token 1 → table 11, side A | No 4-seater, so one side of a 6-seater (Q8); side B stays open for another sharer. |
| B6 | Three sharers, an open side on table 14 and an empty table 11 | #1: 3 people, shares | Token 1 → table 14, side B | An open side is filled before a fresh table is used (rule 3). |
| B7 | Three non-sharers, only 6-seaters free | #1: 3 people, no sharing | Token 1 → table 11 | Whole 6-seater as the fallback (Q9). |

## Sharing and pairing

| # | Situation | Waiting (oldest first) | Decision | Why |
| --- | --- | --- | --- | --- |
| C1 | Two pairs who both agree to share | #1: 2 people, shares<br>#2: 2 people, shares | Tokens 1 and 2 share table 1 (side A and side B) | Both consented, so they are suggested together on one 4-seater; staff confirm both at once (Q14). |
| C2 | One person and a pair, both sharing | #1: 1 person, shares<br>#2: 2 people, shares | Tokens 1 and 2 share table 1 (side A and side B) | Both fit one side of a 4-seater each. |
| C3 | A sharing pair; table 3 already has a sharer on side A | #1: 2 people, shares | Token 1 → table 3, side B | The open side of table 3 is filled before an empty table is opened (rule 3). |
| C4 | A sharing pair; the only open side is on 6-seater 14, but 4-seaters are empty | #1: 2 people, shares | Token 1 → table 14, side B | An open side beats opening a fresh table, even on a 6-seater; empty tables stay whole for others. |
| C5 | Three sharers; the only open side is on a 4-seater | #1: 3 people, shares | Token 1 → table 12, side A | A side of a 4-seater has 2 seats, too small for 3; they take a side of 6-seater 12 instead. |
| C6 | Two groups of 3 sharers, only 6-seater 11 free | #1: 3 people, shares<br>#2: 3 people, shares | Tokens 1 and 2 share table 11 (side A and side B) | One side each of the 6-seater: 6 people at one table instead of two. |
| C7 | A sharing pair and three sharers, only 6-seater 11 free | #1: 2 people, shares<br>#2: 3 people, shares | Tokens 1 and 2 share table 11 (side A and side B) | Both fit a 3-seat side. |
| C8 | Non-sharers are never seated next to strangers | #1: 2 people, no sharing | No suggestion; wait | The only space is the open side of table 3; the pair did not agree to share, so they wait. |
| C9 | Sharing switched off by the manager | #1: 2 people, shares<br>#2: 2 people, shares | Token 1 → table 1<br>Token 2 → table 2 | With sharing off, everyone gets a whole table. |
| C10 | Sharing switched off while a table has an open side | #1: 2 people, shares | No suggestion; wait | The open side is not filled while sharing is off. |

## Queue order and fairness

| # | Situation | Waiting (oldest first) | Decision | Why |
| --- | --- | --- | --- | --- |
| D1 | Four people ahead of a sharing pair, one 4-seater free | #1: 4 people<br>#2: 2 people, shares | Token 1 → table 1 | First come, first served among parties that fit (Q29). |
| D2 | A group of 6 at the front does not block a pair behind it | #1: 6 people<br>#2: 2 people, no sharing | Token 2 → table 1 | The 6 cannot fit a 4-seater; the next party that fits is seated (FIFO among eligible). |
| D3 | Two identical pairs, one 4-seater | #1: 2 people, no sharing<br>#2: 2 people, no sharing | Token 1 → table 1 | Same needs, so the earlier one goes first. |
| D4 | Two groups of 6, one 6-seater | #1: 6 people<br>#2: 6 people | Token 1 → table 11 | Same needs, earlier first. |
| D5 | A group of 8 at the front does not hold up the queue | #1: 8 people<br>#2: 2 people, no sharing | Token 2 → table 1 | Groups of 7+ wait for staff to arrange tables; others keep moving. |
| D6 | Busy moment: several tables free at once | #1: 4 people<br>#2: 2 people, shares<br>#3: 6 people<br>#4: 2 people, shares<br>#5: 3 people, no sharing<br>#6: 5 people | Token 1 → table 1<br>Tokens 2 and 4 share table 2 (side A and side B)<br>Token 3 → table 11<br>Token 6 → table 12 | Each party takes its best fit in queue order; the 3 waits because both 6-seaters are needed by groups of 5–6. |

## Tables that are not available

| # | Situation | Waiting (oldest first) | Decision | Why |
| --- | --- | --- | --- | --- |
| E1 | Locked table | #1: 2 people, no sharing | Token 1 → table 2 | Locked tables are never suggested. |
| E2 | Table occupied by staff without a token | #1: 2 people, shares | Token 1 → table 2, side A | Manual occupancy blocks the whole table, both sides (Q15). |
| E3 | Table taken out of use | #1: 4 people | Token 1 → table 2 | Inactive tables are skipped. |
| E4 | Customer cancelled while their table was held | #1: 2 people, no sharing | Token 1 → table 2 | The held table stays blocked until staff release it (Q17). |
| E7 | Table 11 is held for a waiting group of 9 | #1: 9 people<br>#2: 6 people | Token 2 → table 12 | A table held for a big group is skipped until staff seat that group or release the hold. |
| E5 | Staff rejected table 1 for token 1 | #1: 2 people, no sharing | Token 1 → table 2 | A rejected suggestion is not repeated until the floor changes; token 1 keeps its place (Q16, rule 7). |
| E6 | Staff rejected the only table for token 1 | #1: 2 people, no sharing<br>#2: 2 people, no sharing | Token 2 → table 1 | The next party that fits is suggested; token 1 stays first in line for the next table. |

## Simulated busy evenings

Each line averages 20 simulated 4-hour peaks. Parties arrive at random with an assumed size mix (1: 10%, 2: 33%, 3: 15%, 4: 22%, 5: 8%, 6: 7%, 7+: 5%), eat for 30–60 minutes, 5% of called parties never come, and some waiting parties give up. **These are assumptions, not Arya Bhavan data**: the real party mix and meal times must be measured at the restaurant. In all 40 test evenings, no seating rule was ever broken.

### Effect of sharing

| Arrivals | Small groups who share | Average wait | Seats in use | Parties who gave up |
| --- | --- | --- | --- | --- |
| 30 parties/hour | 0% | 34 min | 55% | 24 |
| 30 parties/hour | 50% | 25 min | 61% | 19 |
| 30 parties/hour | 100% | 15 min | 70% | 15 |
| 36 parties/hour | 0% | 60 min | 60% | 44 |
| 36 parties/hour | 50% | 44 min | 64% | 33 |
| 36 parties/hour | 100% | 31 min | 72% | 26 |

### Who waits how long (half of small groups share)

| Arrivals | 6-seaters kept for groups of 5–6 | 1–2 sharing | 1–2 not sharing | 3 sharing | 3 not sharing | 4 | 5–6 | 7+ (staff seat) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 30/hour | Yes (agreed rule) | 27 min | 29 min | 27 min | 29 min | 29 min | 8 min | 123 min |
| 30/hour | No (strict FIFO) | 19 min | 23 min | 20 min | 24 min | 24 min | 28 min | 120 min |
| 36/hour | Yes (agreed rule) | 48 min | 52 min | 50 min | 54 min | 54 min | 10 min | 153 min |
| 36/hour | No (strict FIFO) | 40 min | 44 min | 42 min | 44 min | 44 min | 46 min | 150 min |

## Findings to discuss

1. **Sharing works for the restaurant.** With half of small groups sharing, average waits fall by roughly a quarter and more seats are in use; with everyone sharing, waits roughly halve.
2. **Sharers are not seated faster than non-sharers.** Under first come, first served, the gain is spread across everyone. The WhatsApp text should say "sharing helps everyone get seated sooner", not "you will be seated sooner", unless sharers get a priority boost.
3. **Keeping 6-seaters for groups of 5–6 gives them a fast lane.** They wait about 10 minutes while others wait 30–50. Strict FIFO makes waits more equal, at the cost of big groups waiting about as long as everyone else.
4. **Groups of 7+ wait very long at peak** because two tables are rarely free at once. Staff need a way to hold a freed table for a big group until a second one frees (planned for the dashboard).
