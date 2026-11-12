import { eq, sql } from 'drizzle-orm';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/password.js';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db/client.js';
import { settings, staffUsers } from '../src/db/schema.js';
import { seedFloorAndSettings } from '../src/db/seed.js';
import { TEST_DATABASE_URL } from './global-setup.js';

export async function createTestApp(env: Record<string, string> = {}) {
  const config = loadConfig({ DATABASE_URL: TEST_DATABASE_URL, SESSION_TTL_HOURS: '12', ...env });
  const { db, pool } = createDb(TEST_DATABASE_URL);
  await db.execute(
    sql`truncate audit_events, sessions, staff_users, restaurant_tables, settings, tokens, allocations, suggestion_rejections, daily_counters, floor_meta, customers, wa_sessions, wa_messages, change_requests, password_resets, dev_mail, business_days, report_snapshots restart identity cascade`,
  );
  await seedFloorAndSettings(db);
  // Open all day, so tests pass whatever the time; closing hours are tested explicitly.
  await db.update(settings).set({ value: { open: '00:00', close: '24:00' } }).where(eq(settings.key, 'openingHours'));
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
  /** Users are ready to work by default; pass mustChangePassword: true for a temporary password. */
  opts: { email: string; password: string; role?: 'ADMIN' | 'STAFF'; active?: boolean; mustChangePassword?: boolean },
) {
  const [user] = await db
    .insert(staffUsers)
    .values({
      email: opts.email,
      name: opts.email.split('@')[0]!,
      role: opts.role ?? 'STAFF',
      active: opts.active ?? true,
      mustChangePassword: opts.mustChangePassword ?? false,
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
