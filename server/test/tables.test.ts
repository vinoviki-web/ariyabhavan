import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedFloorAndSettings } from '../src/db/seed.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'staff@test.local', password: 'correct-horse' });
});
afterEach(async () => t.close());

describe('tables', () => {
  it('needs a signed-in user', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/tables' });
    expect(res.statusCode).toBe(401);
  });

  it('lists the pilot floor: 10 four-seaters and 10 six-seaters, 100 seats', async () => {
    const loginRes = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'staff@test.local', password: 'correct-horse' },
    });
    const res = await t.app.inject({
      method: 'GET',
      url: '/api/tables',
      cookies: sessionCookie(loginRes),
    });
    const { tables } = res.json() as { tables: { number: number; capacity: number; seatsPerSide: number }[] };

    expect(tables).toHaveLength(20);
    expect(tables.filter((x) => x.capacity === 4).map((x) => x.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(tables.filter((x) => x.capacity === 6).map((x) => x.number)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(tables.reduce((sum, x) => sum + x.capacity, 0)).toBe(100);
    expect(tables.every((x) => x.seatsPerSide === x.capacity / 2)).toBe(true);
  });

  it('seeding twice does not duplicate tables', async () => {
    await seedFloorAndSettings(t.db);
    const rows = await t.db.query.restaurantTables.findMany();
    expect(rows).toHaveLength(20);
  });
});
