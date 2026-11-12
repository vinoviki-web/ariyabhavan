import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { io as connect } from 'socket.io-client';
import { allocations, auditEvents, settings, tokens, waMessages } from '../src/db/schema.js';
import { StaffPresence } from '../src/presence.js';
import { ID } from '../src/whatsapp/texts.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;
let staff: Record<string, string>;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
  staff = sessionCookie(
    await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'staff@test.local', password: 'correct-horse' } }),
  );
});
afterEach(async () => t.close());

const call = (method: 'GET' | 'POST', url: string, payload?: object) =>
  t.app.inject({ method, url: `/api${url}`, payload, cookies: staff });
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const floor = async () => (await call('GET', '/floor')).json();
const paper = (over: Record<string, unknown>) =>
  call('POST', '/offline-entries', { paperRef: 'P-01', arrivedAt: minutesAgo(30), phone: '9840011111', partySize: 2, sharing: false, outcome: { kind: 'WAITING' }, ...over });

async function whatsappToken(phone: string) {
  for (const input of [{ text: 'hi' }, { replyId: ID.LANG_EN }, { text: 'register' }, { replyId: ID.SIZE(4) }, { replyId: ID.CONFIRM }]) {
    await t.app.whatsapp.receive({ phone, profileName: 'Test', ...input });
  }
  const [row] = await t.db.select().from(tokens).where(eq(tokens.phone, `+91${phone}`));
  return row!;
}

describe('typing paper entries back in (Q66, Q67)', () => {
  it('a waiting paper customer joins the queue in their real arrival order', async () => {
    await call('POST', '/tokens', { phone: '9840000001', partySize: 2, sharing: false });
    const res = await paper({ arrivedAt: minutesAgo(20) });
    expect(res.statusCode, res.body).toBe(201);
    const f = await floor();
    expect(f.queue.map((q: { source: string }) => q.source)).toEqual(['OFFLINE', 'WALKIN']);
    const [row] = await t.db.select().from(tokens).where(eq(tokens.source, 'OFFLINE'));
    expect(row).toMatchObject({ paperRef: 'P-01', status: 'WAITING' });
    const [audit] = await t.db.select().from(auditEvents).where(eq(auditEvents.action, 'TOKEN_REGISTERED_OFFLINE'));
    expect(audit!.actorId).not.toBeNull(); // records who typed it in
  });

  it('a paper customer still eating is seated on a table that is free in the system, with the paper times', async () => {
    const seatedAt = minutesAgo(15);
    const res = await paper({ partySize: 4, outcome: { kind: 'SEATED', placements: [{ tableId: 3, placement: 'WHOLE' }], seatedAt } });
    expect(res.statusCode, res.body).toBe(201);
    const f = await floor();
    expect(f.tables.find((x: { number: number }) => x.number === 3).status).toBe('OCCUPIED');
    const [row] = await t.db.select().from(tokens);
    expect(row!.status).toBe('SEATED');
    expect(row!.seatedAt!.toISOString()).toBe(seatedAt);
  });

  it('refuses to seat a paper customer on a table that is taken in the system, and saves nothing', async () => {
    const w = (await call('POST', '/tokens', { phone: '9840000002', partySize: 4, sharing: false })).json().token;
    await call('POST', '/allocations', { items: [{ tokenId: w.id, placements: [{ tableId: 3, placement: 'WHOLE' }] }] });
    const res = await paper({ partySize: 4, outcome: { kind: 'SEATED', placements: [{ tableId: 3, placement: 'WHOLE' }], seatedAt: minutesAgo(10) } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('TABLE_CONFLICT');
    expect(await t.db.select().from(tokens).where(eq(tokens.source, 'OFFLINE'))).toHaveLength(0);
  });

  it('someone who already ate and left is kept as history only, and counts in the day report', async () => {
    const res = await paper({
      partySize: 3,
      outcome: { kind: 'LEFT', placements: [{ tableId: 5, placement: 'WHOLE' }], seatedAt: minutesAgo(60), leftAt: minutesAgo(20) },
      arrivedAt: minutesAgo(70),
    });
    expect(res.statusCode, res.body).toBe(201);
    const f = await floor();
    expect(f.tables.find((x: { number: number }) => x.number === 5).status).toBe('AVAILABLE');
    expect(f.queue).toHaveLength(0);
    const [alloc] = await t.db.select().from(allocations);
    expect(alloc).toMatchObject({ tableId: 5, endReason: 'COMPLETED' });
  });

  it('someone who left without being seated is recorded as cancelled', async () => {
    await paper({ outcome: { kind: 'CANCELLED', at: minutesAgo(5) } });
    const [row] = await t.db.select().from(tokens);
    expect(row).toMatchObject({ status: 'CANCELLED', cancelReason: 'Left before being seated (paper)' });
  });

  it('the same paper row cannot be typed in twice', async () => {
    await paper({});
    const again = await paper({ phone: '9840022222' });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: 'PAPER_REF_ALREADY_ENTERED', tokenNumber: 1 });
  });

  it('checks the times make sense', async () => {
    expect((await paper({ arrivedAt: new Date(Date.now() + 3_600_000).toISOString() })).statusCode).toBe(400);
    expect((await paper({ outcome: { kind: 'LEFT', placements: [], seatedAt: minutesAgo(10), leftAt: minutesAgo(20) } })).statusCode).toBe(400);
  });
});

describe('duplicates: the same customer on paper and in the system (Q66)', () => {
  it('shows both and suggests keeping whoever joined first; keeping the system token skips the paper row', async () => {
    await whatsappToken('9876500001');
    await t.db.update(tokens).set({ queuedAt: new Date(Date.now() - 10 * 60_000) }); // joined on WhatsApp 10 min ago
    const res = await paper({ phone: '9876500001', arrivedAt: minutesAgo(5) }); // came to the door 5 min ago
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'POSSIBLE_DUPLICATE', suggestion: 'KEEP_EXISTING', existing: { number: 1, source: 'WHATSAPP' } });

    const keep = await paper({ phone: '9876500001', resolveDuplicate: 'KEEP_EXISTING' });
    expect(keep.json()).toEqual({ skipped: true, keptTokenNumber: 1 });
    expect(await t.db.select().from(tokens)).toHaveLength(1);
  });

  it('keeping the paper entry cancels the system token as a duplicate, without a confusing WhatsApp message', async () => {
    const wa = await whatsappToken('9876500002');
    const earlier = new Date(wa.queuedAt.getTime() - 10 * 60_000).toISOString();
    const res = await paper({ phone: '9876500002', arrivedAt: earlier, resolveDuplicate: 'KEEP_PAPER' });
    expect(res.statusCode, res.body).toBe(201);
    const [old] = await t.db.select().from(tokens).where(eq(tokens.id, wa.id));
    expect(old).toMatchObject({ status: 'CANCELLED', cancelReason: 'Duplicate of paper entry P-01' });
    await t.app.whatsapp.idle();
    expect(await t.db.select().from(waMessages).where(eq(waMessages.kind, 'CANCELLED'))).toHaveLength(0);
  });
});

describe('the printable paper sheet', () => {
  it('is a pre-numbered PDF', async () => {
    const res = await call('GET', '/paper-sheet?start=41&rows=40');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('WhatsApp pauses when no staff screen is online (Q66)', () => {
  it('stays open within the grace period, pauses after it, and resumes when a screen connects', () => {
    let now = 0;
    const p = new StaffPresence(3 * 60_000, () => now);
    expect(p.staffAvailable()).toBe(true); // just started
    p.connect();
    now = 10 * 60_000;
    expect(p.staffAvailable()).toBe(true); // connected
    p.disconnect();
    now += 2 * 60_000;
    expect(p.staffAvailable()).toBe(true); // short blip
    now += 2 * 60_000;
    expect(p.staffAvailable()).toBe(false); // 4 minutes with nobody online
    p.connect();
    expect(p.staffAvailable()).toBe(true);
  });

  it('the bot tells customers to register with staff, but STATUS still works', async () => {
    const existing = await whatsappToken('9876500003');
    vi.spyOn(t.app.presence, 'staffAvailable').mockReturnValue(false);

    for (const input of [{ text: 'hi' }, { replyId: ID.LANG_EN }, { text: 'register' }]) {
      await t.app.whatsapp.receive({ phone: '9876500004', ...input });
    }
    await t.app.whatsapp.idle();
    const [last] = (await t.db.select().from(waMessages).where(eq(waMessages.phone, '+919876500004')).orderBy(waMessages.id)).slice(-1);
    expect((last!.body as { text: string }).text).toContain('register with our staff at the entrance');

    await t.app.whatsapp.receive({ phone: '9876500003', text: 'status' });
    const [status] = (await t.db.select().from(waMessages).where(eq(waMessages.phone, '+919876500003')).orderBy(waMessages.id)).slice(-1);
    expect((status!.body as { text: string }).text).toContain(`Token ${existing.number}`);
  });
});

describe('seeing why WhatsApp gives no tokens (Q56, Q66)', () => {
  let admin: Record<string, string>;
  beforeEach(async () => {
    await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
    admin = sessionCookie(
      await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.local', password: 'correct-horse' } }),
    );
  });
  const registration = async () => (await t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/registration', cookies: admin })).json();
  const setSetting = (key: string, value: unknown) => t.db.update(settings).set({ value }).where(eq(settings.key, key));
  const lastReply = async (phone: string) =>
    ((await t.db.select().from(waMessages).where(eq(waMessages.phone, `+91${phone}`)).orderBy(waMessages.id)).at(-1)!.body as { text: string }).text;

  it('presence snapshot: screens online, and since when WhatsApp is paused', () => {
    let now = 0;
    const p = new StaffPresence(3 * 60_000, () => now);
    p.connect();
    p.connect();
    expect(p.snapshot()).toEqual({ screensOnline: 2, available: true, pausedSince: null, graceMinutes: 3 });
    now = 60_000;
    p.disconnect();
    p.disconnect(); // last screen closed at minute 1
    now = 10 * 60_000;
    expect(p.snapshot()).toEqual({ screensOnline: 0, available: false, pausedSince: new Date(4 * 60_000), graceMinutes: 3 });
  });

  it('the admin page shows open, paused (no staff screen), outside hours, closed and emergency', async () => {
    expect(await registration()).toMatchObject({ open: true, reason: null, pausedSince: null, graceMinutes: 3 });

    const offline = vi.spyOn(t.app.presence, 'staffAvailable').mockReturnValue(false);
    const paused = await registration();
    expect(paused).toMatchObject({ open: false, reason: 'NO_STAFF_SCREEN', screensOnline: 0 });
    expect(typeof paused.pausedSince).toBe('string');

    // Opening hours win over the staff check: outside hours it says "outside hours", not "paused".
    await setSetting('openingHours', { open: '00:00', close: '00:00' });
    expect(await registration()).toMatchObject({ open: false, reason: 'OUTSIDE_HOURS', pausedSince: null, hours: { open: '00:00', close: '00:00' } });
    offline.mockRestore();

    await setSetting('openingHours', { open: '00:00', close: '24:00' });
    await setSetting('operatingMode', 'CLOSED');
    expect(await registration()).toMatchObject({ open: false, reason: 'QUEUE_CLOSED' });
    await setSetting('operatingMode', 'EMERGENCY');
    expect(await registration()).toMatchObject({ open: false, reason: 'EMERGENCY' });
  });

  it('only admins can see it', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/admin/whatsapp/registration', cookies: staff });
    expect(res.statusCode).toBe(403);
  });

  it('a refused registration is logged with the reason only: no phone number or message', async () => {
    const warn = vi.spyOn(t.app.log, 'warn');
    const info = vi.spyOn(t.app.log, 'info');
    vi.spyOn(t.app.presence, 'staffAvailable').mockReturnValue(false);
    for (const input of [{ text: 'hi' }, { replyId: ID.LANG_EN }, { text: 'register' }]) {
      await t.app.whatsapp.receive({ phone: '9876500005', profileName: 'Kavya', ...input });
    }
    expect(await lastReply('9876500005')).toContain('register with our staff at the entrance');
    expect(warn).toHaveBeenCalledWith({ reason: 'NO_STAFF_SCREEN' }, 'WhatsApp registration refused: no staff screen online (open the host screen)');

    await setSetting('openingHours', { open: '00:00', close: '00:00' });
    await t.app.whatsapp.receive({ phone: '9876500005', text: 'register' });
    expect(info).toHaveBeenCalledWith({ reason: 'OUTSIDE_HOURS' }, 'WhatsApp registration refused');

    const logged = JSON.stringify([...warn.mock.calls, ...info.mock.calls]);
    for (const secret of ['9876500005', 'Kavya', 'register']) expect(logged).not.toContain(secret);
    expect(await t.db.select().from(tokens)).toHaveLength(0); // no token while refused
  });

  it('a real host-screen connection is counted, and with it a WhatsApp customer gets a token', async () => {
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = t.app.server.address() as { port: number };
    const screen = connect(`http://127.0.0.1:${port}`, { path: '/socket.io', transports: ['websocket'], extraHeaders: { cookie: `sid=${staff.sid}` } });
    await new Promise<void>((resolve, reject) => {
      screen.on('connect', () => resolve());
      screen.on('connect_error', reject);
    });
    await vi.waitFor(async () => expect(await registration()).toMatchObject({ open: true, screensOnline: 1 }));

    const token = await whatsappToken('9876500006');
    expect(token).toMatchObject({ status: 'WAITING', partySize: 4, source: 'WHATSAPP' });
    expect(await lastReply('9876500006')).toContain(`${token.number}`);

    screen.close();
    await vi.waitFor(async () => expect((await registration()).screensOnline).toBe(0));
  });
});
