import { inArray } from 'drizzle-orm';
import { settings } from '../db/schema.js';
import { RESTAURANT_TIMEZONE } from '../floor/time.js';
import type { DbOrTx } from '../floor/store.js';

export type Hours = { open: string; close: string };
export type OperatingMode = 'OPEN' | 'CLOSED' | 'EMERGENCY';

/** "HH:MM" in the restaurant's time zone. */
export function localTime(at: Date, timeZone = RESTAURANT_TIMEZONE) {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

export function withinHours(at: Date, hours: Hours) {
  const now = localTime(at);
  return hours.open <= hours.close ? now >= hours.open && now < hours.close : now >= hours.open || now < hours.close;
}

/** Whether new WhatsApp registrations are accepted right now (Q56). */
export async function registrationState(db: DbOrTx, at: Date, staffAvailable = true) {
  const rows = await db.select().from(settings).where(inArray(settings.key, ['openingHours', 'operatingMode']));
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const hours = (get('openingHours') as Hours | undefined) ?? { open: '06:00', close: '22:30' };
  const mode = ((get('operatingMode') as OperatingMode | undefined) ?? 'OPEN') as OperatingMode;
  const inHours = withinHours(at, hours);
  // Paused when the restaurant's screens are offline (internet down): staff are on paper (Q66).
  const noStaff = mode === 'OPEN' && inHours && !staffAvailable;
  return { open: mode === 'OPEN' && inHours && !noStaff, mode, hours, noStaff };
}
