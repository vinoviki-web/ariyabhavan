import { loadConfig } from '../config.js';
import { pruneBackups, runBackup } from './backups.js';

/**
 * Saves a full copy of the database to BACKUP_DIR (default backups/, git-ignored)
 * and deletes copies older than BACKUP_KEEP_DAYS. Runs nightly during the pilot.
 */
const config = loadConfig();
// npm run pilot -- restore passes "before-restore" so its safety copy is easy to find.
const label = process.argv[2] ?? '';
const file = runBackup(config.DATABASE_URL, config.BACKUP_DIR, new Date(), label);
console.log(`Backup saved: ${file}`);
for (const removed of pruneBackups(config.BACKUP_DIR, config.BACKUP_KEEP_DAYS)) {
  console.log(`Old backup deleted: ${removed}`);
}
