import { sql } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';
import { staffUsers } from '../src/db/schema.js';
import { seedFloorAndSettings } from '../src/db/seed.js';
import { TEST_DATABASE_URL } from './global-setup.js';

export async function createTestApp() {
  const config = loadConfig({ DATABASE_URL: TEST_DATABASE_URL, SESSION_TTL_HOURS: '12' });
  const { db, pool } = createDb(TEST_DATABASE_URL);
  await db.execute(
    sql`truncate audit_events, sessions, staff_users, restaurant_tables, settings restart identity cascade`,
  );
  await seedFloorAndSettings(db);
  const app = await buildApp({ db, config, logger: false });
  return {
    app,
    db,
    close: async () => {
      await app.close();
      await pool.end();
    },
  };
}

export async function createUser(
  db: Awaited<ReturnType<typeof createTestApp>>['db'],
  opts: { email: string; password: string; role?: 'ADMIN' | 'STAFF'; active?: boolean },
) {
  const [user] = await db
    .insert(staffUsers)
    .values({
      email: opts.email,
      name: opts.email.split('@')[0]!,
      role: opts.role ?? 'STAFF',
      active: opts.active ?? true,
      passwordHash: await hashPassword(opts.password),
    })
    .returning();
  return user!;
}

/** Extracts the session cookie from a login response, ready to send back. */
export function sessionCookie(res: { cookies: { name: string; value: string }[] }) {
  const c = res.cookies.find((c) => c.name === 'sid');
  if (!c) throw new Error('no session cookie in response');
  return { sid: c.value };
}
