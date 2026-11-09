import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const PREFIX = 'ariyabhavan-';
const SUFFIX = '.dump';
const DAY_MS = 24 * 60 * 60 * 1000;

/** ariyabhavan-2026-11-09-23-45-00.dump, in restaurant time. */
export function backupFileName(now: Date, label = ''): string {
  const stamp = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'medium' })
    .format(now)
    .replace(/[ :]/g, '-');
  return `${PREFIX}${stamp}${label ? `-${label}` : ''}${SUFFIX}`;
}

function listBackups(dir: string) {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((n) => n.startsWith(PREFIX) && n.endsWith(SUFFIX))
    .map((n) => ({ file: join(dir, n), at: statSync(join(dir, n)).mtime }));
}

/** The newest backup file, or null when there is none yet. */
export function latestBackup(dir: string): { file: string; at: Date } | null {
  return listBackups(dir).sort((a, b) => b.at.getTime() - a.at.getTime())[0] ?? null;
}

/** Deletes backups older than keepDays, always keeping the newest one. Returns the deleted files. */
export function pruneBackups(dir: string, keepDays: number, now = new Date()): string[] {
  const newest = latestBackup(dir)?.file;
  const old = listBackups(dir).filter((b) => b.file !== newest && now.getTime() - b.at.getTime() > keepDays * DAY_MS);
  for (const b of old) unlinkSync(b.file);
  return old.map((b) => b.file);
}

/** A path in dir that does not exist yet, so a backup never overwrites another one. */
export function freshBackupPath(dir: string, now: Date, label = ''): string {
  const name = backupFileName(now, label);
  let file = join(dir, name);
  for (let n = 2; existsSync(file); n++) file = join(dir, name.replace(SUFFIX, `-${n}${SUFFIX}`));
  return file;
}

/**
 * Saves a full copy of the database with pg_dump. Restore with pg_restore (see npm run pilot -- restore).
 * label marks special copies, e.g. "before-restore".
 */
export function runBackup(databaseUrl: string, dir: string, now = new Date(), label = ''): string {
  mkdirSync(dir, { recursive: true });
  const file = freshBackupPath(dir, now, label);
  execFileSync('pg_dump', ['--format=custom', `--file=${file}`, databaseUrl], { stdio: 'inherit' });
  return file;
}
