import { describe, expect, it } from 'vitest';
import { milestonesCoveredAtJoin, nextMilestone, queuePositions } from '../../src/engine/queue.js';
import { floor, tokenId } from './builder.js';

describe('queue positions', () => {
  it('counts every waiting party, including groups of 7+ (rule 8)', () => {
    const s = floor().wait(2).wait(9).wait(4).occupy(1).build();
    const p = queuePositions(s.tokens);
    expect([p.get(tokenId(1)), p.get(tokenId(2)), p.get(tokenId(3))]).toEqual([1, 2, 3]);
    expect(p.has(tokenId(101))).toBe(false);
  });

  it('orders offline entries by their actual arrival time (Q67)', () => {
    const s = floor().wait(2).wait(2).build();
    // Token 3 was written on paper during an outage, before token 2 arrived.
    s.tokens.push({ ...s.tokens[0]!, id: tokenId(3), number: 3, queuedAt: s.tokens[1]!.queuedAt - 1 });
    const p = queuePositions(s.tokens);
    expect(p.get(tokenId(3))).toBe(2);
    expect(p.get(tokenId(2))).toBe(3);
  });
});

describe('position milestones (5th, 3rd, next)', () => {
  it('sends each milestone once, as the customer moves up', () => {
    const sent = new Set<number>();
    const messages: (number | null)[] = [];
    for (const position of [7, 6, 5, 4, 3, 2, 1]) {
      const r = nextMilestone(position, sent);
      r.nowSent.forEach((m) => sent.add(m));
      messages.push(r.send);
    }
    expect(messages).toEqual([null, null, 5, null, 3, null, 1]);
  });

  it('sends one message when a jump crosses several milestones', () => {
    const r = nextMilestone(2, new Set());
    expect(r).toEqual({ send: 3, nowSent: [5, 3] });
  });

  it('skips milestones already covered by the registration message', () => {
    const sent = new Set(milestonesCoveredAtJoin(4));
    expect([...sent]).toEqual([5]);
    expect(nextMilestone(3, sent).send).toBe(3);
  });
});
