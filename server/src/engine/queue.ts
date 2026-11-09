import type { QueueToken } from './types.js';

/** Waiting tokens in queue order: earliest queuedAt first, token number breaks ties. */
export function waitingQueue(tokens: readonly QueueToken[]): QueueToken[] {
  return tokens
    .filter((t) => t.status === 'WAITING')
    .sort((a, b) => a.queuedAt - b.queuedAt || a.number - b.number);
}

/** 1-based queue position of every waiting token, counted across all waiting parties (rule 8). */
export function queuePositions(tokens: readonly QueueToken[]): Map<string, number> {
  return new Map(waitingQueue(tokens).map((t, i) => [t.id, i + 1]));
}

/** Positions at which the customer gets a WhatsApp update: 5th, 3rd, and "you're next". */
export const MILESTONES = [5, 3, 1] as const;

/**
 * Milestones already covered by the registration message: a customer who joins
 * at position 4 has no use for a "you're 5th" update.
 */
export function milestonesCoveredAtJoin(position: number): number[] {
  return MILESTONES.filter((m) => m >= position);
}

/**
 * Which milestone message to send after a position change, given milestones
 * already sent. Moving 6 → 2 crosses both 5 and 3: one message (for 3) is sent
 * and both are marked as sent.
 */
export function nextMilestone(
  position: number,
  alreadySent: ReadonlySet<number>,
): { send: number | null; nowSent: number[] } {
  const crossed = MILESTONES.filter((m) => position <= m && !alreadySent.has(m));
  if (crossed.length === 0) return { send: null, nowSent: [] };
  return { send: Math.min(...crossed), nowSent: crossed };
}
