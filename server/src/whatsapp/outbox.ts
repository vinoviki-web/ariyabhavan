import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { customers, tokens, waMessages } from '../db/schema.js';
import type { Db } from '../db/client.js';
import type { DbOrTx } from '../floor/store.js';
import { getDeliveryPolicy, mayReceive } from './delivery.js';
import { WhatsAppApiError, type WhatsAppGateway } from './gateway.js';
import { renderTemplate } from './templates.js';
import type { OutboundMessage } from './types.js';

/** WhatsApp lets a business send free-form messages only within 24 h of the customer's last message. */
export const SERVICE_WINDOW_MS = 24 * 3600_000;
/** The first try plus one retry after each wait below. */
export const MAX_ATTEMPTS = 6;
/**
 * How long to wait before each retry: 30 s, 1, 2, 5 and 10 minutes. A message
 * survives an internet outage of up to about 18 minutes instead of being given
 * up on within a minute or two.
 */
export const RETRY_DELAYS_MS = [30_000, 60_000, 120_000, 300_000, 600_000];

/**
 * Meta refusals that trying again cannot fix: a recipient not on the test
 * list, a number not on WhatsApp, a missing or mismatched template, the 24-hour
 * window having closed, a malformed request. These are given up on at once.
 */
const PERMANENT_META_CODES = new Set([100, 131008, 131009, 131021, 131026, 131030, 131047, 131051, 132000, 132001, 132005, 132007, 132012, 132015, 132016]);

export function isPermanentFailure(err: unknown) {
  return err instanceof WhatsAppApiError && err.code !== undefined && PERMANENT_META_CODES.has(err.code);
}

/**
 * Messages that only make sense while the token is still in a certain state.
 * If the state has moved on by the time the message can go (for example after
 * an outage, the customer has already been seated), it is not sent.
 */
const STILL_TRUE_WHILE: Record<string, readonly string[]> = {
  TABLE_READY: ['HELD'],
  SEATED: ['SEATED'],
  POSITION: ['WAITING'],
};

/** What went wrong with one send, without the phone number or message text. */
export type SendFailure = { messageId: number; kind: string; attempt: number; code: string; retryInSeconds: number | null };

/** The error code for a failed send: Meta's code, or the network error's (for example ENOTFOUND). */
function failureCode(err: unknown) {
  if (err instanceof WhatsAppApiError) return err.code !== undefined ? String(err.code) : `HTTP ${err.status}`;
  const cause = err instanceof Error ? (err.cause as { code?: unknown } | undefined) : undefined;
  if (typeof cause?.code === 'string') return cause.code;
  return err instanceof Error && err.message === 'fetch failed' ? 'NETWORK' : 'UNKNOWN';
}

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
 *   customer agreed to WhatsApp updates; otherwise it is not sent;
 * - a message about a token whose state has moved on is not sent (out of date).
 * A failed send is tried again after a wait (see RETRY_DELAYS_MS), up to
 * MAX_ATTEMPTS in all; a refusal that cannot change is given up on at once.
 */
export async function dispatchPending(db: Db, gateway: WhatsAppGateway, now = new Date(), onFailure: (f: SendFailure) => void = () => {}) {
  const pending = await db
    .select()
    .from(waMessages)
    .where(
      and(
        eq(waMessages.direction, 'OUT'),
        lt(waMessages.attempts, MAX_ATTEMPTS),
        or(eq(waMessages.status, 'PENDING'), and(eq(waMessages.status, 'FAILED'), lte(waMessages.nextAttemptAt, now))),
      ),
    )
    .orderBy(asc(waMessages.id))
    .limit(200);
  if (pending.length === 0) return { sent: 0, skipped: 0, failed: 0 };

  // On real WhatsApp, test mode limits automatic messages to the listed numbers.
  const policy = gateway.name === 'meta' ? await getDeliveryPolicy(db) : null;
  const phones = [...new Set(pending.map((m) => m.phone))];
  const people = new Map((await db.select().from(customers).where(inArray(customers.phone, phones))).map((c) => [c.phone, c]));
  const tokenIds = [...new Set(pending.filter((m) => m.tokenId && STILL_TRUE_WHILE[m.kind]).map((m) => m.tokenId!))];
  const tokenStatus = new Map(
    tokenIds.length > 0
      ? (await db.select({ id: tokens.id, status: tokens.status }).from(tokens).where(inArray(tokens.id, tokenIds))).map((t) => [t.id, t.status])
      : [],
  );

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const skip = async (id: number, reason: string) => {
    await db.update(waMessages).set({ status: 'SKIPPED', error: reason, nextAttemptAt: null }).where(eq(waMessages.id, id));
    skipped++;
  };
  for (const m of pending) {
    const body = m.body as OutboundMessage;
    if (policy && !mayReceive(policy, m.phone)) {
      await skip(m.id, 'NOT_ON_TEST_LIST');
      continue;
    }
    const mustBe = STILL_TRUE_WHILE[m.kind];
    if (mustBe && m.tokenId && !mustBe.includes(tokenStatus.get(m.tokenId) ?? '')) {
      await skip(m.id, 'OUT_OF_DATE');
      continue;
    }
    const person = people.get(m.phone);
    const inWindow = !!person?.lastInboundAt && now.getTime() - person.lastInboundAt.getTime() <= SERVICE_WINDOW_MS;
    const template = !inWindow && person?.templateConsentAt && body.template ? body.template : null;
    if (!inWindow && !template) {
      await skip(m.id, 'NO_SERVICE_WINDOW');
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
          nextAttemptAt: null,
          providerMessageId: result.providerMessageId,
          templateName: template?.name ?? null,
          // Keep the history truthful: a template's own wording is what the customer received.
          ...(template ? { body: { ...body, text: renderTemplate(template) } } : {}),
        })
        .where(eq(waMessages.id, m.id));
      sent++;
    } catch (err) {
      const attempt = m.attempts + 1;
      const delay = isPermanentFailure(err) || attempt >= MAX_ATTEMPTS ? null : RETRY_DELAYS_MS[attempt - 1]!;
      await db
        .update(waMessages)
        .set({
          status: 'FAILED',
          attempts: attempt,
          error: err instanceof Error ? err.message : String(err),
          nextAttemptAt: delay === null ? null : new Date(now.getTime() + delay),
        })
        .where(eq(waMessages.id, m.id));
      onFailure({ messageId: m.id, kind: m.kind, attempt, code: failureCode(err), retryInSeconds: delay === null ? null : delay / 1000 });
      failed++;
    }
  }
  return { sent, skipped, failed };
}

/** How far a message has got. Receipts can arrive out of order; a message never goes back a step. */
const DELIVERY_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

/**
 * A delivery receipt from WhatsApp (sent, delivered, read, failed). Meta may
 * send them out of order (a late "sent" after "read"); an older receipt is
 * ignored, so the log never shows a read message as only delivered.
 */
export async function recordDeliveryStatus(db: Db, providerMessageId: string, status: string, error?: string) {
  const rank = DELIVERY_RANK[status] ?? 0;
  const current = sql<number>`case ${waMessages.deliveryStatus} when 'sent' then 1 when 'delivered' then 2 when 'read' then 3 when 'failed' then 4 else 0 end`;
  await db
    .update(waMessages)
    .set({ deliveryStatus: status, ...(error ? { error } : {}) })
    .where(and(eq(waMessages.providerMessageId, providerMessageId), or(isNull(waMessages.deliveryStatus), lt(current, rank))));
}
