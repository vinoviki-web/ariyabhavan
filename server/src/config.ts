import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  // Only this computer by default; set HOST=0.0.0.0 to test from a tablet on the same Wi-Fi.
  HOST: z.string().default('127.0.0.1'),
  // Secure session cookies (HTTPS only). Left unset, it follows APP_URL: on for https://, off for http://.
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(12),
  // 'simulator' = built-in chat simulator (no real WhatsApp); 'meta' = Meta WhatsApp Cloud API.
  WHATSAPP_MODE: z.enum(['simulator', 'meta']).default('simulator'),
  META_ACCESS_TOKEN: z.string().optional(),
  META_PHONE_NUMBER_ID: z.string().optional(),
  // Used to check that webhook calls really come from Meta.
  META_APP_SECRET: z.string().optional(),
  // Any secret word you choose; entered again in the Meta app when setting up the webhook.
  META_VERIFY_TOKEN: z.string().optional(),
  META_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v25.0'),
  // Optional: the WhatsApp Business Account ID (API Setup page), to show template approval status in Admin.
  META_BUSINESS_ACCOUNT_ID: z.string().regex(/^\d+$/, 'digits only').optional(),
  // Where staff open the dashboard; used in password-reset links.
  APP_URL: z.string().url().default('http://localhost:3000'),
  // 'dev' = emails are shown on the admin's Dev email page, never sent; 'smtp' = really sent (e.g. Gmail).
  MAIL_MODE: z.enum(['dev', 'smtp']).default('dev'),
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().default(465),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  // Minutes with no staff screen online before the WhatsApp bot stops giving new tokens (Q66).
  STAFF_OFFLINE_PAUSE_MINUTES: z.coerce.number().min(1).default(3),
  // Where database backups are saved, and how many days of them to keep (Phase 8).
  BACKUP_DIR: z.string().optional(),
  BACKUP_KEEP_DAYS: z.coerce.number().int().min(1).default(30),
});

const required = (cfg: Record<string, unknown>, keys: string[], when: string) =>
  keys.filter((k) => !cfg[k]).map((k) => `${k}: required when ${when}`);

export type Config = Omit<z.infer<typeof schema>, 'COOKIE_SECURE' | 'BACKUP_DIR'> & { COOKIE_SECURE: boolean; BACKUP_DIR: string };

/** Backups go to backups/ in the project folder unless BACKUP_DIR says otherwise. */
export const DEFAULT_BACKUP_DIR = fileURLToPath(new URL('../../backups', import.meta.url));

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join('\n  ')}`);
  }
  const missing = [
    ...(parsed.data.WHATSAPP_MODE === 'meta'
      ? required(parsed.data, ['META_ACCESS_TOKEN', 'META_PHONE_NUMBER_ID', 'META_APP_SECRET', 'META_VERIFY_TOKEN'], 'WHATSAPP_MODE=meta')
      : []),
    ...(parsed.data.MAIL_MODE === 'smtp' ? required(parsed.data, ['SMTP_USER', 'SMTP_PASS'], 'MAIL_MODE=smtp') : []),
  ];
  const httpsUrl = parsed.data.APP_URL.startsWith('https://');
  if (httpsUrl && parsed.data.COOKIE_SECURE === false) {
    missing.push('COOKIE_SECURE: must not be false when APP_URL is https:// (staff sign-ins would not be protected)');
  }
  if (missing.length) throw new Error(`Invalid configuration:\n  ${missing.join('\n  ')}`);
  return {
    ...parsed.data,
    COOKIE_SECURE: parsed.data.COOKIE_SECURE ?? httpsUrl,
    BACKUP_DIR: parsed.data.BACKUP_DIR ?? DEFAULT_BACKUP_DIR,
  };
}
