import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { devMail, tokens, waMessages } from '../src/db/schema.js';
import { ID } from '../src/whatsapp/texts.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: Record<string, string>;
let staff: Record<string, string>;
let adminId: string;

const login = (email: string, password = 'correct-horse') =>
  t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });

beforeEach(async () => {
  t = await createTestApp();
  adminId = (await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' })).id;
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
  admin = sessionCookie(await login('admin@test.local'));
  staff = sessionCookie(await login('staff@test.local'));
});
afterEach(async () => t.close());

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, cookies = admin) =>
  t.app.inject({ method, url: `/api${url}`, payload, cookies });

const floor = async () => (await call('GET', '/floor')).json();

describe('admin-only access (Q46, Q47)', () => {
  it('staff cannot reach any admin screen', async () => {
    for (const [method, url] of [
      ['GET', '/admin/staff'],
      ['GET', '/admin/settings'],
      ['POST', '/admin/emergency'],
      ['GET', '/admin/audit'],
      ['GET', '/admin/day'],
      ['POST', '/admin/tables'],
    ] as const) {
      const res = await call(method, url, {}, staff);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
    }
  });
});

describe('staff accounts (Q47–Q49)', () => {
  it('admin adds a staff member who must set their own password at first sign-in', async () => {
    const res = await call('POST', '/admin/staff', { name: 'Ravi', email: 'Ravi@Test.Local', role: 'STAFF', temporaryPassword: 'temp-pass-1' });
    expect(res.statusCode, res.body).toBe(201);
    const signIn = await login('ravi@test.local', 'temp-pass-1');
    expect(signIn.json().user).toMatchObject({ name: 'Ravi', role: 'STAFF', mustChangePassword: true });
  });

  it('refuses a duplicate email', async () => {
    const res = await call('POST', '/admin/staff', { name: 'X', email: 'staff@test.local', role: 'STAFF', temporaryPassword: 'temp-pass-1' });
    expect(res.statusCode).toBe(409);
  });

  it('deactivating signs the person out at once and blocks sign-in', async () => {
    const list = (await call('GET', '/admin/staff')).json().staff as { id: string; email: string }[];
    const s = list.find((u) => u.email === 'staff@test.local')!;
    await call('PATCH', `/admin/staff/${s.id}`, { active: false });
    expect((await call('GET', '/auth/me', undefined, staff)).statusCode).toBe(401);
    expect((await login('staff@test.local')).statusCode).toBe(401);
  });

  it('an admin cannot deactivate themselves, and the last admin cannot be removed', async () => {
    expect((await call('PATCH', `/admin/staff/${adminId}`, { active: false })).statusCode).toBe(409);
    expect((await call('PATCH', `/admin/staff/${adminId}`, { role: 'STAFF' })).statusCode).toBe(409);
  });

  it('admin password reset forces a change at next sign-in and signs out old sessions', async () => {
    const s = ((await call('GET', '/admin/staff')).json().staff as { id: string; email: string }[]).find((u) => u.email === 'staff@test.local')!;
    await call('POST', `/admin/staff/${s.id}/reset-password`, { temporaryPassword: 'fresh-temp-9' });
    expect((await call('GET', '/auth/me', undefined, staff)).statusCode).toBe(401);
    expect((await login('staff@test.local', 'fresh-temp-9')).json().user.mustChangePassword).toBe(true);
  });
});

describe('forgotten password by email (Q49, development mailer)', () => {
  const linkToken = async () => {
    const [mail] = await t.db.select().from(devMail);
    return /reset=([\w-]+)/.exec(mail!.body)![1]!;
  };

  it('emails a one-time link that sets a new password', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email: 'staff@test.local' } });
    expect(res.statusCode).toBe(200);
    const token = await linkToken();

    const reset = await t.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, newPassword: 'brand-new-pass' } });
    expect(reset.statusCode, reset.body).toBe(200);
    expect((await login('staff@test.local', 'brand-new-pass')).statusCode).toBe(200);
    expect((await call('GET', '/auth/me', undefined, staff)).statusCode).toBe(401); // old session ended

    const again = await t.app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token, newPassword: 'another-pass-1' } });
    expect(again.statusCode).toBe(400);
  });

  it('gives the same answer for unknown emails and sends nothing', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email: 'nobody@test.local' } });
    expect(res.statusCode).toBe(200);
    expect(await t.db.select().from(devMail)).toHaveLength(0);
  });

  it('the dev email page shows the email to the admin only', async () => {
    await t.app.inject({ method: 'POST', url: '/api/auth/forgot', payload: { email: 'staff@test.local' } });
    expect((await call('GET', '/admin/dev-mail')).json().mail).toHaveLength(1);
    expect((await call('GET', '/admin/dev-mail', undefined, staff)).statusCode).toBe(403);
  });
});

describe('settings and table inventory (Q47)', () => {
  it('switching sharing off is reflected on the floor', async () => {
    await call('PATCH', '/admin/settings', { sharingEnabled: false });
    expect((await floor()).sharingEnabled).toBe(false);
  });

  it('opening hours must be HH:MM', async () => {
    expect((await call('PATCH', '/admin/settings', { openingHours: { open: '6am', close: '22:30' } })).statusCode).toBe(400);
    expect((await call('PATCH', '/admin/settings', { openingHours: { open: '06:30', close: '22:00' } })).statusCode).toBe(200);
  });

  it('adds a table, refuses a duplicate number', async () => {
    expect((await call('POST', '/admin/tables', { number: 21, capacity: 6 })).statusCode).toBe(201);
    expect((await call('POST', '/admin/tables', { number: 21, capacity: 4 })).statusCode).toBe(409);
    const f = await floor();
    expect(f.tables.map((x: { number: number }) => x.number)).toContain(21);
  });

  it('takes an empty table out of use and back; refuses while in use', async () => {
    const w = (await call('POST', '/tokens', { phone: '9840000001', partySize: 4, sharing: false }, staff)).json().token;
    await call('POST', '/allocations', { items: [{ tokenId: w.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] }, staff);
    expect((await call('POST', '/admin/tables/1/active', { active: false })).statusCode).toBe(409);

    expect((await call('POST', '/admin/tables/2/active', { active: false })).statusCode).toBe(200);
    let f = await floor();
    expect(f.tables.find((x: { number: number }) => x.number === 2).status).toBe('INACTIVE');
    await call('POST', '/admin/tables/2/active', { active: true });
    f = await floor();
    expect(f.tables.find((x: { number: number }) => x.number === 2).status).toBe('AVAILABLE');
  });
});

describe('closing the queue and emergencies (Q57–Q60)', () => {
  async function whatsappCustomer(phone: string) {
    for (const input of [{ text: 'hi' }, { replyId: ID.LANG_EN }, { text: 'register' }, { replyId: ID.SIZE(4) }, { replyId: ID.CONFIRM }]) {
      await t.app.whatsapp.receive({ phone, profileName: 'Test', ...input });
    }
  }

  it('a closed queue refuses new tokens; existing customers are untouched', async () => {
    await call('POST', '/tokens', { phone: '9840000002', partySize: 2, sharing: false }, staff);
    await call('POST', '/admin/queue/close');
    const res = await call('POST', '/tokens', { phone: '9840000003', partySize: 2, sharing: false }, staff);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('QUEUE_CLOSED');
    expect((await floor()).queue).toHaveLength(1);

    await call('POST', '/admin/queue/open');
    expect((await call('POST', '/tokens', { phone: '9840000003', partySize: 2, sharing: false }, staff)).statusCode).toBe(201);
  });

  it('emergency: no new tokens, every WhatsApp customer is told, nothing is released', async () => {
    await whatsappCustomer('9876500001');
    await whatsappCustomer('9876500002');
    const [first] = await t.db.select().from(tokens).where(eq(tokens.phone, '+919876500001'));
    await call('POST', '/allocations', { items: [{ tokenId: first!.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] }, staff);
    await t.app.whatsapp.idle();

    const res = await call('POST', '/admin/emergency', { reason: 'Power cut' });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().notified).toBe(2);

    const notices = await t.db.select().from(waMessages).where(eq(waMessages.kind, 'EMERGENCY'));
    expect(notices.map((n) => (n.body as { text: string }).text).sort()).toEqual([
      'Important: Nagerkovil Arya Bhavan is closed because of an emergency.\nYour token 1 (Table ready) is kept.\nPlease speak to our staff at the entrance for help.',
      'Important: Nagerkovil Arya Bhavan is closed because of an emergency.\nYour token 2 (Waiting) is kept.\nPlease speak to our staff at the entrance for help.',
    ]);
    expect(notices.every((n) => n.status === 'SENT')).toBe(true);

    const f = await floor();
    expect(f.operatingMode).toBe('EMERGENCY');
    expect(f.tables[0].status).toBe('HELD'); // nothing released automatically
    expect(f.queue).toHaveLength(1);
    expect((await call('POST', '/tokens', { phone: '9840000004', partySize: 2, sharing: false }, staff)).statusCode).toBe(409);
    expect((await call('POST', '/admin/queue/open')).statusCode).toBe(409); // must use Reopen

    // WhatsApp registration is refused with the emergency message.
    await t.app.whatsapp.receive({ phone: '9876500003', text: 'hi' });
    await t.app.whatsapp.receive({ phone: '9876500003', replyId: ID.LANG_EN });
    await t.app.whatsapp.receive({ phone: '9876500003', text: 'register' });
    const [last] = await t.db.select().from(waMessages).where(eq(waMessages.phone, '+919876500003')).orderBy(waMessages.id).then((r) => r.slice(-1));
    expect((last!.body as { text: string }).text).toContain('temporarily closed');

    expect((await call('POST', '/admin/reopen')).statusCode).toBe(200);
    expect((await floor()).operatingMode).toBe('OPEN');
    expect((await call('POST', '/tokens', { phone: '9840000004', partySize: 2, sharing: false }, staff)).statusCode).toBe(201);
  });
});

describe('end of day (Q61)', () => {
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  it('lists active tokens and refuses to close until they are resolved', async () => {
    const w = (await call('POST', '/tokens', { phone: '9840000005', partySize: 2, sharing: false }, staff)).json().token;
    const res = await call('POST', '/admin/day/close', { date: today() });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'UNRESOLVED_TOKENS', tokens: [{ number: w.number, status: 'WAITING' }] });

    await call('POST', `/tokens/${w.id}/cancel`, { reason: 'Left' }, staff);
    const closed = await call('POST', '/admin/day/close', { date: today() });
    expect(closed.statusCode, closed.body).toBe(200);
    expect(closed.json().summary).toMatchObject({ tokens: 1, cancelled: 1, walkIn: 1 });
    expect((await call('POST', '/admin/day/close', { date: today() })).statusCode).toBe(409);
  });
});

describe('audit log (Q31, Q47)', () => {
  it('filters by token number and action', async () => {
    const w = (await call('POST', '/tokens', { phone: '9840000006', partySize: 4, sharing: false }, staff)).json().token;
    await call('POST', '/tokens', { phone: '9840000007', partySize: 2, sharing: false }, staff);
    await call('POST', '/allocations', { items: [{ tokenId: w.id, placements: [{ tableId: 1, placement: 'WHOLE' }] }] }, staff);

    const byToken = (await call('GET', `/admin/audit?tokenNumber=${w.number}`)).json().events as { action: string; actor: string }[];
    expect(byToken.map((e) => e.action).sort()).toEqual(['TABLE_ALLOCATED', 'TOKEN_REGISTERED']);
    expect(byToken.every((e) => e.actor === 'staff')).toBe(true);

    const byAction = (await call('GET', '/admin/audit?action=TOKEN_REGISTERED')).json().events;
    expect(byAction).toHaveLength(2);
  });
});
