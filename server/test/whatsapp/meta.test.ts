import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config.js';
import { customers, waMessages } from '../../src/db/schema.js';
import { setDeliveryPolicy } from '../../src/whatsapp/delivery.js';
import { MetaCloudGateway } from '../../src/whatsapp/gateway.js';
import { renderTemplate, TEMPLATES } from '../../src/whatsapp/templates.js';
import { ID } from '../../src/whatsapp/texts.js';
import { createTestApp, createUser, sessionCookie } from '../helpers.js';

const META_ENV = {
  WHATSAPP_MODE: 'meta',
  META_ACCESS_TOKEN: 'test-token',
  META_PHONE_NUMBER_ID: '1234567890',
  META_APP_SECRET: 'test-app-secret',
  META_VERIFY_TOKEN: 'my-verify-word',
};

describe('message format sent to WhatsApp', () => {
  it('plain text', () => {
    expect(MetaCloudGateway.payload('+919876500001', { text: 'Hello' })).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919876500001',
      type: 'text',
      text: { body: 'Hello', preview_url: false },
    });
  });

  it('reply buttons', () => {
    const p = MetaCloudGateway.payload('+919876500001', { text: 'Pick', buttons: [{ id: 'a', title: 'A' }] });
    expect(p).toMatchObject({ type: 'interactive', interactive: { type: 'button', body: { text: 'Pick' }, action: { buttons: [{ type: 'reply', reply: { id: 'a', title: 'A' } }] } } });
  });

  it('a list', () => {
    const p = MetaCloudGateway.payload('+919876500001', { text: 'Menu', list: { button: 'Open', rows: [{ id: 'r', title: 'Row', description: 'd' }] } });
    expect(p).toMatchObject({ interactive: { type: 'list', action: { button: 'Open', sections: [{ rows: [{ id: 'r', title: 'Row', description: 'd' }] }] } } });
  });

  it('a template with its values', () => {
    const p = MetaCloudGateway.templatePayload('+919876500001', { name: 'arya_table_ready', language: 'ta', params: ['12', 'மேஜை 5'] });
    expect(p).toMatchObject({
      type: 'template',
      template: { name: 'arya_table_ready', language: { code: 'ta' }, components: [{ type: 'body', parameters: [{ type: 'text', text: '12' }, { type: 'text', text: 'மேஜை 5' }] }] },
    });
  });

  it('templates fill in their values, in both languages', () => {
    expect(renderTemplate({ name: 'arya_table_ready', language: 'en', params: ['12', 'Table 5'] })).toBe(
      'Token 12: your table is ready — Table 5. Please come to the entrance and show this message.',
    );
    for (const t of Object.values(TEMPLATES)) {
      for (const lang of ['en', 'ta'] as const) {
        const placeholders = new Set(t.text[lang].match(/\{\{\d+\}\}/g));
        expect(placeholders.size).toBe(t.params.length);
      }
    }
  });

  it('reports Meta errors clearly', async () => {
    const gw = new MetaCloudGateway({ accessToken: 't', phoneNumberId: '1', graphVersion: 'v25.0' }, (async () =>
      new Response(JSON.stringify({ error: { message: 'Recipient not in allowed list', code: 131030 } }), { status: 400 })) as typeof fetch);
    await expect(gw.send('+919876500001', { text: 'x' })).rejects.toThrow('WhatsApp API 400 (code 131030): Recipient not in allowed list');
  });
});

describe('settings', () => {
  it('refuses to start in Meta mode without the keys', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x/y', WHATSAPP_MODE: 'meta' })).toThrow(/META_ACCESS_TOKEN: required/);
  });
  it('refuses real email without Gmail details', () => {
    expect(() => loadConfig({ DATABASE_URL: 'postgres://x/y', MAIL_MODE: 'smtp' })).toThrow(/SMTP_USER: required/);
  });
});

describe('with Meta WhatsApp switched on (fake Meta server)', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let staff: Record<string, string>;
  let admin: Record<string, string>;
  let sent: { url: string; body: Record<string, unknown> }[];
  let nextId = 0;

  beforeEach(async () => {
    sent = [];
    nextId = 0;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ messages: [{ id: `wamid.${++nextId}` }] }), { status: 200 });
    });
    t = await createTestApp(META_ENV);
    // These tests are about sending; test-mode limits are covered in delivery.test.ts.
    await setDeliveryPolicy(t.db, { mode: 'LIVE', testRecipients: [] });
    await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
    await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
    const login = async (email: string) =>
      sessionCookie(await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } }));
    staff = await login('staff@test.local');
    admin = await login('admin@test.local');
  });
  afterEach(async () => {
    await t.close();
    vi.unstubAllGlobals();
  });

  const sign = (raw: string) => `sha256=${createHmac('sha256', META_ENV.META_APP_SECRET).update(raw).digest('hex')}`;
  const webhook = (body: object, signature?: string) => {
    const raw = JSON.stringify(body);
    return t.app.inject({
      method: 'POST',
      url: '/api/whatsapp/webhook',
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature ?? sign(raw) },
      payload: raw,
    });
  };
  const incoming = (id: string, from: string, message: object, name = 'Priya') => ({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { contacts: [{ wa_id: from, profile: { name } }], messages: [{ id, from, ...message }] } }] }],
  });

  it('answers Meta’s one-time webhook check only with the right verify word', async () => {
    const ok = await t.app.inject({ method: 'GET', url: '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=my-verify-word&hub.challenge=12345' });
    expect(ok.statusCode).toBe(200);
    expect(ok.body).toBe('12345');
    const bad = await t.app.inject({ method: 'GET', url: '/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1' });
    expect(bad.statusCode).toBe(403);
  });

  it('refuses webhook calls without a valid signature', async () => {
    const body = incoming('wamid.in1', '919876500001', { type: 'text', text: { body: 'hi' } });
    expect((await webhook(body, 'sha256=deadbeef')).statusCode).toBe(401);
    expect((await t.app.inject({ method: 'POST', url: '/api/whatsapp/webhook', headers: { 'content-type': 'application/json' }, payload: JSON.stringify(body) })).statusCode).toBe(401);
    expect(sent).toHaveLength(0);
  });

  it('a customer messages; the bot answers through Meta, and a repeated webhook is ignored', async () => {
    const body = incoming('wamid.in2', '919876500001', { type: 'text', text: { body: 'hi' } });
    expect((await webhook(body)).statusCode).toBe(200);
    await t.app.whatsapp.idle();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('https://graph.facebook.com/v25.0/1234567890/messages');
    expect(sent[0]!.body).toMatchObject({ to: '919876500001', type: 'interactive', interactive: { type: 'button' } });

    const [customer] = await t.db.select().from(customers);
    expect(customer).toMatchObject({ phone: '+919876500001', profileName: 'Priya' });
    const [out] = await t.db.select().from(waMessages).where(eq(waMessages.direction, 'OUT'));
    expect(out).toMatchObject({ status: 'SENT', providerMessageId: 'wamid.1' });

    await webhook(body); // Meta retries the same message
    await t.app.whatsapp.idle();
    expect(sent).toHaveLength(1);
  });

  it('button and list taps come back as replies the bot understands', async () => {
    await webhook(incoming('wamid.in3', '919876500002', { type: 'text', text: { body: 'hi' } }));
    await webhook(incoming('wamid.in4', '919876500002', { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: ID.LANG_EN, title: 'English' } } }));
    await t.app.whatsapp.idle();
    expect(sent.at(-1)!.body).toMatchObject({ interactive: { type: 'list' } }); // the menu
    await webhook(incoming('wamid.in5', '919876500002', { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: ID.REGISTER, title: 'Join the queue' } } }));
    await t.app.whatsapp.idle();
    expect(JSON.stringify(sent.at(-1)!.body)).toContain('How many people');
  });

  it('records delivery receipts and failures', async () => {
    await webhook(incoming('wamid.in6', '919876500003', { type: 'text', text: { body: 'hi' } }));
    await t.app.whatsapp.idle();
    const statuses = (s: object) => ({ entry: [{ changes: [{ field: 'messages', value: { statuses: [s] } }] }] });
    await webhook(statuses({ id: 'wamid.1', status: 'delivered' }));
    let [out] = await t.db.select().from(waMessages).where(eq(waMessages.providerMessageId, 'wamid.1'));
    expect(out!.deliveryStatus).toBe('delivered');
    await webhook(statuses({ id: 'wamid.1', status: 'failed', errors: [{ code: 131026, title: 'Message undeliverable' }] }));
    [out] = await t.db.select().from(waMessages).where(eq(waMessages.providerMessageId, 'wamid.1'));
    expect(out).toMatchObject({ deliveryStatus: 'failed', error: '131026 Message undeliverable' });
  });

  it('a walk-in who agrees gets template messages: token confirmation, then table ready', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/tokens',
      cookies: staff,
      payload: { phone: '9840000001', partySize: 4, sharing: false, whatsappUpdates: { language: 'ta' } },
    });
    expect(res.statusCode, res.body).toBe(201);
    await t.app.whatsapp.idle();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ to: '919840000001', type: 'template', template: { name: 'arya_token_registered', language: { code: 'ta' } } });
    const [c] = await t.db.select().from(customers);
    expect(c!.templateConsentAt).not.toBeNull(); // consent recorded

    const tokenId = res.json().token.id;
    await t.app.inject({ method: 'POST', url: '/api/allocations', cookies: staff, payload: { items: [{ tokenId, placements: [{ tableId: 1, placement: 'WHOLE' }] }] } });
    await t.app.whatsapp.idle();
    expect(sent.at(-1)!.body).toMatchObject({ type: 'template', template: { name: 'arya_table_ready', components: [{ parameters: [{ text: '1' }, { text: 'மேஜை 1' }] }] } });
  });

  it('a walk-in who did not agree gets nothing', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/tokens', cookies: staff, payload: { phone: '9840000002', partySize: 4, sharing: false } });
    await t.app.inject({ method: 'POST', url: '/api/allocations', cookies: staff, payload: { items: [{ tokenId: res.json().token.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] } });
    await t.app.whatsapp.idle();
    expect(sent).toHaveLength(0);
  });

  it('admin test message uses Meta’s ready-made hello_world template', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/admin/whatsapp/test', cookies: admin, payload: { phone: '98765 00009' } });
    expect(res.statusCode, res.body).toBe(200);
    expect(sent[0]!.body).toMatchObject({ to: '919876500009', template: { name: 'hello_world', language: { code: 'en_US' } } });
    const conn = (await t.app.inject({ method: 'GET', url: '/api/admin/connections', cookies: admin })).json();
    expect(conn).toMatchObject({ whatsapp: 'meta', graphVersion: 'v25.0', mail: 'dev' });
  });

  it('the simulator is switched off when real WhatsApp is on', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/simulator/messages', cookies: staff, payload: { phone: '9876500001', text: 'hi' } });
    expect(res.statusCode).toBe(404);
  });
});
