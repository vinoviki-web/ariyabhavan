import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tokens } from '../src/db/schema.js';
import { checkInvariants } from '../src/engine/invariants.js';
import { loadFloor } from '../src/floor/store.js';
import { ID } from '../src/whatsapp/texts.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

/**
 * Busy-moment tests: many staff screens and customers acting at the same
 * instant. Whatever the timing, token numbers never repeat or skip, no seat is
 * given twice, and every floor rule holds afterwards.
 */
let t: Awaited<ReturnType<typeof createTestApp>>;
let staff: Record<string, string>[];

beforeEach(async () => {
  t = await createTestApp();
  staff = [];
  for (let i = 0; i < 4; i++) {
    await createUser(t.db, { email: `s${i}@test.local`, password: 'correct-horse' });
    staff.push(sessionCookie(await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: `s${i}@test.local`, password: 'correct-horse' } })));
  }
});
afterEach(async () => t.close());

const call = (i: number, method: 'GET' | 'POST', url: string, payload?: object) =>
  t.app.inject({ method, url: `/api${url}`, payload, cookies: staff[i % staff.length] });

describe('busy moments', () => {
  it('40 walk-ins registered at once by 4 staff get tokens 1–40, no gaps or repeats', async () => {
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) => call(i, 'POST', '/tokens', { phone: `98400${String(i).padStart(5, '0')}`, partySize: (i % 6) + 1, sharing: i % 2 === 0 })),
    );
    expect(results.every((r) => r.statusCode === 201)).toBe(true);
    const numbers = results.map((r) => r.json().token.number).sort((a: number, b: number) => a - b);
    expect(numbers).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
  });

  it('60 competing allocations for 6 tables: each table and token used at most once, all rules hold', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) ids.push((await call(0, 'POST', '/tokens', { phone: `98410${String(i).padStart(5, '0')}`, partySize: 2, sharing: false })).json().token.id);

    const attempts = Array.from({ length: 60 }, (_, k) => ({ tokenId: ids[k % ids.length]!, tableId: (k % 6) + 1 }));
    const results = await Promise.all(
      attempts.map((a, k) =>
        call(k, 'POST', '/allocations', { items: [{ tokenId: a.tokenId, placements: [{ tableId: a.tableId, placement: 'WHOLE' }] }], acknowledgeWarnings: true }),
      ),
    );
    const won = results.filter((r) => r.statusCode === 200).length;
    expect(won).toBe(6);
    expect(results.filter((r) => r.statusCode !== 200).every((r) => r.statusCode === 409)).toBe(true);

    const { state } = await loadFloor(t.db);
    expect(checkInvariants(state)).toEqual([]);
    expect(state.allocations).toHaveLength(6);
    expect(new Set(state.allocations.map((a) => a.tokenId)).size).toBe(6);
  });

  it('15 customers registering on WhatsApp at the same moment all get distinct tokens', async () => {
    await Promise.all(
      Array.from({ length: 15 }, async (_, i) => {
        const phone = `98765${String(i).padStart(5, '0')}`;
        for (const input of [{ text: 'hi' }, { replyId: ID.LANG_EN }, { text: 'register' }, { replyId: ID.SIZE(2) }, { replyId: ID.SHARE_NO }, { replyId: ID.CONFIRM }]) {
          await t.app.whatsapp.receive({ phone, ...input });
        }
      }),
    );
    const rows = await t.db.select().from(tokens);
    expect(rows).toHaveLength(15);
    expect(new Set(rows.map((r) => r.number)).size).toBe(15);
  });

  it('staff seat, move and free tables in parallel without breaking any floor rule', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 8; i++) {
      const id = (await call(0, 'POST', '/tokens', { phone: `98420${String(i).padStart(5, '0')}`, partySize: 4, sharing: false })).json().token.id;
      await call(0, 'POST', '/allocations', { items: [{ tokenId: id, placements: [{ tableId: i + 1, placement: 'WHOLE' }] }] });
      ids.push(id);
    }
    await Promise.all([
      ...ids.map((id, i) => call(i, 'POST', `/tokens/${id}/seat`)),
      ...ids.map((id, i) => call(i + 1, 'POST', `/tokens/${id}/move`, { placements: [{ tableId: 11 + (i % 4), placement: 'WHOLE' }], reason: 'Busy test' })),
      ...[1, 2, 3, 4].map((n, i) => call(i, 'POST', `/tables/${n}/available`)),
    ]);
    const { state } = await loadFloor(t.db);
    expect(checkInvariants(state)).toEqual([]);
  });
});
