import { eq } from 'drizzle-orm';
import { io as connect } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditEvents, tokens } from '../src/db/schema.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;
let staff: Record<string, string>;
let admin: Record<string, string>;

const login = async (email: string) =>
  sessionCookie(await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'correct-horse' } }));

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
  await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
  staff = await login('staff@test.local');
  admin = await login('admin@test.local');
});
afterEach(async () => t.close());

const call = (method: 'GET' | 'POST', url: string, payload?: unknown, cookies = staff) =>
  t.app.inject({ method, url: `/api${url}`, payload: payload as object, cookies });

let phoneSeq = 0;
const nextPhone = () => `98765${String(++phoneSeq).padStart(5, '0')}`;

async function walkIn(partySize: number, sharing = false, extra: Record<string, unknown> = {}) {
  const res = await call('POST', '/tokens', { phone: nextPhone(), partySize, sharing, ...extra });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().token as { id: string; number: number };
}

type FloorView = {
  version: number;
  queue: { id: string; number: number; position: number; arrived: boolean; partySize: number }[];
  tables: {
    id: number;
    number: number;
    status: string;
    needsRelease: boolean;
    whole: { token: { number: number } | null; allocationId: string | null } | null;
    sides: Record<'A' | 'B', { status: string; token: { number: number } | null; allocationId: string | null }>;
    heldFor: { number: number } | null;
  }[];
  suggestions: (
    | { kind: 'SINGLE'; tokenId: string; tokenNumber: number; tableId: number; tableNumber: number; placement: string }
    | { kind: 'PAIR'; tableId: number; tableNumber: number; parties: { tokenId: string; tokenNumber: number; placement: string }[] }
  )[];
  atTables: { number: number; status: string }[];
  cancelled: { number: number; cancelReason: string | null; cancelledBy: string | null; stillHolds: unknown[] }[];
  activity: { action: string; actor: string | null }[];
};
const floorNow = async () => (await call('GET', '/floor')).json() as FloorView;
const tableNo = (f: FloorView, n: number) => f.tables.find((x) => x.number === n)!;
const allocate = (tokenId: string, tableId: number, placement = 'WHOLE', extra: Record<string, unknown> = {}) =>
  call('POST', '/allocations', { items: [{ tokenId, placements: [{ tableId, placement }] }], ...extra });

describe('walk-in registration (Q36, Q37, Q19)', () => {
  it('numbers tokens 1, 2, 3 for the day and queues them in order', async () => {
    const a = await walkIn(2);
    const b = await walkIn(4);
    expect([a.number, b.number]).toEqual([1, 2]);
    const f = await floorNow();
    expect(f.queue.map((q) => [q.number, q.position])).toEqual([[1, 1], [2, 2]]);
  });

  it('requires a valid Indian mobile number', async () => {
    const res = await call('POST', '/tokens', { phone: '12345', partySize: 2, sharing: false });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('INVALID_PHONE');
  });

  it('refuses a second active token for the same number and names the existing one', async () => {
    await call('POST', '/tokens', { phone: '+91 98400 12345', partySize: 2, sharing: false });
    const res = await call('POST', '/tokens', { phone: '09840012345', partySize: 3, sharing: false });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: 'DUPLICATE_ACTIVE_TOKEN', tokenNumber: 1 });
  });

  it('records sharing only for groups of 1–3', async () => {
    const big = await walkIn(5, true);
    const [row] = await t.db.select().from(tokens).where(eq(tokens.id, big.id));
    expect(row!.sharing).toBe(false);
  });

  it('needs a signed-in user', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/tokens', payload: { phone: nextPhone(), partySize: 2, sharing: false } });
    expect(res.statusCode).toBe(401);
  });
});

describe('suggestions and allocation (Q6, Q14, Q16, Q30)', () => {
  it('suggests a sharing pair and confirms both at once', async () => {
    const a = await walkIn(2, true);
    const b = await walkIn(1, true);
    const f = await floorNow();
    expect(f.suggestions).toEqual([
      expect.objectContaining({ kind: 'PAIR', tableNumber: 1, parties: [expect.objectContaining({ tokenId: a.id }), expect.objectContaining({ tokenId: b.id })] }),
    ]);
    const res = await call('POST', '/allocations', {
      fromSuggestion: true,
      items: [
        { tokenId: a.id, placements: [{ tableId: 1, placement: 'A' }] },
        { tokenId: b.id, placements: [{ tableId: 1, placement: 'B' }] },
      ],
    });
    expect(res.statusCode, res.body).toBe(200);
    const after = await floorNow();
    expect(tableNo(after, 1).status).toBe('SHARED');
    expect(after.queue).toEqual([]);
    expect(after.activity.map((x) => x.action)).toContain('SUGGESTION_CONFIRMED');
  });

  it('two staff confirming the same token at the same moment: the first wins (Q30)', async () => {
    const a = await walkIn(4);
    const [r1, r2] = await Promise.all([allocate(a.id, 1), allocate(a.id, 2)]);
    const codes = [r1.statusCode, r2.statusCode].sort();
    expect(codes).toEqual([200, 409]);
    const loser = r1.statusCode === 409 ? r1 : r2;
    expect(loser.json().error).toBe('ALREADY_ALLOCATED');
    const f = await floorNow();
    expect(f.tables.filter((x) => x.status === 'HELD')).toHaveLength(1);
  });

  it('two staff giving the same table to different tokens at once: only one succeeds', async () => {
    const a = await walkIn(4);
    const b = await walkIn(4);
    const [r1, r2] = await Promise.all([allocate(a.id, 3), allocate(b.id, 3)]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
  });

  it('a rejected suggestion keeps the token first in line and is not repeated until the floor changes', async () => {
    const a = await walkIn(2);
    await call('POST', '/suggestions/reject', { tokenIds: [a.id], tableId: 1, reason: 'Table wobbles' });
    let f = await floorNow();
    expect(f.queue[0]!.number).toBe(a.number);
    expect(f.suggestions).toEqual([expect.objectContaining({ tokenId: a.id, tableNumber: 2 })]);

    // Something changes on the floor: the earlier rejection no longer applies.
    const b = await walkIn(4);
    await allocate(b.id, 5);
    f = await floorNow();
    expect(f.suggestions).toEqual([expect.objectContaining({ tokenId: a.id, tableNumber: 1 })]);
  });

  it('a rejection needs a reason', async () => {
    const a = await walkIn(2);
    const res = await call('POST', '/suggestions/reject', { tokenIds: [a.id], tableId: 1, reason: ' ' });
    expect(res.statusCode).toBe(400);
  });

  it('manual choices that skip the suggestion need confirming, and are recorded', async () => {
    await walkIn(2);
    const b = await walkIn(2);
    const first = await allocate(b.id, 1);
    expect(first.statusCode).toBe(409);
    expect(first.json()).toMatchObject({ error: 'NEEDS_CONFIRMATION', warnings: ['Table 1 was suggested for token 1, who is ahead in the queue'] });
    const second = await allocate(b.id, 1, 'WHOLE', { acknowledgeWarnings: true });
    expect(second.statusCode).toBe(200);
  });

  it('hard rules cannot be overridden', async () => {
    const a = await walkIn(2);
    const res = await allocate(a.id, 1, 'A', { acknowledgeWarnings: true });
    expect(res.statusCode).toBe(409);
    expect(res.json().errors).toContain('Token 1 did not agree to share');
  });
});

describe('a party from arrival to leaving (Q23–Q27)', () => {
  it('held → arrived → seated → table available → completed, all audited', async () => {
    const a = await walkIn(4);
    await allocate(a.id, 1);
    expect((await call('POST', `/tokens/${a.id}/arrive`)).statusCode).toBe(200);
    expect((await call('POST', `/tokens/${a.id}/seat`)).statusCode).toBe(200);
    let f = await floorNow();
    expect(tableNo(f, 1).status).toBe('OCCUPIED');

    expect((await call('POST', '/tables/1/available')).statusCode).toBe(200);
    f = await floorNow();
    expect(tableNo(f, 1).status).toBe('AVAILABLE');
    const [row] = await t.db.select().from(tokens).where(eq(tokens.id, a.id));
    expect(row).toMatchObject({ status: 'COMPLETED' });
    expect(row!.arrivedAt).not.toBeNull();
    expect(row!.seatedAt).not.toBeNull();

    const actions = (await t.db.select().from(auditEvents)).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['TOKEN_REGISTERED', 'TABLE_ALLOCATED', 'TOKEN_ARRIVED', 'TOKEN_SEATED', 'TABLE_AVAILABLE']));
  });

  it('early arrival keeps the queue position (rule 9)', async () => {
    await walkIn(2);
    const b = await walkIn(2);
    await call('POST', `/tokens/${b.id}/arrive`);
    const f = await floorNow();
    expect(f.queue.find((q) => q.id === b.id)).toMatchObject({ position: 2, arrived: true });
  });

  it('cannot free a table while a party there is still held', async () => {
    const a = await walkIn(4);
    await allocate(a.id, 1);
    const res = await call('POST', '/tables/1/available');
    expect(res.statusCode).toBe(409);
  });
});

describe('corrections (Q22, Q25, Q31–Q35)', () => {
  it('staff cancel a held party with a reason; the table is freed', async () => {
    const a = await walkIn(4);
    await allocate(a.id, 1);
    expect((await call('POST', `/tokens/${a.id}/cancel`, { reason: '' })).statusCode).toBe(400);
    expect((await call('POST', `/tokens/${a.id}/cancel`, { reason: 'Did not come back' })).statusCode).toBe(200);
    const f = await floorNow();
    expect(tableNo(f, 1).status).toBe('AVAILABLE');
    const [row] = await t.db.select().from(tokens).where(eq(tokens.id, a.id));
    expect(row).toMatchObject({ status: 'CANCELLED', cancelReason: 'Did not come back' });
  });

  it('wrong table: release puts the party back in its original place (Q31)', async () => {
    const a = await walkIn(2);
    await walkIn(2);
    await allocate(a.id, 1);
    await call('POST', `/tokens/${a.id}/release`, { reason: 'Wrong table' });
    const f = await floorNow();
    expect(f.queue[0]).toMatchObject({ id: a.id, position: 1 });
  });

  it('registered 2, arrived 4: moved to a bigger table with the new size (Q35)', async () => {
    const a = await walkIn(2);
    await allocate(a.id, 1);
    const change = await call('POST', `/tokens/${a.id}/change`, { changes: { partySize: 5 }, reason: 'More people came' });
    expect(change.statusCode).toBe(409);
    const move = await call('POST', `/tokens/${a.id}/move`, {
      placements: [{ tableId: 11, placement: 'WHOLE' }],
      changes: { partySize: 5 },
      reason: 'More people came',
    });
    expect(move.statusCode, move.body).toBe(200);
    const f = await floorNow();
    expect(tableNo(f, 1).status).toBe('AVAILABLE');
    expect(tableNo(f, 11).status).toBe('HELD');
  });

  it('changing a waiting party keeps its position (Q20)', async () => {
    await walkIn(2);
    const b = await walkIn(2);
    await call('POST', `/tokens/${b.id}/change`, { changes: { partySize: 3, sharing: true }, reason: 'Customer asked' });
    const f = await floorNow();
    expect(f.queue.find((q) => q.id === b.id)).toMatchObject({ position: 2, partySize: 3 });
  });

  it('a WhatsApp cancellation leaves the table flagged until staff release it (Q17)', async () => {
    const a = await walkIn(4);
    await allocate(a.id, 1);
    // Phase 3 will do this from WhatsApp; simulate it here.
    await t.db.update(tokens).set({ status: 'CANCELLED' }).where(eq(tokens.id, a.id));
    let f = await floorNow();
    const table = tableNo(f, 1);
    expect(table.needsRelease).toBe(true);
    const res = await call('POST', `/allocations/${table.whole!.allocationId}/release`);
    expect(res.statusCode, res.body).toBe(200);
    f = await floorNow();
    expect(tableNo(f, 1).status).toBe('AVAILABLE');
  });
});

describe('table controls (Q15, Q46, Finding 4)', () => {
  it('staff can lock; only an admin can unlock', async () => {
    expect((await call('POST', '/tables/4/lock', { reason: 'Broken leg' })).statusCode).toBe(200);
    expect(tableNo(await floorNow(), 4).status).toBe('LOCKED');
    const byStaff = await call('POST', '/tables/4/unlock');
    expect(byStaff.statusCode).toBe(403);
    const byAdmin = await call('POST', '/tables/4/unlock', undefined, admin);
    expect(byAdmin.statusCode).toBe(200);
  });

  it('manual occupancy blocks the table until marked available', async () => {
    await call('POST', '/tables/2/occupy');
    expect(tableNo(await floorNow(), 2).status).toBe('OCCUPIED');
    await call('POST', '/tables/2/available');
    expect(tableNo(await floorNow(), 2).status).toBe('AVAILABLE');
  });

  it('holds a table for a group of 9, then seats them across two tables', async () => {
    const big = await walkIn(9);
    const small = await walkIn(6);
    expect((await call('POST', '/tables/11/hold', { tokenId: big.id })).statusCode).toBe(200);
    let f = await floorNow();
    expect(tableNo(f, 11)).toMatchObject({ status: 'RESERVED', heldFor: { number: big.number } });
    expect(f.suggestions).toEqual([expect.objectContaining({ tokenId: small.id, tableNumber: 12 })]);

    const res = await call('POST', '/allocations', {
      items: [{ tokenId: big.id, placements: [{ tableId: 11, placement: 'WHOLE' }, { tableId: 1, placement: 'WHOLE' }] }],
    });
    expect(res.statusCode, res.body).toBe(200);
    f = await floorNow();
    expect(tableNo(f, 11).status).toBe('HELD');
    expect(tableNo(f, 1).status).toBe('HELD');
  });
});

describe('offline paper entries (Q67)', () => {
  it('are queued by when the customer actually arrived', async () => {
    const before = new Date(Date.now() - 10 * 60_000);
    await walkIn(2);
    const paper = await walkIn(2, false, { offline: { arrivedAt: before.toISOString(), paperRef: 'P-03' } });
    const f = await floorNow();
    expect(f.queue[0]!.id).toBe(paper.id);
  });
});

describe('live updates (Q65)', () => {
  it('every signed-in dashboard is told when the floor changes', async () => {
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = t.app.server.address() as { port: number };
    const socket = connect(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      extraHeaders: { cookie: `sid=${staff.sid}` },
    });
    await new Promise<void>((resolve, reject) => {
      socket.on('connect', () => resolve());
      socket.on('connect_error', reject);
    });
    const changed = new Promise<void>((resolve) => socket.on('floor:changed', () => resolve()));
    await walkIn(2);
    await changed;
    socket.close();
  });

  it('refuses connections without a session', async () => {
    await t.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = t.app.server.address() as { port: number };
    const socket = connect(`http://127.0.0.1:${port}`, { path: '/socket.io', transports: ['websocket'] });
    const err = await new Promise<Error>((resolve) => socket.on('connect_error', resolve));
    expect(err.message).toBe('NOT_SIGNED_IN');
    socket.close();
  });
});

describe('completing dining one group at a time (shared tables)', () => {
  it('completing token A frees only side A; token B stays seated and the table stays occupied', async () => {
    const a = await walkIn(2, true);
    const b = await walkIn(2, true);
    expect((await allocate(a.id, 1, 'A', { acknowledgeWarnings: true })).statusCode).toBe(200);
    expect((await allocate(b.id, 1, 'B', { acknowledgeWarnings: true })).statusCode).toBe(200);
    await call('POST', `/tokens/${a.id}/seat`);
    await call('POST', `/tokens/${b.id}/seat`);

    expect((await call('POST', `/tokens/${a.id}/complete`)).statusCode).toBe(200);
    let f = await floorNow();
    expect(tableNo(f, 1).sides.A.token).toBeNull();
    expect(tableNo(f, 1).sides.B.token).toMatchObject({ number: b.number });
    expect(tableNo(f, 1).status).not.toBe('AVAILABLE');
    const [rowA] = await t.db.select().from(tokens).where(eq(tokens.id, a.id));
    const [rowB] = await t.db.select().from(tokens).where(eq(tokens.id, b.id));
    expect(rowA).toMatchObject({ status: 'COMPLETED' });
    expect(rowA!.completedAt).not.toBeNull();
    expect(rowB).toMatchObject({ status: 'SEATED' });

    expect((await call('POST', `/tokens/${b.id}/complete`)).statusCode).toBe(200);
    f = await floorNow();
    expect(tableNo(f, 1).status).toBe('AVAILABLE');

    const done = (await t.db.select().from(auditEvents)).filter((e) => e.action === 'TOKEN_COMPLETED');
    expect(done).toHaveLength(2);
    expect(done[0]!.details).toMatchObject({ number: a.number, tables: [{ table: 1, placement: 'A' }] });
  });

  it('refuses to complete a party that is not seated', async () => {
    const a = await walkIn(4);
    await allocate(a.id, 1);
    const res = await call('POST', `/tokens/${a.id}/complete`);
    expect(res.statusCode).toBe(409);
    const [row] = await t.db.select().from(tokens).where(eq(tokens.id, a.id));
    expect(row).toMatchObject({ status: 'HELD' });
  });
});

describe('cancelled tokens in the floor view', () => {
  it("lists today's cancelled tokens with the reason and who cancelled", async () => {
    const a = await walkIn(2);
    await walkIn(3);
    expect((await call('POST', `/tokens/${a.id}/cancel`, { reason: 'Customer left' })).statusCode).toBe(200);
    const f = await floorNow();
    expect(f.cancelled).toHaveLength(1);
    expect(f.cancelled[0]).toMatchObject({ number: a.number, cancelReason: 'Customer left', cancelledBy: 'staff', stillHolds: [] });
    expect(f.queue.map((q) => q.number)).not.toContain(a.number);
  });
});
