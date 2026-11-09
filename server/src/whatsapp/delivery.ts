import { eq } from 'drizzle-orm';
import type { DbOrTx } from '../floor/store.js';
import { settings } from '../db/schema.js';

/**
 * Who may receive automatic WhatsApp messages on real WhatsApp.
 * TEST: only the listed numbers (the owner's own phone during Meta testing).
 * LIVE: every customer, still subject to the 24-hour window and template consent.
 * Starts in TEST, so nothing reaches real customers until an admin switches it on.
 */
export type DeliveryPolicy = { mode: 'TEST' | 'LIVE'; testRecipients: string[] };

const KEY = 'whatsappDelivery';
export const DEFAULT_DELIVERY_POLICY: DeliveryPolicy = { mode: 'TEST', testRecipients: [] };

export async function getDeliveryPolicy(db: DbOrTx): Promise<DeliveryPolicy> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
  const value = row?.value as Partial<DeliveryPolicy> | undefined;
  return {
    mode: value?.mode === 'LIVE' ? 'LIVE' : 'TEST',
    testRecipients: Array.isArray(value?.testRecipients) ? value.testRecipients : [],
  };
}

export async function setDeliveryPolicy(db: DbOrTx, policy: DeliveryPolicy) {
  await db
    .insert(settings)
    .values({ key: KEY, value: policy })
    .onConflictDoUpdate({ target: settings.key, set: { value: policy, updatedAt: new Date() } });
}

export const mayReceive = (policy: DeliveryPolicy, phone: string) => policy.mode === 'LIVE' || policy.testRecipients.includes(phone);
