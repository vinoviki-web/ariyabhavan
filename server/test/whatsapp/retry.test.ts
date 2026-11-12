import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customers, settings, tokens, waMessages } from '../../src/db/schema.js';
import { WhatsAppApiError, type WhatsAppGateway } from '../../src/whatsapp/gateway.js';
import { dispatchPending, enqueue, MAX_ATTEMPTS, RETRY_DELAYS_MS, type SendFailure } from '../../src/whatsapp/outbox.js';
import { createTestApp, createUser, sessionCookie } from '../helpers.js';

const PHONE = '919876500011';
const T0 = new Date('2026-11-12T08:48:00Z');
const at = (ms: number) => new Date(T0.getTime() + ms);
const networkDown = () => new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });

/** A pretend gateway: each send asks `outcome` whether to succeed or throw. */
function gateway(outcome: (callNo: number) => Error | null) {
  let calls = 0;
  const g: WhatsAppGateway & { calls: () => number } = {
    name: 'simulator',
    calls: () => calls,
    async send() {
      const err = outcome(++calls);
      if (err) throw err;
      return { providerMessageId: `wamid.${calls}` };
    },
    async sendTemplate() {
      return this.send('', { text: '' });
    },
  };
  return g;
}

describe('WhatsApp retries: a short outage does not lose a message', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  const row = async () => (await t.db.select().from(waMessages).where(eq(waMessages.phone, PHONE)))[0]!;
  const queue = (kind = 'REPLY', tokenId: string | null = null) =>
    enqueue(t.db, { phone: PHONE, kind, tokenId, body: { text: 'Token 7: your table is ready' } });

  beforeEach(async () => {
    t = await createTestApp();
    // The customer wrote recently, so free-form messages are allowed.
    await t.db.insert(customers).values({ phone: PHONE, language: 'en', lastInboundAt: T0 });
  });
  afterEach(() => t.close());

  it('waits 30 s, 1, 2, 5 and 10 minutes between tries, then gives up', async () => {
    expect(MAX_ATTEMPTS).toBe(RETRY_DELAYS_MS.length + 1);
    await queue();
    const g = gateway(() => networkDown());
    const failures: SendFailure[] = [];
    const log = (f: SendFailure) => failures.push(f);

    let now = 0;
    for (let i = 0; i < RETRY_DELAYS_MS.length; i++) {
      await dispatchPending(t.db, g, at(now), log);
      expect(g.calls()).toBe(i + 1);
      const r = await row();
      expect(r.status).toBe('FAILED');
      expect(r.attempts).toBe(i + 1);
      expect(r.nextAttemptAt?.getTime()).toBe(at(now + RETRY_DELAYS_MS[i]!).getTime());
      // Just before the wait is over, nothing is tried, however often the outbox runs.
      await dispatchPending(t.db, g, at(now + RETRY_DELAYS_MS[i]! - 1000), log);
      expect(g.calls()).toBe(i + 1);
      now += RETRY_DELAYS_MS[i]!;
    }
    // The last try fails too: given up, and never tried again.
    await dispatchPending(t.db, g, at(now), log);
    expect(g.calls()).toBe(MAX_ATTEMPTS);
    expect((await row()).nextAttemptAt).toBeNull();
    await dispatchPending(t.db, g, at(now + 24 * 3600_000), log);
    expect(g.calls()).toBe(MAX_ATTEMPTS);

    expect(failures.map((f) => f.retryInSeconds)).toEqual([30, 60, 120, 300, 600, null]);
    expect(failures.every((f) => f.code === 'ENOTFOUND' && f.kind === 'REPLY')).toBe(true);
    expect(failures.map((f) => f.attempt)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('a 15-minute outage: the message is sent once the internet is back', async () => {
    await queue();
    let now = 0;
    const g = gateway(() => (now < 15 * 60_000 ? networkDown() : null));
    // The outbox runs every 30 seconds (and whenever something changes).
    for (; now <= 20 * 60_000; now += 30_000) await dispatchPending(t.db, g, at(now));
    const r = await row();
    expect(r.status).toBe('SENT');
    expect(r.attempts).toBeLessThanOrEqual(MAX_ATTEMPTS);
    expect(r.nextAttemptAt).toBeNull();
    expect(r.error).toBeNull();
  });

  it('a refusal that cannot change (not on Meta’s recipient list) is given up on at once', async () => {
    await queue();
    const g = gateway(() => new WhatsAppApiError(400, 131030, 'WhatsApp API 400 (code 131030): Recipient phone number not in allowed list'));
    const failures: SendFailure[] = [];
    await dispatchPending(t.db, g, at(0), (f) => failures.push(f));
    const r = await row();
    expect(r).toMatchObject({ status: 'FAILED', attempts: 1, nextAttemptAt: null });
    expect(failures).toEqual([{ messageId: r.id, kind: 'REPLY', attempt: 1, code: '131030', retryInSeconds: null }]);
    await dispatchPending(t.db, g, at(3600_000));
    expect(g.calls()).toBe(1);
  });

  it('Meta being busy or down for a moment is retried', async () => {
    await queue();
    const errors = [
      new WhatsAppApiError(500, 131000, 'WhatsApp API 500 (code 131000): Something went wrong'),
      new WhatsAppApiError(400, 131056, 'WhatsApp API 400 (code 131056): pair rate limit hit'),
      new WhatsAppApiError(503, undefined, 'WhatsApp API 503: request failed'),
    ];
    const g = gateway((n) => errors[n - 1] ?? null);
    const failures: SendFailure[] = [];
    let now = 0;
    for (const wait of [...RETRY_DELAYS_MS.slice(0, 3), 0]) {
      await dispatchPending(t.db, g, at(now), (f) => failures.push(f));
      now += wait;
    }
    expect((await row()).status).toBe('SENT');
    expect(failures.map((f) => f.code)).toEqual(['131000', '131056', 'HTTP 503']);
  });

  it('a "table ready" message is dropped if the customer was seated before it could be sent', async () => {
    const [token] = await t.db
      .insert(tokens)
      .values({ businessDate: '2026-11-12', number: 7, phone: PHONE, partySize: 2, sharing: false, source: 'WHATSAPP', status: 'HELD', queuedAt: T0 })
      .returning();
    await queue('TABLE_READY', token!.id);
    const g = gateway(() => networkDown());
    await dispatchPending(t.db, g, at(0));
    expect((await row()).status).toBe('FAILED');

    // During the outage, staff seat the customer anyway.
    await t.db.update(tokens).set({ status: 'SEATED' }).where(eq(tokens.id, token!.id));
    await dispatchPending(t.db, g, at(RETRY_DELAYS_MS[0]!));
    expect(await row()).toMatchObject({ status: 'SKIPPED', error: 'OUT_OF_DATE', nextAttemptAt: null });
    expect(g.calls()).toBe(1);
  });

  it('a "table ready" message still goes while the table is held for the customer', async () => {
    const [token] = await t.db
      .insert(tokens)
      .values({ businessDate: '2026-11-12', number: 8, phone: PHONE, partySize: 2, sharing: false, source: 'WHATSAPP', status: 'HELD', queuedAt: T0 })
      .returning();
    await queue('TABLE_READY', token!.id);
    const g = gateway((n) => (n === 1 ? networkDown() : null));
    await dispatchPending(t.db, g, at(0));
    await dispatchPending(t.db, g, at(RETRY_DELAYS_MS[0]!));
    expect((await row()).status).toBe('SENT');
  });

  it('a cancellation is always sent, whatever state the token is in', async () => {
    const [token] = await t.db
      .insert(tokens)
      .values({ businessDate: '2026-11-12', number: 9, phone: PHONE, partySize: 2, sharing: false, source: 'WHATSAPP', status: 'CANCELLED', queuedAt: T0 })
      .returning();
    await queue('CANCELLED', token!.id);
    await dispatchPending(t.db, gateway(() => null), at(0));
    expect((await row()).status).toBe('SENT');
  });
});

describe('a failed send is logged safely and shown in Admin → WhatsApp', () => {
  const META_ENV = {
    WHATSAPP_MODE: 'meta',
    META_ACCESS_TOKEN: 'secret-access-token',
    META_PHONE_NUMBER_ID: '1234567890',
    META_APP_SECRET: 'test-app-secret',
    META_VERIFY_TOKEN: 'my-verify-word',
  };
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeEach(async () => {
    vi.stubGlobal('fetch', async () => {
      throw networkDown();
    });
    t = await createTestApp(META_ENV);
    await t.db.update(settings).set({ value: { mode: 'LIVE', testRecipients: [] } }).where(eq(settings.key, 'whatsappDelivery'));
    await t.db
      .insert(settings)
      .values({ key: 'whatsappDelivery', value: { mode: 'LIVE', testRecipients: [] } })
      .onConflictDoNothing();
    await t.db.insert(customers).values({ phone: PHONE, language: 'en', lastInboundAt: new Date() });
  });
  afterEach(async () => {
    await t.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('the log says what failed and when it is tried again, without the phone number, text or token', async () => {
    const warn = vi.spyOn(t.app.log, 'warn');
    await enqueue(t.db, { phone: PHONE, kind: 'REPLY', body: { text: 'Your token number: 4' } });
    await t.app.whatsapp.flush();

    const [m] = await t.db.select().from(waMessages);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toEqual({ messageId: m!.id, kind: 'REPLY', attempt: 1, code: 'ENOTFOUND', retryInSeconds: 30 });
    expect(warn.mock.calls[0]![1]).toBe('WhatsApp message not sent: trying again in 30 s');
    const logged = JSON.stringify(warn.mock.calls);
    for (const secret of [PHONE, PHONE.slice(-10), 'Your token number', META_ENV.META_ACCESS_TOKEN, META_ENV.META_APP_SECRET]) {
      expect(logged).not.toContain(secret);
    }

    // Admin sees when it will be tried again.
    await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
    const admin = sessionCookie(
      await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.local', password: 'correct-horse' } }),
    );
    const log = (await t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/messages', cookies: admin })).json();
    expect(log.messages[0]).toMatchObject({ status: 'FAILED', retryAt: m!.nextAttemptAt!.toISOString() });
  });
});
