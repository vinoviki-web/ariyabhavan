import { and, eq, isNull } from 'drizzle-orm';
import { io as connect } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allocations, auditEvents, tokens, waMessages } from '../src/db/schema.js';
import { ID } from '../src/whatsapp/texts.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

/**
 * SRS v1.2, FR-128 to FR-134: each side of a shared table is released on its own,
 * through the real API, database, audit log and live updates. Tables 2–20 are
 * occupied by staff, so table 1 is the only seating on the floor.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let staff: Record<string, string>;
let staff2: Record<string, string>;

const login = async (email: string) =>
  sessionCookie(await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } }));

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
  await createUser(t.db, { email: 'staff2@test.local', password: 'correct-horse' });
  staff = await login('staff@test.local');
  staff2 = await login('staff2@test.local');
});
afterEach(async () => t.close());

const call = (method: 'GET' | 'POST', url: string, payload?: unknown, cookies = staff) =>
  t.app.inject({ method, url: `/api${url}`, payload: payload as object, cookies });

let phoneSeq = 0;
const nextPhone = () => `98766${String(++phoneSeq).padStart(5, '0')}`;

async function walkIn(partySize: number, sharing: boolean) {
  const res = await call('POST', '/tokens', { phone: nextPhone(), partySize, sharing });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().token as { id: string; number: number };
}

/** A customer registers on WhatsApp for 2 people and agrees to share. */
async function whatsappSharer(phone: string) {
  for (const input of [{ text: 'hi' }, { replyId: ID.LANG_EN }, { text: 'register' }, { replyId: ID.SIZE(2) }, { replyId: ID.SHARE_YES }, { replyId: ID.CONFIRM }]) {
    await t.app.whatsapp.receive({ phone, profileName: 'Test', ...input });
  }
  const [row] = await t.db.select().from(tokens).where(eq(tokens.phone, `+91${phone}`));
  expect(row).toMatchObject({ status: 'WAITING', sharing: true, source: 'WHATSAPP' });
  return row!;
}

type Side = { status: string; token: { number: number } | null };
type FloorView = {
  tables: { number: number; status: string; whole: unknown; sides: Record<'A' | 'B', Side> }[];
  suggestions: { kind: string; tokenId?: string; tokenNumber?: number; tableNumber: number; placement?: string }[];
  atTables: { number: number; status: string }[];
};
const floorNow = async () => (await call('GET', '/floor')).json() as FloorView;
const table1 = async () => (await floorNow()).tables.find((x) => x.number === 1)!;
const allocate = (tokenId: string, placement: string, cookies = staff, extra: Record<string, unknown> = {}) =>
  call('POST', '/allocations', { items: [{ tokenId, placements: [{ tableId: 1, placement }] }], ...extra }, cookies);
const seat = async (id: string) => {
  expect((await call('POST', `/tokens/${id}/arrive`)).statusCode).toBe(200);
  expect((await call('POST', `/tokens/${id}/seat`)).statusCode).toBe(200);
};
const complete = (id: string) => call('POST', `/tokens/${id}/complete`);
const statusOf = async (id: string) => (await t.db.select().from(tokens).where(eq(tokens.id, id)))[0]!.status;
const activeOnTable1 = () => t.db.select().from(allocations).where(and(eq(allocations.tableId, 1), isNull(allocations.endedAt)));
const audit = async (action: string) => (await t.db.select().from(auditEvents).where(eq(auditEvents.action, action))).map((e) => e.details);

/** Table 1 shared by two seated sharing groups ("token 22" on side A, "token 23" on side B); tables 2–20 taken. */
async function sharedTable() {
  for (let n = 2; n <= 20; n++) expect((await call('POST', `/tables/${n}/occupy`)).statusCode).toBe(200);
  const a = await walkIn(2, true);
  const b = await walkIn(2, true);
  const res = await call('POST', '/allocations', {
    fromSuggestion: true,
    items: [
      { tokenId: a.id, placements: [{ tableId: 1, placement: 'A' }] },
      { tokenId: b.id, placements: [{ tableId: 1, placement: 'B' }] },
    ],
  });
  expect(res.statusCode, res.body).toBe(200);
  await seat(a.id);
  await seat(b.id);
  expect((await table1()).status).toBe('SHARED');
  return { a, b };
}

describe('shared table: each side is released on its own (FR-128 to FR-133)', () => {
  it('the full scenario: complete A, side A waits empty, a WhatsApp sharer is suggested and confirmed, then the table resets', async () => {
    const { a, b } = await sharedTable();

    // Step 1: "token 22" (side A) finishes.
    const r1 = await complete(a.id);
    expect(r1.statusCode, r1.body).toBe(200);
    let t1 = await table1();
    expect(t1.sides.A).toMatchObject({ status: 'SHARING_PENDING', token: null });
    expect(t1.sides.B).toMatchObject({ status: 'OCCUPIED', token: { number: b.number } });
    expect(t1.status).toBe('SHARING_PENDING');
    expect(await statusOf(a.id)).toBe('COMPLETED');
    expect(await statusOf(b.id)).toBe('SEATED');
    // Token 22 has left the active list on the floor.
    expect((await floorNow()).atTables.map((x) => x.number)).not.toContain(a.number);

    // Step 2: nobody waiting. Side A stays open; nothing is allocated.
    expect((await floorNow()).suggestions).toEqual([]);
    expect((await activeOnTable1()).map((x) => x.placement)).toEqual(['B']);

    // Step 3: a customer registers on WhatsApp and agrees to share; side A is suggested at once.
    const wa = await whatsappSharer('9876500777');
    const f = await floorNow();
    expect(f.suggestions).toEqual([expect.objectContaining({ kind: 'SINGLE', tokenId: wa.id, tableNumber: 1, placement: 'A' })]);
    // Only a suggestion: still waiting, no allocation made.
    expect(await statusOf(wa.id)).toBe('WAITING');
    expect(await activeOnTable1()).toHaveLength(1);

    // Step 4: staff confirm; the WhatsApp customer is told their table and side; they sit down.
    const r4 = await allocate(wa.id, 'A', staff, { fromSuggestion: true });
    expect(r4.statusCode, r4.body).toBe(200);
    await t.app.whatsapp.idle();
    const [ready] = await t.db.select().from(waMessages).where(eq(waMessages.kind, 'TABLE_READY'));
    expect((ready!.body as { text: string }).text).toContain('Table 1, side A');
    await seat(wa.id);
    t1 = await table1();
    expect(t1.sides.A).toMatchObject({ status: 'OCCUPIED', token: { number: wa.number } });
    expect(t1.sides.B).toMatchObject({ status: 'OCCUPIED', token: { number: b.number } });
    expect(t1.status).toBe('SHARED');

    // Step 5: "token 23" (side B) finishes; side A keeps the new group.
    expect((await complete(b.id)).statusCode).toBe(200);
    t1 = await table1();
    expect(t1.sides.A).toMatchObject({ status: 'OCCUPIED', token: { number: wa.number } });
    expect(t1.sides.B).toMatchObject({ status: 'SHARING_PENDING', token: null });
    expect(t1.status).toBe('SHARING_PENDING');

    // Step 6: the new group finishes; both sides are empty and the table is fully AVAILABLE again.
    expect((await complete(wa.id)).statusCode).toBe(200);
    t1 = await table1();
    expect(t1.status).toBe('AVAILABLE');
    expect(t1.whole).toBeNull();
    expect(t1.sides.A).toMatchObject({ status: 'FREE', token: null });
    expect(t1.sides.B).toMatchObject({ status: 'FREE', token: null });
    expect(await activeOnTable1()).toEqual([]);

    // Normal seating resumes: a group of 4 is offered the whole table.
    const four = await walkIn(4, false);
    expect((await floorNow()).suggestions).toEqual([expect.objectContaining({ tokenId: four.id, tableNumber: 1, placement: 'WHOLE' })]);

    // 17: the audit log names exactly which seats each action freed or gave.
    expect(await audit('TOKEN_COMPLETED')).toEqual([
      { number: a.number, tables: [{ table: 1, placement: 'A' }] },
      { number: b.number, tables: [{ table: 1, placement: 'B' }] },
      { number: wa.number, tables: [{ table: 1, placement: 'A' }] },
    ]);
    expect(await audit('SUGGESTION_CONFIRMED')).toEqual(
      expect.arrayContaining([{ number: wa.number, tables: [{ table: 1, placement: 'A' }] }]),
    );
    const done = await t.db.select().from(auditEvents).where(eq(auditEvents.action, 'TOKEN_COMPLETED'));
    expect(done.every((e) => e.actorId !== null && e.entityType === 'token')).toBe(true);
    // Ended allocations are kept as history, each with how it ended.
    const history = await t.db.select().from(allocations).where(eq(allocations.tableId, 1));
    expect(history.filter((x) => x.endReason === 'COMPLETED')).toHaveLength(3);
  });

  it('6 and 8: a no-sharing group is never suggested the side, and an older one does not block a later sharer', async () => {
    const { a } = await sharedTable();
    await complete(a.id);
    const noShare = await walkIn(2, false);
    expect((await floorNow()).suggestions).toEqual([]);
    const tooBig = await walkIn(3, true);
    expect((await floorNow()).suggestions).toEqual([]);
    const sharer = await walkIn(2, true);
    expect((await floorNow()).suggestions).toEqual([expect.objectContaining({ tokenId: sharer.id, tableNumber: 1, placement: 'A' })]);
    // Staff cannot give the side to the no-sharing group either, even acknowledging warnings.
    const refused = await allocate(noShare.id, 'A', staff, { acknowledgeWarnings: true });
    expect(refused.statusCode).toBe(409);
    expect(refused.json().errors).toContain(`Token ${noShare.number} did not agree to share`);
    // Nobody's preference was changed, and the older groups keep their places.
    const rows = await t.db.select().from(tokens).where(eq(tokens.status, 'WAITING'));
    expect(rows.map((r) => [r.number, r.sharing])).toEqual(
      expect.arrayContaining([[noShare.number, false], [tooBig.number, true], [sharer.number, true]]),
    );
  });

  it('7: FIFO among eligible groups', async () => {
    const { a } = await sharedTable();
    await complete(a.id);
    const first = await walkIn(1, true);
    await walkIn(2, true);
    expect((await floorNow()).suggestions).toEqual([expect.objectContaining({ tokenId: first.id, placement: 'A' })]);
  });

  it('12: confirmation checks the side again; a stale suggestion is refused and nothing changes', async () => {
    const { a } = await sharedTable();
    await complete(a.id);
    const suggested = await walkIn(2, true);
    const other = await walkIn(2, true);
    expect((await floorNow()).suggestions).toEqual([expect.objectContaining({ tokenId: suggested.id })]);
    // Meanwhile another staff member gives side A to someone else.
    expect((await allocate(other.id, 'A', staff2, { acknowledgeWarnings: true })).statusCode).toBe(200);
    const stale = await allocate(suggested.id, 'A', staff, { fromSuggestion: true });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().errors).toContain('Table 1 side A is taken');
    expect(await statusOf(suggested.id)).toBe('WAITING');
    expect((await activeOnTable1()).map((x) => x.placement).sort()).toEqual(['A', 'B']);
  });

  it('13: two staff confirming different groups for the same side at the same moment: only one succeeds', async () => {
    const { a } = await sharedTable();
    await complete(a.id);
    const x = await walkIn(2, true);
    const y = await walkIn(1, true);
    const [r1, r2] = await Promise.all([
      allocate(x.id, 'A', staff, { acknowledgeWarnings: true }),
      allocate(y.id, 'A', staff2, { acknowledgeWarnings: true }),
    ]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    const onA = (await activeOnTable1()).filter((r) => r.placement === 'A');
    expect(onA).toHaveLength(1);
    const statuses = [await statusOf(x.id), await statusOf(y.id)].sort();
    expect(statuses).toEqual(['HELD', 'WAITING']);
  });

  it('completing a group twice, or a group that is not seated, is refused and frees nothing', async () => {
    const { a, b } = await sharedTable();
    expect((await complete(a.id)).statusCode).toBe(200);
    expect((await complete(a.id)).statusCode).toBe(409);
    const waiting = await walkIn(2, true);
    expect((await complete(waiting.id)).statusCode).toBe(409);
    expect((await table1()).sides.B).toMatchObject({ status: 'OCCUPIED', token: { number: b.number } });
  });

  it('every signed-in dashboard is told at once when a side is released (FR-134)', async () => {
    const { a } = await sharedTable();
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = t.app.server.address() as { port: number };
    const socket = connect(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: { cookie: `sid=${staff2.sid}` },
    });
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    const changed = new Promise<void>((resolve) => socket.on('floor:changed', () => resolve()));
    expect((await complete(a.id)).statusCode).toBe(200);
    await changed;
    socket.close();
  });
});

describe('tables that are not shared are unchanged (18)', () => {
  it('a whole-table party completes and the whole table is free', async () => {
    const four = await walkIn(4, false);
    expect((await allocate(four.id, 'WHOLE')).statusCode).toBe(200);
    await seat(four.id);
    expect((await table1()).status).toBe('OCCUPIED');
    expect((await complete(four.id)).statusCode).toBe(200);
    expect((await table1()).status).toBe('AVAILABLE');
    expect(await audit('TOKEN_COMPLETED')).toEqual([{ number: four.number, tables: [{ table: 1, placement: 'WHOLE' }] }]);
  });

  it('a table occupied without a token is still freed with "mark available"', async () => {
    expect((await call('POST', '/tables/1/occupy')).statusCode).toBe(200);
    expect((await call('POST', '/tables/1/available')).statusCode).toBe(200);
    expect((await table1()).status).toBe('AVAILABLE');
  });
});
