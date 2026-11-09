import { mkdtempSync, rmSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BACKUP_DIR, loadConfig } from '../src/config.js';
import { backupFileName, freshBackupPath, latestBackup, pruneBackups } from '../src/db/backups.js';
import { createTestApp, createUser, sessionCookie } from './helpers.js';

const BASE = { DATABASE_URL: 'postgres://localhost/x' };
const DAY = 24 * 60 * 60 * 1000;

describe('pilot settings', () => {
  it('secure cookies follow the address when not set', () => {
    expect(loadConfig({ ...BASE }).COOKIE_SECURE).toBe(false);
    expect(loadConfig({ ...BASE, APP_URL: 'https://arya.example.ts.net' }).COOKIE_SECURE).toBe(true);
    expect(loadConfig({ ...BASE, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
  });

  it('refuses insecure cookies on an https address', () => {
    expect(() => loadConfig({ ...BASE, APP_URL: 'https://arya.example.ts.net', COOKIE_SECURE: 'false' })).toThrow(
      /COOKIE_SECURE: must not be false/,
    );
  });

  it('backups default to the project backups folder, kept 30 days', () => {
    const c = loadConfig({ ...BASE });
    expect(c.BACKUP_DIR).toBe(DEFAULT_BACKUP_DIR);
    expect(c.BACKUP_KEEP_DAYS).toBe(30);
    expect(loadConfig({ ...BASE, BACKUP_DIR: '/tmp/b', BACKUP_KEEP_DAYS: '7' })).toMatchObject({ BACKUP_DIR: '/tmp/b', BACKUP_KEEP_DAYS: 7 });
  });
});

describe('backup files', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'arya-backups-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const make = (name: string, ageDays: number, now: Date) => {
    const file = join(dir, name);
    writeFileSync(file, 'x');
    const t = new Date(now.getTime() - ageDays * DAY);
    utimesSync(file, t, t);
    return file;
  };

  it('names files by restaurant date and time', () => {
    // 18:15 UTC = 23:45 in India
    expect(backupFileName(new Date('2026-11-09T18:15:07Z'))).toBe('ariyabhavan-2026-11-09-23-45-07.dump');
    expect(backupFileName(new Date('2026-11-09T18:15:07Z'), 'before-restore')).toBe('ariyabhavan-2026-11-09-23-45-07-before-restore.dump');
  });

  it('never reuses the name of an existing backup', () => {
    // A restore's safety copy, made in the same second as the copy being restored, must not overwrite it.
    const now = new Date('2026-11-09T18:15:07Z');
    const first = freshBackupPath(dir, now);
    writeFileSync(first, 'original');
    const second = freshBackupPath(dir, now);
    expect(second).not.toBe(first);
    expect(second.endsWith('ariyabhavan-2026-11-09-23-45-07-2.dump')).toBe(true);
  });

  it('finds the newest backup, or none', () => {
    const now = new Date();
    expect(latestBackup(dir)).toBeNull();
    expect(latestBackup(join(dir, 'missing'))).toBeNull();
    make('ariyabhavan-a.dump', 3, now);
    const newest = make('ariyabhavan-b.dump', 1, now);
    make('notes.txt', 0, now);
    expect(latestBackup(dir)?.file).toBe(newest);
  });

  it('deletes backups older than the keep period, never the newest', () => {
    const now = new Date();
    const old = make('ariyabhavan-old.dump', 40, now);
    const recent = make('ariyabhavan-recent.dump', 5, now);
    const other = make('something-else.dump', 90, now);
    expect(pruneBackups(dir, 30, now)).toEqual([old]);
    expect([existsSync(old), existsSync(recent), existsSync(other)]).toEqual([false, true, true]);

    // Even if the Mac was off for weeks, the last copy is kept.
    const lonely = mkdtempSync(join(tmpdir(), 'arya-backups-'));
    const only = join(lonely, 'ariyabhavan-only.dump');
    writeFileSync(only, 'x');
    const t = new Date(now.getTime() - 60 * DAY);
    utimesSync(only, t, t);
    expect(pruneBackups(lonely, 30, now)).toEqual([]);
    rmSync(lonely, { recursive: true, force: true });
  });
});

describe('on the internet', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let dir: string;
  afterEach(async () => {
    await t.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('sends browser protection headers, plus HSTS on https', async () => {
    dir = mkdtempSync(join(tmpdir(), 'arya-backups-'));
    t = await createTestApp({ BACKUP_DIR: dir });
    const plain = await t.app.inject({ method: 'GET', url: '/api/health' });
    expect(plain.headers).toMatchObject({ 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin' });
    expect(plain.headers['content-security-policy']).toContain("script-src 'self'");
    expect(plain.headers['strict-transport-security']).toBeUndefined();
    await t.close();

    t = await createTestApp({ BACKUP_DIR: dir, APP_URL: 'https://arya.example.ts.net' });
    const secure = await t.app.inject({ method: 'GET', url: '/api/health' });
    expect(secure.headers['strict-transport-security']).toBe('max-age=15552000');
  });

  it('sign-in cookie is Secure on an https address', async () => {
    dir = mkdtempSync(join(tmpdir(), 'arya-backups-'));
    t = await createTestApp({ BACKUP_DIR: dir, APP_URL: 'https://arya.example.ts.net' });
    await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
    const res = await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.local', password: 'correct-horse' } });
    expect(res.cookies.find((c) => c.name === 'sid')).toMatchObject({ secure: true, httpOnly: true });
  });

  it('admin can see when the last backup was made', async () => {
    dir = mkdtempSync(join(tmpdir(), 'arya-backups-'));
    t = await createTestApp({ BACKUP_DIR: dir });
    await createUser(t.db, { email: 'admin@test.local', password: 'correct-horse', role: 'ADMIN' });
    const admin = sessionCookie(
      await t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@test.local', password: 'correct-horse' } }),
    );
    const before = (await t.app.inject({ method: 'GET', url: '/api/admin/connections', cookies: admin })).json();
    expect(before.lastBackupAt).toBeNull();
    writeFileSync(join(dir, 'ariyabhavan-2026-11-09-23-45.dump'), 'x');
    const after = (await t.app.inject({ method: 'GET', url: '/api/admin/connections', cookies: admin })).json();
    expect(new Date(after.lastBackupAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
  });
});
