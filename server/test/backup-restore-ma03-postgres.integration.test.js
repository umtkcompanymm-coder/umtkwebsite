import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { setupTestDb, dropTestDb, testDbUrl } from './helpers.js';


let db;
let pool;
let backupMod;

test.before(async () => {
  process.env.DOTENV_NO_OVERRIDE = '1';
  await setupTestDb();
  process.env.DATABASE_URL = testDbUrl();
  // Force db.js to re-read env by importing after setting URL.
  const dbMod = await import('../src/db.js');
  pool = dbMod.pool;
  backupMod = await import('../src/routes/backup.js');
  db = new pg.Client({ connectionString: testDbUrl() });
  await db.connect();
});

test.after(async () => {
  if (db) await db.end().catch(() => {});
  await dropTestDb().catch(() => {});
});

test('marker present after confirmed commit -> committed', async () => {
  const attemptId = `int-committed-${Date.now()}`;
  await db.query(`INSERT INTO restore_attempt_markers (attempt_id, restore_kind, backup_id, outcome) VALUES ($1, 'upload', NULL, 'committed')`, [attemptId]);
  const r = await backupMod.reconcileRestoreCommitOutcome(attemptId);
  assert.equal(r.outcome, 'committed');
  assert.equal(r.committed, true);
  assert.ok(r.marker);
  await db.query('DELETE FROM restore_attempt_markers WHERE attempt_id = $1', [attemptId]);
});

test('marker absent after confirmed rollback -> not-committed', async () => {
  const attemptId = `int-rollback-${Date.now()}`;
  const r = await backupMod.reconcileRestoreCommitOutcome(attemptId);
  assert.equal(r.outcome, 'not-committed');
  assert.equal(r.committed, false);
  assert.equal(r.marker, null);
});

test('unknown when database cannot be queried', async () => {
  const origQuery = pool.query.bind(pool);
  pool.query = async () => { throw new Error('simulated db unavailable'); };
  try {
    const r = await backupMod.reconcileRestoreCommitOutcome('any-id');
    assert.equal(r.outcome, 'unknown');
  } finally {
    pool.query = origQuery;
  }
});

test('repeated reconciliation is stable', async () => {
  const attemptId = `int-repeat-${Date.now()}`;
  await db.query(`INSERT INTO restore_attempt_markers (attempt_id, restore_kind, outcome) VALUES ($1, 'by-id', 'committed')`, [attemptId]);
  const r1 = await backupMod.reconcileRestoreCommitOutcome(attemptId);
  const r2 = await backupMod.reconcileRestoreCommitOutcome(attemptId);
  assert.deepEqual(r1.outcome, r2.outcome);
  assert.equal(r1.outcome, 'committed');
  await db.query('DELETE FROM restore_attempt_markers WHERE attempt_id = $1', [attemptId]);
});
