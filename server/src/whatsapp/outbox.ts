import { and, asc, eq, inArray, lt } from 'drizzle-orm';
import { customers, waMessages } from '../db/schema.js';
import type { Db } from '../db/client.js';
import type { DbOrTx } from '../floor/store.js';
import { getDeliveryPolicy, mayReceive } from './delivery.js';
import type { WhatsAppGateway } from './gateway.js';
import { renderTemplate } from './templates.js';
import type { OutboundMessage } from './types.js';

/** WhatsApp lets a business send free-form messages only within 24 h of the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 3600_000;
const MAX_ATTEMPTS = 5;

/**
 * Adds a message to the outbox. With a dedupe key, a second call for the same
 * event is ignored, so a notification is never sent twice. Returns false if it
 * was a duplicate.
 */
export async function enqueue(
  db: DbOrTx,
  msg: { phone: string; body: OutboundMessage; kind: string; tokenId?: string | null; dedupeKey?: string | null },
) {
  const rows = await db
    .insert(waMessages)
    .values({
      phone: msg.phone,
      direction: 'OUT',
      body: msg.body,
      kind: msg.kind,
      tokenId: msg.tokenId ?? null,
      dedupeKey: msg.dedupeKey ?? null,
      status: 'PENDING',
    })
    .onConflictDoNothing()
    .returning({ id: waMessages.id });
  return rows.length > 0;
}

/** Stores an incoming message. Returns false if this exact WhatsApp message was already received. */
export async function recordInbound(
  db: DbOrTx,
  phone: string,
  body: { text?: string | null; replyId?: string | null; replyLabel?: string | null },
  providerMessageId?: string | null,
) {
  const rows = await db
    .insert(waMessages)
    .values({ phone, direction: 'IN', body, kind: 'INBOUND', status: 'RECEIVED', providerMessageId: providerMessageId ?? null })
    .onConflictDoNothing()
    .returning({ id: waMessages.id });
  return rows.length > 0;
}

/**
 * Sends pending messages, oldest first:
 * - on real WhatsApp in test mode: only to the listed test numbers;
 * - within 24 h of the customer's last message: as written (free-form);
 * - outside it: the message's approved template, if it has one and the
 *   customer agreed to WhatsApp updates; otherwise it is not sent.
 * Failed sends are retried on the next run, up to 5 attempts.
 */
export async function dispatchPending(db: Db, gateway: WhatsAppGateway, now = new Date()) {
  const pending = await db
    .select()
    .from(waMessages)
    .where(and(inArray(waMessages.status, ['PENDING', 'FAILED']), eq(waMessages.direction, 'OUT'), lt(waMessages.attempts, MAX_ATTEMPTS)))
    .orderBy(asc(waMessages.id))
    .limit(200);
  if (pending.length === 0) return { sent: 0, skipped: 0, failed: 0 };

  // On real WhatsApp, test mode limits automatic messages to the listed numbers.
  const policy = gateway.name === 'meta' ? await getDeliveryPolicy(db) : null;
  const phones = [...new Set(pending.map((m) => m.phone))];
  const people = new Map((await db.select().from(customers).where(inArray(customers.phone, phones))).map((c) => [c.phone, c]));

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const m of pending) {
    const body = m.body as OutboundMessage;
    if (policy && !mayReceive(policy, m.phone)) {
      await db.update(waMessages).set({ status: 'SKIPPED', error: 'NOT_ON_TEST_LIST' }).where(eq(waMessages.id, m.id));
      skipped++;
      continue;
    }
    const person = people.get(m.phone);
    const inWindow = !!person?.lastInboundAt && now.getTime() - person.lastInboundAt.getTime() <= SERVICE_WINDOW_MS;
    const template = !inWindow && person?.templateConsentAt && body.template ? body.template : null;
    if (!inWindow && !template) {
      await db.update(waMessages).set({ status: 'SKIPPED', error: 'NO_SERVICE_WINDOW' }).where(eq(waMessages.id, m.id));
      skipped++;
      continue;
    }
    try {
      const result = template ? await gateway.sendTemplate(m.phone, template) : await gateway.send(m.phone, body);
      await db
        .update(waMessages)
        .set({
          status: 'SENT',
          sentAt: now,
          attempts: m.attempts + 1,
          error: null,
          providerMessageId: result.providerMessageId,
          templateName: template?.name ?? null,
          // Keep the history truthful: a template's own wording is what the customer received.
          ...(template ? { body: { ...body, text: renderTemplate(template) } } : {}),
        })
        .where(eq(waMessages.id, m.id));
      sent++;
    } catch (err) {
      await db
        .update(waMessages)
        .set({ status: 'FAILED', attempts: m.attempts + 1, error: err instanceof Error ? err.message : String(err) })
        .where(eq(waMessages.id, m.id));
      failed++;
    }
  }
  return { sent, skipped, failed };
}

/** A delivery receipt from WhatsApp (sent, delivered, read, failed). */
export async function recordDeliveryStatus(db: Db, providerMessageId: string, status: string, error?: string) {
  await db
    .update(waMessages)
    .set({ deliveryStatus: status, ...(error ? { error } : {}) })
    .where(eq(waMessages.providerMessageId, providerMessageId));
}
