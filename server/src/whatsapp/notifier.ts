import { and, eq, gt, inArray, isNull, like, ne, not, or } from 'drizzle-orm';
import { customers, tokens } from '../db/schema.js';
import type { Db } from '../db/client.js';
import { nextMilestone, queuePositions } from '../engine/queue.js';
import { loadFloor } from '../floor/store.js';
import { enqueue, SERVICE_WINDOW_MS } from './outbox.js';
import { seatText, T } from './texts.js';
import type { Lang } from './types.js';

/**
 * Works out which automatic WhatsApp messages are due and adds them to the
 * outbox (Q38, Q39). Safe to run as often as needed: every message has a dedupe
 * key, so each event is announced exactly once.
 *
 * - WAITING: position updates at 5th, 3rd and next.
 * - HELD:    "your table is ready", with the table (again if staff move them).
 * - SEATED:  "enjoy your meal".
 * - CANCELLED (by staff or customer): cancellation confirmation.
 */
export async function syncNotifications(db: Db, now = new Date()) {
  const { state, allocRows, tableRows } = await loadFloor(db);
  const recentCancelled = await db
    .select({ id: tokens.id, number: tokens.number, phone: tokens.phone })
    .from(tokens)
    .where(
      and(
        eq(tokens.status, 'CANCELLED'),
        gt(tokens.cancelledAt, new Date(now.getTime() - 24 * 3600_000)),
        ne(tokens.source, 'OFFLINE'),
        // The same customer continues on their paper token; a "cancelled" message would only confuse them.
        or(isNull(tokens.cancelReason), not(like(tokens.cancelReason, 'Duplicate of paper entry%'))),
      ),
    );

  const activeIds = state.tokens.map((t) => t.id);
  const activeRows = activeIds.length
    ? await db
        .select({ id: tokens.id, phone: tokens.phone, number: tokens.number, milestonesSent: tokens.milestonesSent, source: tokens.source })
        .from(tokens)
        .where(inArray(tokens.id, activeIds))
    : [];
  const rowById = new Map(activeRows.map((r) => [r.id, r]));

  // Only customers who have used WhatsApp get messages.
  const phones = [...new Set([...activeRows.map((r) => r.phone), ...recentCancelled.map((r) => r.phone)])];
  if (phones.length === 0) return 0;
  const people = await db.select().from(customers).where(inArray(customers.phone, phones));
  const langByPhone = new Map(people.map((c) => [c.phone, (c.language ?? 'en') as Lang]));
  // Customers we can message freely right now (they wrote to us in the last 24 h).
  const inWindow = new Set(
    people.filter((c) => c.lastInboundAt && now.getTime() - c.lastInboundAt.getTime() <= SERVICE_WINDOW_MS).map((c) => c.phone),
  );

  const tableNumber = new Map(tableRows.map((t) => [t.id, t.number]));
  const positions = queuePositions(state.tokens);
  let queued = 0;

  for (const t of state.tokens) {
    const row = rowById.get(t.id);
    const lang = row && langByPhone.get(row.phone);
    // Paper (offline) tokens are handled face to face; no WhatsApp messages.
    if (!row || !lang || row.source === 'OFFLINE') continue;

    // Position updates and "enjoy your meal" have no template: only for customers within the window.
    if (t.status === 'WAITING' && inWindow.has(row.phone)) {
      const position = positions.get(t.id)!;
      const sent = new Set(row.milestonesSent);
      const { send, nowSent } = nextMilestone(position, sent);
      if (nowSent.length > 0) {
        await db
          .update(tokens)
          .set({ milestonesSent: [...new Set([...row.milestonesSent, ...nowSent])] })
          .where(eq(tokens.id, t.id));
      }
      if (send !== null) {
        if (await enqueue(db, { phone: row.phone, tokenId: t.id, kind: 'POSITION', body: T.position(lang, row.number, position), dedupeKey: `pos:${t.id}:${send}` })) queued++;
      }
    }

    if (t.status === 'HELD') {
      const mine = allocRows.filter((a) => a.tokenId === t.id).sort((a, b) => a.id.localeCompare(b.id));
      if (mine.length > 0) {
        const seats = seatText(lang, mine.map((a) => ({ tableNumber: tableNumber.get(a.tableId)!, placement: a.placement })));
        const key = `ready:${t.id}:${mine.map((a) => a.id).join(',')}`;
        const body = { ...T.tableReady(lang, row.number, seats), template: { name: 'arya_table_ready' as const, language: lang, params: [String(row.number), seats] } };
        if (await enqueue(db, { phone: row.phone, tokenId: t.id, kind: 'TABLE_READY', body, dedupeKey: key })) queued++;
      }
    }

    if (t.status === 'SEATED' && inWindow.has(row.phone)) {
      if (await enqueue(db, { phone: row.phone, tokenId: t.id, kind: 'SEATED', body: T.enjoyMeal(lang), dedupeKey: `seated:${t.id}` })) queued++;
    }
  }

  for (const c of recentCancelled) {
    const lang = langByPhone.get(c.phone);
    if (!lang) continue;
    const body = { ...T.cancelled(lang, c.number), template: { name: 'arya_token_cancelled' as const, language: lang, params: [String(c.number)] } };
    if (await enqueue(db, { phone: c.phone, tokenId: c.id, kind: 'CANCELLED', body, dedupeKey: `cancelled:${c.id}` })) queued++;
  }
  return queued;
}

