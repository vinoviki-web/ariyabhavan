#!/usr/bin/env node
/**
 * Runs the pilot on this Mac (Phase 8). Usage: npm run pilot -- <command>
 *
 *   setup       create .env.pilot and the pilot database (once)
 *   deploy      check + test + build, back up, migrate, restart (every update)
 *   install     start automatically at login, restart after crashes, keep the Mac awake, nightly backup
 *   uninstall   remove all of the above
 *   status      is it running? last backup?
 *   restart     restart the server
 *   logs        show the latest server log lines
 *   backup      back up the pilot database now
 *   restore F   put back backup file F (asks first; backs up the current data before)
 *
 * The pilot uses its own database and settings (.env.pilot), separate from development.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENV_FILE = join(ROOT, '.env.pilot');
const PILOT_DB = 'ariyabhavan_pilot';
const PILOT_PORT = '8080';
const PG_BIN = '/Applications/Postgres.app/Contents/Versions/latest/bin';
const LOG_DIR = join(homedir(), 'Library', 'Logs', 'AryaBhavan');
const AGENTS = join(homedir(), 'Library', 'LaunchAgents');
const UID = process.getuid();
const NODE = process.execPath;
const PATH = [dirname(NODE), PG_BIN, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');

const LABELS = {
  server: 'in.aryabhavan.queue',
  awake: 'in.aryabhavan.keepawake',
  backup: 'in.aryabhavan.backup',
};

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
const quiet = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', cwd: ROOT });
const nodeWithEnv = (script, ...args) => run(NODE, [`--env-file=${ENV_FILE}`, join(ROOT, script), ...args]);

function readEnv() {
  if (!existsSync(ENV_FILE)) fail('No .env.pilot yet. Run: npm run pilot -- setup');
  const env = {};
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
  return env;
}

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

function setEnvLine(text, key, value) {
  const re = new RegExp(`^${key}=.*$`, 'm');
  return re.test(text) ? text.replace(re, `${key}=${value}`) : `${text.trimEnd()}\n${key}=${value}\n`;
}

// ── setup ──────────────────────────────────────────────────────────────────
function setup() {
  if (existsSync(ENV_FILE)) {
    console.log('.env.pilot already exists; keeping it.');
  } else {
    // Start from the development settings (Gmail, Meta keys, first admin), then point at the pilot database.
    let text = existsSync(join(ROOT, '.env')) ? readFileSync(join(ROOT, '.env'), 'utf8') : readFileSync(join(ROOT, '.env.example'), 'utf8');
    text = `# Pilot settings (Phase 8). Separate from .env (development). Never commit or share this file.\n${text}`;
    text = setEnvLine(text, 'DATABASE_URL', `postgres://localhost:5432/${PILOT_DB}`);
    text = setEnvLine(text, 'PORT', PILOT_PORT);
    text = setEnvLine(text, 'HOST', '127.0.0.1');
    text = setEnvLine(text, 'APP_URL', `http://localhost:${PILOT_PORT}`);
    text = setEnvLine(text, 'BACKUP_DIR', join(homedir(), 'AryaBhavanBackups'));
    // Secure cookies follow APP_URL (on for https), so switching to the public address needs no other change.
    text = text.replace(/^COOKIE_SECURE=.*\n?/m, '');
    writeFileSync(ENV_FILE, text, { mode: 0o600 });
    console.log('Created .env.pilot (copied from .env, using the pilot database).');
  }
  const exists = quiet(join(PG_BIN, 'psql'), ['-d', 'postgres', '-Atc', `select 1 from pg_database where datname='${PILOT_DB}'`]);
  if (exists.status !== 0) fail(`Cannot reach PostgreSQL. Is Postgres.app running?\n${exists.stderr}`);
  if (exists.stdout.trim() !== '1') {
    run(join(PG_BIN, 'createdb'), [PILOT_DB]);
    console.log(`Created database ${PILOT_DB}.`);
  }
  build();
  nodeWithEnv('server/dist/db/migrate.js');
  nodeWithEnv('server/dist/db/seed.js');
  console.log('\n✓ Pilot ready. Next: npm run pilot -- install');
}

// ── deploy ─────────────────────────────────────────────────────────────────
function build() {
  run('npm', ['run', 'build']);
}

function deploy() {
  readEnv();
  console.log('1/5 Checking the code…');
  run('npm', ['run', 'typecheck']);
  console.log('2/5 Running all tests (the pilot is not touched if any fail)…');
  run('npm', ['test']);
  console.log('3/5 Building…');
  build();
  console.log('4/5 Backing up the pilot data, then updating the database…');
  backup('before-update');
  nodeWithEnv('server/dist/db/migrate.js');
  console.log('5/5 Restarting…');
  if (isLoaded(LABELS.server)) restart();
  else console.log('Service not installed yet. Run: npm run pilot -- install');
  console.log('\n✓ Deployed.');
}

// ── macOS background services (launchd) ──────────────────────────────────
const plistPath = (label) => join(AGENTS, `${label}.plist`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function plist(label, args, extra = '') {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${esc(a)}</string>`).join('\n')}
  </array>
  <key>WorkingDirectory</key><string>${esc(ROOT)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${esc(PATH)}</string>
    <key>NODE_ENV</key><string>production</string>
  </dict>
  <key>StandardOutPath</key><string>${esc(join(LOG_DIR, `${label}.log`))}</string>
  <key>StandardErrorPath</key><string>${esc(join(LOG_DIR, `${label}.log`))}</string>
${extra}</dict>
</plist>
`;
}

const isLoaded = (label) => quiet('launchctl', ['print', `gui/${UID}/${label}`]).status === 0;

function load(label, content) {
  const file = plistPath(label);
  if (isLoaded(label)) quiet('launchctl', ['bootout', `gui/${UID}/${label}`]);
  writeFileSync(file, content);
  run('launchctl', ['bootstrap', `gui/${UID}`, file]);
}

function install() {
  readEnv();
  if (!existsSync(join(ROOT, 'server/dist/index.js'))) fail('Not built yet. Run: npm run pilot -- setup');
  mkdirSync(LOG_DIR, { recursive: true });
  mkdirSync(AGENTS, { recursive: true });
  // The server: starts at login, restarted 10 s after any crash (e.g. if PostgreSQL was not up yet).
  load(
    LABELS.server,
    plist(LABELS.server, [NODE, `--env-file=${ENV_FILE}`, join(ROOT, 'server/dist/index.js')], `  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
`),
  );
  // Keeps the Mac from sleeping while it is on charger power (the lid must stay open).
  load(LABELS.awake, plist(LABELS.awake, ['/usr/bin/caffeinate', '-s', '-i'], `  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
`));
  // Nightly backup at 23:45 (also runs at wake-up if the Mac was asleep then).
  load(LABELS.backup, plist(LABELS.backup, [NODE, `--env-file=${ENV_FILE}`, join(ROOT, 'server/dist/db/backup.js')], `  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>23</integer><key>Minute</key><integer>45</integer></dict>
`));
  console.log(`\n✓ Installed. The dashboard is at http://localhost:${readEnv().PORT ?? PILOT_PORT}`);
  console.log(`  Logs: ${LOG_DIR}`);
}

function uninstall() {
  for (const label of Object.values(LABELS)) {
    if (isLoaded(label)) quiet('launchctl', ['bootout', `gui/${UID}/${label}`]);
    if (existsSync(plistPath(label))) unlinkSync(plistPath(label));
  }
  console.log('✓ Removed. The pilot no longer starts by itself. (Data and backups are kept.)');
}

function restart() {
  run('launchctl', ['kickstart', '-k', `gui/${UID}/${LABELS.server}`]);
  console.log('✓ Restarted.');
}

async function status() {
  const env = readEnv();
  const port = env.PORT ?? PILOT_PORT;
  for (const [name, label] of Object.entries(LABELS)) {
    console.log(`${name.padEnd(7)} ${isLoaded(label) ? 'installed' : 'NOT installed'}`);
  }
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`);
    console.log(`health  ${res.ok ? 'OK' : `PROBLEM (${res.status})`} — http://localhost:${port}`);
  } catch {
    console.log(`health  NOT RUNNING on port ${port} — see: npm run pilot -- logs`);
  }
  console.log(`address ${env.APP_URL ?? '(APP_URL not set)'}`);
  console.log(`whatsapp ${env.WHATSAPP_MODE === 'meta' ? 'real (Meta)' : 'simulator'}`);
  // .env.pilot holds the Meta access token and app secret: only this Mac user may read it.
  const mode = statSync(ENV_FILE).mode & 0o777;
  console.log(`secrets ${mode & 0o077 ? `WARNING: .env.pilot can be read by others — run: chmod 600 .env.pilot` : '.env.pilot readable only by you'}`);
  const dir = env.BACKUP_DIR || join(ROOT, 'backups');
  const { latestBackup } = await import(join(ROOT, 'server/dist/db/backups.js'));
  const last = latestBackup(dir);
  console.log(`backup  ${last ? `${last.at.toLocaleString('en-IN')} (${last.file})` : `none yet in ${dir}`}`);
}

function logs() {
  const file = join(LOG_DIR, `${LABELS.server}.log`);
  if (!existsSync(file)) fail('No log yet. Is the service installed?');
  run('tail', ['-n', '60', file]);
}

function backup(label) {
  nodeWithEnv('server/dist/db/backup.js', ...(label ? [label] : []));
}

async function restore(given) {
  const file = given && resolve(given);
  if (!file || !existsSync(file)) fail('Give a backup file: npm run pilot -- restore ~/AryaBhavanBackups/ariyabhavan-….dump');
  const env = readEnv();
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    `This replaces ALL pilot data with the copy in\n  ${file}\nThe current data is backed up first. Type RESTORE to continue: `,
  );
  rl.close();
  if (answer.trim() !== 'RESTORE') fail('Cancelled. Nothing changed.');
  const wasRunning = isLoaded(LABELS.server);
  if (wasRunning) quiet('launchctl', ['bootout', `gui/${UID}/${LABELS.server}`]);
  try {
    // The safety copy gets its own name, so it can never replace the file being restored.
    backup('before-restore');
    run(join(PG_BIN, 'pg_restore'), ['--clean', '--if-exists', '--no-owner', '-d', env.DATABASE_URL, file]);
    console.log('✓ Restored.');
  } finally {
    if (wasRunning) run('launchctl', ['bootstrap', `gui/${UID}`, plistPath(LABELS.server)]);
  }
}

const [command, arg] = process.argv.slice(2);
const commands = { setup, deploy, install, uninstall, status, restart, logs, backup, restore: () => restore(arg) };
if (!commands[command]) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\*\n/, '').replace(/^ \* ?/gm, ''));
  process.exit(command ? 1 : 0);
}
await commands[command]();
