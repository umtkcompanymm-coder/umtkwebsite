// ============================================================
//  DB Migration Runner — schema versioning for PostgreSQL
// ============================================================
// 🔐 M-4 — Schema source အမြဲတမ်းတစ်ခုတည်း — **src/schema.sql ကို canonical အဖြစ် သတ်မှတ်သည်**။
// · setup/boot (ensureSetup → runMigrations) — 001 → 013 အစဉ်လိုက် apply (schema_migrations tracking)
// · tests — schema.sql ကို တစ်ကြိမ်လုပ် လုပ်၍ တည်ဆောက်သည် (fresh-DB snapshot)
// · 001_initial_schema/up.sql သည် schema.sql ၏ မိတ္တူ (snapshot) ဖြစ်ရမည် — drift ဖြစ်ပါက
//   test/schema-sync.test.js က ဖမ်းသည် — schema.sql ပြင်ပြီး 001 ကိုပါ နှိုက်ပြင်ပါ။
// · ဖိုင်အသစ်ထည့်လျှင် — src/migrations/NNN_name/up.sql (+ optional down.sql) — NNN ဆက်လက်နံပါတ်
//
// Tracks applied migrations in a `schema_migrations` table.
// Each migration is a directory with `up.sql` (required) and `down.sql` (optional).
//
// Usage:
//   import { runMigrations, rollbackLast, getMigrationStatus } from './migrations/runner.js';
//   await runMigrations(pool);        // apply all pending
//   await rollbackLast(pool, 1);      // rollback last 1 migration
//   await getMigrationStatus(pool);   // list applied/pending
//
// CLI (package.json scripts):
//   node src/migrations/cli.js migrate
//   node src/migrations/cli.js rollback
//   node src/migrations/cli.js status
// ============================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = __dirname;

/**
 * Compute SHA-256 checksum of a file (first 16 hex chars).
 * @param {string} filePath
 * @returns {string}
 */
function computeChecksum(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  return crypto.createHash('sha256').update(content).digest('hex').slice(0, 16);
}

/**
 * Ensure the schema_migrations tracking table exists.
 * @param {import('pg').Pool} pool
 */
async function ensureMigrationsTable(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
      checksum    TEXT NOT NULL DEFAULT ''
    );
  `);
}

/**
 * Get all migration directories sorted by version number.
 * @returns {{ version: string, name: string, dir: string }[]}
 */
function discoverMigrations() {
  const entries = fs.readdirSync(MIGRATIONS_DIR, { withFileTypes: true });
  const dirs = entries
    .filter((e) => e.isDirectory() && /^\d{3}_/.test(e.name))
    .map((e) => {
      const version = e.name.split('_')[0];
      const name = e.name;
      const dir = path.join(MIGRATIONS_DIR, name);
      if (!fs.existsSync(path.join(dir, 'up.sql'))) {
        console.warn(`⚠️  Migration ${name} missing up.sql — skipped`);
        return null;
      }
      return { version, name, dir };
    })
    .filter(Boolean)
    .sort((a, b) => a.version.localeCompare(b.version));
  return dirs;
}

/**
 * Get applied migration versions from DB.
 * @param {import('pg').Pool} pool
 * @returns {Promise<Map<string, { name: string, applied_at: Date, checksum: string }>>}
 */
async function getAppliedMigrations(pool) {
  const result = await pool.query('SELECT version, name, applied_at, checksum FROM schema_migrations ORDER BY version');
  const map = new Map();
  for (const row of result.rows) {
    map.set(row.version, { name: row.name, applied_at: row.applied_at, checksum: row.checksum });
  }
  return map;
}

/**
 * Apply a single migration (up.sql).
 * @param {import('pg').Pool} pool
 * @param {{ version: string, name: string, dir: string }} migration
 */
async function applyMigration(pool, migration) {
  const upSql = fs.readFileSync(path.join(migration.dir, 'up.sql'), 'utf8');
  const checksum = computeChecksum(path.join(migration.dir, 'up.sql'));

  console.log(`  ▶ Applying ${migration.name}…`);
  await pool.query('BEGIN');
  try {
    await pool.query(upSql);
    await pool.query(
      'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
      [migration.version, migration.name, checksum]
    );
    await pool.query('COMMIT');
    console.log(`  ✅ ${migration.name} applied`);
  } catch (e) {
    await pool.query('ROLLBACK');
    console.error(`  ❌ ${migration.name} FAILED: ${e.message}`);
    throw e;
  }
}

/**
 * Rollback a single migration (down.sql).
 * @exports rollbackMigration
 * @param {import('pg').Pool} pool
 * @param {{ version: string, name: string, dir: string }} migration
 */
export async function rollbackMigration(pool, migration) {
  const downPath = path.join(migration.dir, 'down.sql');
  if (!fs.existsSync(downPath)) {
    console.warn(`  ⚠️  ${migration.name} has no down.sql — skipping rollback`);
    return;
  }
  const downSql = fs.readFileSync(downPath, 'utf8');

  // 🔐 MA-03 Package 5 — protect unresolved restore recovery evidence.
  // Migration 049 creates restore_attempt_markers. Rolling it back drops the
  // table and destroys evidence needed to reconcile COMMIT acknowledgement loss.
  if (migration.name === '049_restore_attempt_markers') {
    try {
      const exists = await pool.query("SELECT to_regclass('public.restore_attempt_markers') AS t");
      if (exists.rows?.[0]?.t) {
        const countRes = await pool.query('SELECT count(*)::int AS n FROM restore_attempt_markers');
        const markerCount = countRes.rows?.[0]?.n || 0;
        const force = String(process.env.ALLOW_RESTORE_MARKER_ROLLBACK || '').toLowerCase() === 'true';
        if (markerCount > 0 && !force) {
          throw new Error(`Rollback of ${migration.name} is blocked: restore_attempt_markers contains ${markerCount} row(s). Export or reconcile them first, or set ALLOW_RESTORE_MARKER_ROLLBACK=true to override.`);
        }
      }
    } catch (e) {
      if (/Rollback of .* is blocked/.test(e?.message || '')) throw e;
      // If the guard query fails, fail closed for this migration.
      throw new Error(`Rollback of ${migration.name} is blocked: could not verify restore_attempt_markers (${e?.message || e}).`);
    }
  }

  console.log(`  ◀ Rolling back ${migration.name}…`);
  await pool.query('BEGIN');
  try {
    await pool.query(downSql);
    await pool.query('DELETE FROM schema_migrations WHERE version = $1', [migration.version]);
    await pool.query('COMMIT');
    console.log(`  ✅ ${migration.name} rolled back`);
  } catch (e) {
    await pool.query('ROLLBACK');
    console.error(`  ❌ Rollback ${migration.name} FAILED: ${e.message}`);
    throw e;
  }
}

/**
 * Run all pending migrations.
 * @param {import('pg').Pool} pool
 * @returns {Promise<{ applied: number, skipped: number }>}
 */
export async function runMigrations(pool) {
  await ensureMigrationsTable(pool);
  const all = discoverMigrations();
  const applied = await getAppliedMigrations(pool);

  const pending = all.filter((m) => !applied.has(m.version));

  if (pending.length === 0) {
    console.log('✅ All migrations already applied');
    return { applied: 0, skipped: all.length };
  }

  console.log(`📦 ${pending.length} migration(s) to apply:`);
  for (const m of pending) {
    await applyMigration(pool, m);
  }
  console.log(`\n✅ ${pending.length} migration(s) applied successfully`);
  return { applied: pending.length, skipped: all.length - pending.length };
}

/**
 * Rollback the last N migrations.
 * @param {import('pg').Pool} pool
 * @param {number} [count=1]
 */
export async function rollbackLast(pool, count = 1) {
  await ensureMigrationsTable(pool);
  const all = discoverMigrations();
  const applied = await getAppliedMigrations(pool);

  const appliedVersions = all
    .filter((m) => applied.has(m.version))
    .reverse()
    .slice(0, count);

  if (appliedVersions.length === 0) {
    console.log('✅ Nothing to rollback');
    return;
  }

  console.log(`⏪ Rolling back ${appliedVersions.length} migration(s):`);
  for (const m of appliedVersions) {
    await rollbackMigration(pool, m);
  }
  console.log(`\n✅ Rollback complete`);
}

/**
 * Get migration status.
 * @param {import('pg').Pool} pool
 * @returns {Promise<{ all: { version: string, name: string, status: 'applied' | 'pending', applied_at?: Date }[] }>}
 */
export async function getMigrationStatus(pool) {
  await ensureMigrationsTable(pool);
  const all = discoverMigrations();
  const applied = await getAppliedMigrations(pool);

  const result = all.map((m) => ({
    version: m.version,
    name: m.name,
    status: applied.has(m.version) ? 'applied' : 'pending',
    applied_at: applied.get(m.version)?.applied_at,
  }));

  return { all: result };
}

/**
 * Stamp the database with a specific migration version (for existing DBs).
 * Useful when converting an existing schema.sql-based setup to migrations.
 * @param {import('pg').Pool} pool
 * @param {string} version
 */
export async function stampMigration(pool, version) {
  await ensureMigrationsTable(pool);
  const all = discoverMigrations();
  const migration = all.find((m) => m.version === version);
  if (!migration) {
    throw new Error(`Migration ${version} not found`);
  }
  const checksum = computeChecksum(path.join(migration.dir, 'up.sql'));
  await pool.query(
    'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3) ON CONFLICT (version) DO NOTHING',
    [migration.version, migration.name, checksum]
  );
  console.log(`✅ Stamped migration ${migration.name}`);
}
