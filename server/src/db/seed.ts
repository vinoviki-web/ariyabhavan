import { eq } from 'drizzle-orm';
import { hashPassword, MIN_PASSWORD_LENGTH } from '../auth/password.js';
import { createDb, type Db } from './client.js';
import { floorMeta, restaurantTables, settings, staffUsers } from './schema.js';

/** Pilot floor: tables 1–10 are 4-seaters, 11–20 are 6-seaters. */
export const PILOT_FLOOR = [
  ...Array.from({ length: 10 }, (_, i) => ({ number: i + 1, capacity: 4 })),
  ...Array.from({ length: 10 }, (_, i) => ({ number: i + 11, capacity: 6 })),
];

export const DEFAULT_SETTINGS: Record<string, unknown> = {
  restaurantName: 'Nagerkovil Arya Bhavan',
  // Monday–Sunday, 24h local time. Adjust from the admin screen later.
  openingHours: { open: '06:00', close: '22:30' },
  timezone: 'Asia/Kolkata',
  // OPEN | CLOSED | EMERGENCY (Q56–Q60)
  operatingMode: 'OPEN',
  sharingEnabled: true,
};

/** Inserts the floor and default settings if they are missing. Safe to run repeatedly. */
export async function seedFloorAndSettings(db: Db) {
  await db.insert(restaurantTables).values(PILOT_FLOOR).onConflictDoNothing();
  await db.insert(floorMeta).values({ id: 1, version: 0 }).onConflictDoNothing();
  await db
    .insert(settings)
    .values(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value })))
    .onConflictDoNothing();
}

export async function seedAdmin(db: Db, admin: { email: string; name: string; password: string }) {
  const existing = await db
    .select({ id: staffUsers.id })
    .from(staffUsers)
    .where(eq(staffUsers.role, 'ADMIN'))
    .limit(1);
  if (existing.length > 0) return false;
  if (admin.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`SEED_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  await db.insert(staffUsers).values({
    email: admin.email.toLowerCase(),
    name: admin.name,
    role: 'ADMIN',
    passwordHash: await hashPassword(admin.password),
    mustChangePassword: true,
  });
  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { DATABASE_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_NAME, SEED_ADMIN_PASSWORD } = process.env;
  if (!DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const { db, pool } = createDb(DATABASE_URL);
  try {
    await seedFloorAndSettings(db);
    console.log('Floor (20 tables) and default settings ready.');
    if (SEED_ADMIN_EMAIL && SEED_ADMIN_PASSWORD) {
      const created = await seedAdmin(db, {
        email: SEED_ADMIN_EMAIL,
        name: SEED_ADMIN_NAME ?? 'Admin',
        password: SEED_ADMIN_PASSWORD,
      });
      console.log(created ? `Admin ${SEED_ADMIN_EMAIL} created.` : 'An admin already exists; skipped.');
    }
  } finally {
    await pool.end();
  }
}
