import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditEvents, waMessages } from '../../src/db/schema.js';
import { describeMetaError } from '../../src/whatsapp/gateway.js';
import { createTestApp, createUser, sessionCookie } from '../helpers.js';

const META_ENV = {
  WHATSAPP_MODE: 'meta',
  META_ACCESS_TOKEN: 'test-token',
  META_PHONE_NUMBER_ID: '1234567890',
  META_APP_SECRET: 'test-app-secret',
  META_VERIFY_TOKEN: 'my-verify-word',
};
const MY_PHONE = '919876500001'; // the owner's own WhatsApp, on the test list
const STRANGER = '919876500099';

type Call = { method: string; url: string; body: Record<string, unknown> | null };

/** A pretend Meta Graph API: sends succeed; the account and template lookups return what each test sets. */
function fakeMeta(opts: { tokenExpired?: boolean; templates?: { name: string; language: string; status: string }[] } = {}) {
  const calls: Call[] = [];
  let nextId = 0;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : null });
    if (opts.tokenExpired) {
      return new Response(JSON.stringify({ error: { message: 'Error validating access token: Session has expired', code: 190 } }), { status: 401 });
    }
    if (method === 'POST') return new Response(JSON.stringify({ messages: [{ id: `wamid.${++nextId}` }] }), { status: 200 });
    if (url.includes('/message_templates')) return new Response(JSON.stringify({ data: opts.templates ?? [] }), { status: 200 });
    return new Response(JSON.stringify({ display_phone_number: '+1 555-010-0000', verified_name: 'Test Number', quality_rating: 'GREEN' }), { status: 200 });
  });
  return { calls, sends: () => calls.filter((c) => c.method === 'POST') };
}

async function setup(env: Record<string, string> = META_ENV) {
  const t = await createTestApp(env);
  await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
  const login = async (email: string) =>
    sessionCookie(await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } }));
  const admin = await login('admin@test.local');
  const staff = await login('staff@test.local');
  const setDelivery = (mode: 'TEST' | 'LIVE', testRecipients: string[]) =>
    t.app.inject({ method: 'PUT', url: '/api/admin/whatsapp/delivery', cookies: admin, payload: { mode, testRecipients } });
  const sign = (raw: string) => `sha256=${createHmac('sha256', META_ENV.META_APP_SECRET).update(raw).digest('hex')}`;
  const webhook = async (body: object) => {
    const raw = JSON.stringify(body);
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': sign(raw) },
      payload: raw,
    });
    await t.app.whatsapp.idle();
    return res;
  };
  let inId = 0;
  const say = (from: string, text: string) =>
    webhook({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: META_ENV.META_PHONE_NUMBER_ID }, contacts: [{ wa_id: from, profile: { name: 'Owner' } }], messages: [{ id: `wamid.in${++inId}`, from, type: 'text', text: { body: text } }] } }] }],
    });
  return { t, admin, staff, setDelivery, webhook, say };
}

describe('test mode: automatic messages only reach the listed numbers', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  let meta: ReturnType<typeof fakeMeta>;
  beforeEach(async () => {
    meta = fakeMeta();
    s = await setup();
  });
  afterEach(async () => {
    await s.t.close();
    vi.unstubAllGlobals();
  });

  it('starts in test mode with nobody on the list, so nothing is sent', async () => {
    const overview = (await s.t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/overview', cookies: s.admin })).json();
    expect(overview.policy).toEqual({ mode: 'TEST', testRecipients: [] });
    await s.say(MY_PHONE, 'hi');
    expect(meta.sends()).toHaveLength(0);
    const [out] = await s.t.db.select().from(waMessages).where(eq(waMessages.direction, 'OUT'));
    expect(out).toMatchObject({ status: 'SKIPPED', error: 'NOT_ON_TEST_LIST' });
  });

  it('the owner’s number gets replies; anyone else is held back', async () => {
    expect((await s.setDelivery('TEST', ['98765 00001'])).statusCode).toBe(200);
    await s.say(MY_PHONE, 'hi');
    expect(meta.sends()).toHaveLength(1);
    expect(meta.sends()[0]!.body).toMatchObject({ to: MY_PHONE });

    await s.say(STRANGER, 'hi');
    expect(meta.sends()).toHaveLength(1);
    const held = await s.t.db.select().from(waMessages).where(eq(waMessages.phone, '+919876500099'));
    expect(held.find((m) => m.direction === 'OUT')).toMatchObject({ status: 'SKIPPED', error: 'NOT_ON_TEST_LIST' });
  });

  it('a walk-in who agreed to updates is not messaged unless on the list', async () => {
    await s.setDelivery('TEST', ['9876500001']);
    const walkIn = (phone: string) =>
      s.t.app.inject({ method: 'POST', url: '/api/tokens', cookies: s.staff, payload: { phone, partySize: 2, sharing: false, whatsappUpdates: { language: 'en' } } });
    await walkIn('9876500077');
    await s.t.app.whatsapp.idle();
    expect(meta.sends()).toHaveLength(0);

    await walkIn('9876500001');
    await s.t.app.whatsapp.idle();
    expect(meta.sends()).toHaveLength(1);
    expect(meta.sends()[0]!.body).toMatchObject({ to: MY_PHONE, type: 'template', template: { name: 'arya_token_registered' } });
  });

  it('live mode sends to every customer', async () => {
    await s.setDelivery('LIVE', []);
    await s.say(STRANGER, 'hi');
    expect(meta.sends()).toHaveLength(1);
  });

  it('the switch is admin-only, checks numbers, and is recorded', async () => {
    const asStaff = await s.t.app.inject({ method: 'PUT', url: '/api/admin/whatsapp/delivery', cookies: s.staff, payload: { mode: 'LIVE', testRecipients: [] } });
    expect(asStaff.statusCode).toBe(403);
    const bad = await s.setDelivery('TEST', ['12345']);
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toContain('12345');

    const ok = await s.setDelivery('TEST', ['+91 98765 00001', '098765 00001', '9876500002']);
    expect(ok.json().policy).toEqual({ mode: 'TEST', testRecipients: ['+919876500001', '+919876500002'] });
    const [audit] = await s.t.db.select().from(auditEvents).where(eq(auditEvents.action, 'WHATSAPP_DELIVERY_CHANGED'));
    // Only the last 4 digits go in the audit log.
    expect(audit!.details).toEqual({ mode: 'TEST', testRecipients: ['0001', '0002'] });
  });

  it('message log shows each message with its delivery status', async () => {
    await s.setDelivery('TEST', ['9876500001']);
    await s.say(MY_PHONE, 'hi');
    await s.webhook({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: META_ENV.META_PHONE_NUMBER_ID }, statuses: [{ id: 'wamid.1', status: 'read', recipient_id: MY_PHONE }] } }] }],
    });
    const { messages } = (await s.t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/messages', cookies: s.admin })).json();
    expect(messages[0]).toMatchObject({ direction: 'OUT', phone: '+919876500001', status: 'SENT', deliveryStatus: 'read' });
    expect(messages[1]).toMatchObject({ direction: 'IN', text: 'hi', status: 'RECEIVED' });
  });

  it('delivery ticks never go backwards when Meta’s receipts arrive out of order', async () => {
    await s.setDelivery('TEST', ['9876500001']);
    await s.say(MY_PHONE, 'hi');
    const receipt = (status: string, errors?: object[]) =>
      s.webhook({
        object: 'whatsapp_business_account',
        entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: META_ENV.META_PHONE_NUMBER_ID }, statuses: [{ id: 'wamid.1', status, recipient_id: MY_PHONE, ...(errors ? { errors } : {}) }] } }] }],
      });
    const delivery = async () => (await s.t.db.select().from(waMessages).where(eq(waMessages.providerMessageId, 'wamid.1')))[0]!.deliveryStatus;

    await receipt('read');
    await receipt('delivered'); // late
    await receipt('sent'); // later still
    expect(await delivery()).toBe('read');

    // A failure is always shown.
    await receipt('failed', [{ code: 131026, title: 'Message undeliverable' }]);
    expect(await delivery()).toBe('failed');
    await receipt('delivered');
    expect(await delivery()).toBe('failed');
  });

  it('ticks move forward normally: sent → delivered → read', async () => {
    await s.setDelivery('TEST', ['9876500001']);
    await s.say(MY_PHONE, 'hi');
    const receipt = (status: string) =>
      s.webhook({
        object: 'whatsapp_business_account',
        entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: META_ENV.META_PHONE_NUMBER_ID }, statuses: [{ id: 'wamid.1', status, recipient_id: MY_PHONE }] } }] }],
      });
    const delivery = async () => (await s.t.db.select().from(waMessages).where(eq(waMessages.providerMessageId, 'wamid.1')))[0]!.deliveryStatus;
    for (const status of ['sent', 'delivered', 'read']) {
      await receipt(status);
      expect(await delivery()).toBe(status);
    }
  });
});

describe('walk-in welcome message', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  let meta: ReturnType<typeof fakeMeta>;
  beforeEach(async () => {
    meta = fakeMeta();
    s = await setup();
    await s.setDelivery('TEST', ['9876500001']);
  });
  afterEach(async () => {
    await s.t.close();
    vi.unstubAllGlobals();
  });

  const walkIn = async (sharing: boolean, partySize = 2) => {
    // The owner wrote to the bot recently, so the welcome goes as a normal message with the full text.
    await s.say(MY_PHONE, 'hi');
    const before = meta.sends().length;
    const res = await s.t.app.inject({
      method: 'POST',
      url: '/api/tokens',
      cookies: s.staff,
      payload: { phone: '9876500001', partySize, sharing, whatsappUpdates: { language: 'en' } },
    });
    expect(res.statusCode).toBe(201);
    await s.t.app.whatsapp.idle();
    const sent = meta.sends().slice(before);
    expect(sent).toHaveLength(1);
    return JSON.stringify(sent[0]!.body);
  };

  it('says "Sharing: Yes" when the walk-in agreed to share', async () => {
    const text = await walkIn(true);
    expect(text).toContain('Sharing: Yes');
    expect(text).not.toContain('Sharing: No');
  });

  it('says "Sharing: No" when the walk-in wants their own table', async () => {
    const text = await walkIn(false);
    expect(text).toContain('Sharing: No');
  });
});

describe('WhatsApp account check', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows which number is connected', async () => {
    const meta = fakeMeta();
    const s = await setup();
    const o = (await s.t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/overview', cookies: s.admin })).json();
    expect(o.account).toEqual({ ok: true, phoneNumber: '+1 555-010-0000', name: 'Test Number', quality: 'GREEN' });
    expect(o.templates).toMatchObject({ ok: false, error: expect.stringContaining('META_BUSINESS_ACCOUNT_ID') });
    // The token is sent to Meta in the header only, never in the address or the answer.
    expect(meta.calls[0]!.url).toBe('https://graph.facebook.com/v25.0/1234567890?fields=display_phone_number,verified_name,quality_rating');
    expect(JSON.stringify(o)).not.toContain('test-token');
    await s.t.close();
  });

  it('explains an expired access token', async () => {
    fakeMeta({ tokenExpired: true });
    const s = await setup();
    const o = (await s.t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/overview', cookies: s.admin })).json();
    expect(o.account.ok).toBe(false);
    expect(o.account.error).toContain('access token has expired');
    await s.t.close();
  });

  it('lists approval status for each of our templates in both languages', async () => {
    fakeMeta({
      templates: [
        { name: 'arya_table_ready', language: 'en', status: 'APPROVED' },
        { name: 'arya_table_ready', language: 'ta', status: 'PENDING' },
        { name: 'hello_world', language: 'en_US', status: 'APPROVED' },
      ],
    });
    const s = await setup({ ...META_ENV, META_BUSINESS_ACCOUNT_ID: '987654321' });
    const o = (await s.t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/overview', cookies: s.admin })).json();
    expect(o.templates.ok).toBe(true);
    expect(o.templates.list).toHaveLength(8);
    expect(o.templates.list).toContainEqual({ name: 'arya_table_ready', language: 'en', status: 'APPROVED', rejectedReason: null });
    expect(o.templates.list).toContainEqual({ name: 'arya_table_ready', language: 'ta', status: 'PENDING', rejectedReason: null });
    expect(o.templates.list).toContainEqual({ name: 'arya_token_cancelled', language: 'ta', status: 'NOT_CREATED', rejectedReason: null });
    await s.t.close();
  });

  it('adds a hint when a number is not on Meta’s test recipient list', () => {
    expect(describeMetaError(400, { code: 131030, message: 'Recipient phone number not in allowed list' })).toContain('test recipient list');
  });
});

describe('simulator', () => {
  it('is not limited by test mode (nothing real is sent)', async () => {
    const s = await setup({});
    const sim = await s.t.app.inject({ method: 'POST', url: '/api/simulator/messages', cookies: s.staff, payload: { phone: '9876500099', text: 'hi' } });
    expect(sim.statusCode).toBe(200);
    await s.t.app.whatsapp.idle();
    const [out] = await s.t.db.select().from(waMessages).where(eq(waMessages.direction, 'OUT'));
    expect(out!.status).toBe('SENT');
    const o = (await s.t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/overview', cookies: s.admin })).json();
    expect(o).toMatchObject({ mode: 'simulator', account: null, templates: null });
    await s.t.close();
  });
});
