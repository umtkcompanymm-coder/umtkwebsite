import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  setupTestDb,
  dropTestDb,
  testDbUrl,
  testDbName,
  isTestDbNameAllowed,
} from './helpers.js';

let pool;
let backupMod;
let testDbReady = false;

function assertSafeIsolatedDbName(name) {
  const normalized = String(name || '').toLowerCase();
  if (!normalized || normalized === 'realestate' || !isTestDbNameAllowed(normalized)) {
    throw new Error('Refusing to run commit-crash test against a non-isolated database name');
  }
}

function makeBackup() {
  const data = {};
  for (const table of backupMod.TABLES) data[table] = [];
  return {
    app: 're-app',
    version: 1,
    created_at: new Date().toISOString(),
    data,
  };
}

function uniqueAttemptId(prefix) {
  return `ma04-pg-${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function createJournalFixture(attemptId) {
  const stageDir = path.join(backupMod.RESTORE_STAGING_ROOT, attemptId);
  const replacedDir = path.join(backupMod.RESTORE_REPLACED_ROOT, attemptId);
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(replacedDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(stageDir, 'artifact.bin'), 'preserved-recovery-artifact');
  backupMod.writeRestoreJournal(stageDir, {
    status: 'staged',
    createdAt: new Date().toISOString(),
    stageDir,
    replacedDir,
    restoreAttemptId: attemptId,
    restoreKind: 'upload',
    promoted: [],
    replaced: [],
    rollbackErrors: [],
  });
  return { stageDir, replacedDir, journalPath: backupMod.restoreJournalPath(stageDir) };
}

function cleanupJournalFixture(fixture) {
  if (!fixture) return;
  fs.rmSync(fixture.stageDir, { recursive: true, force: true });
  fs.rmSync(fixture.replacedDir, { recursive: true, force: true });
  fs.rmSync(fixture.journalPath, { force: true });
}

async function withFaultyRealClient(fault, fn) {
  const real = new pg.Client({ connectionString: testDbUrl() });
  const control = new pg.Client({ connectionString: testDbUrl() });
  // The intentional backend termination emits an asynchronous client error
  // event. Treat it as expected for this fault-injection test.
  real.on('error', () => {});
  control.on('error', () => {});
  await real.connect();
  await control.connect();
  try {
    const pidResult = await real.query('SELECT pg_backend_pid() AS pid');
    const backendPid = pidResult.rows[0].pid;
    let released = 0;

    const wrapper = {
      async query(sql, params) {
        const upper = String(sql).trim().toUpperCase();
        if (upper === 'COMMIT' && fault === 'before-commit') {
          await control.query('SELECT pg_terminate_backend($1)', [backendPid]);
          return real.query(sql, params);
        }
        if (upper === 'COMMIT' && fault === 'after-commit') {
          const result = await real.query(sql, params);
          await control.query('SELECT pg_terminate_backend($1)', [backendPid]);
          const err = new Error('simulated COMMIT acknowledgement loss after real commit');
          err.code = '08006';
          throw err;
        }
        return real.query(sql, params);
      },
      release() {
        released += 1;
      },
    };

    const originalConnect = pool.connect.bind(pool);
    pool.connect = async () => wrapper;
    try {
      return await fn({ getReleased: () => released });
    } finally {
      pool.connect = originalConnect;
    }
  } finally {
    await control.end().catch(() => {});
    await real.end().catch(() => {});
  }
}

test('isolated commit-crash test refuses non-test database names', () => {
  assert.throws(() => assertSafeIsolatedDbName('realestate'), /Refusing/);
  assert.throws(() => assertSafeIsolatedDbName('postgres'), /Refusing/);
  assert.throws(() => assertSafeIsolatedDbName(''), /Refusing/);
  assert.doesNotThrow(() => assertSafeIsolatedDbName('realestate_test_12345'));
});

test.before(async () => {
  process.env.DOTENV_NO_OVERRIDE = '1';
  assertSafeIsolatedDbName(testDbName());
  await setupTestDb();
  testDbReady = true;
  process.env.DATABASE_URL = testDbUrl();

  const dbMod = await import('../src/db.js');
  pool = dbMod.pool;
  backupMod = await import('../src/routes/backup.js');

  const verify = new pg.Client({ connectionString: testDbUrl() });
  await verify.connect();
  try {
    const actual = await verify.query('SELECT current_database() AS name');
    assertSafeIsolatedDbName(actual.rows[0].name);
    assert.equal(actual.rows[0].name, testDbName());
  } finally {
    await verify.end();
  }
});

test.after(async () => {
  if (pool) await pool.end().catch(() => {});
  if (testDbReady) {
    try {
      assertSafeIsolatedDbName(testDbName());
      await dropTestDb();
    } catch { /* best-effort cleanup only for the validated isolated test DB */ }
  }
});

test('backend termination before COMMIT leaves no marker and reconciles as not committed with preserved evidence', async () => {
  const attemptId = uniqueAttemptId('before');
  const fixture = createJournalFixture(attemptId);
  try {
    await withFaultyRealClient('before-commit', async ({ getReleased }) => {
      await assert.rejects(
        () => backupMod.performRestore(makeBackup(), { restoreAttemptId: attemptId, restoreKind: 'upload', backupId: null }),
        (err) => err?.status === 400 && err?.commitOutcome === 'unknown' && err?.restoreAttemptId === attemptId,
      );
      assert.equal(getReleased(), 1);
    });

    const marker = await pool.query('SELECT attempt_id FROM restore_attempt_markers WHERE attempt_id = $1', [attemptId]);
    assert.equal(marker.rowCount, 0);

    const journal = backupMod.readRestoreJournal(fixture.stageDir);
    journal.status = 'commit-outcome-unknown';
    journal.restoreAttemptId = attemptId;
    journal.recovery = { dbMayBeRestored: true, filesystemPromotionStarted: false };
    backupMod.writeRestoreJournal(fixture.stageDir, journal);

    assert.equal(fs.existsSync(fixture.stageDir), true);
    assert.equal(fs.existsSync(fixture.replacedDir), true);
    assert.equal(fs.existsSync(fixture.journalPath), true);
    assert.equal(fs.readFileSync(path.join(fixture.stageDir, 'artifact.bin'), 'utf8'), 'preserved-recovery-artifact');

    const finding = backupMod.inspectRestoreRecovery({ source: 'test' })
      .find((item) => item.recoveryId === path.basename(fixture.stageDir));
    assert.ok(finding);
    assert.equal(finding.state, 'commit-outcome-unknown');
    assert.equal(finding.restoreAttemptId, attemptId);
    assert.equal(finding.restoreType, 'upload');

    const first = await backupMod.reconcileRestoreCommitOutcome(attemptId);
    const second = await backupMod.reconcileRestoreCommitOutcome(attemptId);
    assert.equal(first.outcome, 'not-committed');
    assert.equal(first.committed, false);
    assert.equal(second.outcome, 'not-committed');
    assert.equal(second.committed, false);
  } finally {
    await pool.query('DELETE FROM restore_attempt_markers WHERE attempt_id = $1', [attemptId]).catch(() => {});
    cleanupJournalFixture(fixture);
  }
});

test('backend termination after real COMMIT preserves unknown outcome and reconciles as committed repeatedly', async () => {
  const attemptId = uniqueAttemptId('after');
  const fixture = createJournalFixture(attemptId);
  try {
    await withFaultyRealClient('after-commit', async ({ getReleased }) => {
      await assert.rejects(
        () => backupMod.performRestore(makeBackup(), { restoreAttemptId: attemptId, restoreKind: 'upload', backupId: null }),
        (err) => err?.status === 400 && err?.commitOutcome === 'unknown' && err?.restoreAttemptId === attemptId,
      );
      assert.equal(getReleased(), 1);
    });

    const marker = await pool.query(
      'SELECT attempt_id, restore_kind, outcome FROM restore_attempt_markers WHERE attempt_id = $1',
      [attemptId]
    );
    assert.equal(marker.rowCount, 1);
    assert.equal(marker.rows[0].restore_kind, 'upload');
    assert.equal(marker.rows[0].outcome, 'committed');

    const journal = backupMod.readRestoreJournal(fixture.stageDir);
    journal.status = 'commit-outcome-unknown';
    journal.restoreAttemptId = attemptId;
    journal.recovery = { dbMayBeRestored: true, filesystemPromotionStarted: false };
    backupMod.writeRestoreJournal(fixture.stageDir, journal);

    assert.equal(fs.existsSync(fixture.stageDir), true);
    assert.equal(fs.existsSync(fixture.replacedDir), true);
    assert.equal(fs.existsSync(fixture.journalPath), true);
    assert.equal(fs.readFileSync(path.join(fixture.stageDir, 'artifact.bin'), 'utf8'), 'preserved-recovery-artifact');

    const finding = backupMod.inspectRestoreRecovery({ source: 'test' })
      .find((item) => item.recoveryId === path.basename(fixture.stageDir));
    assert.ok(finding);
    assert.equal(finding.state, 'commit-outcome-unknown');
    assert.equal(finding.restoreAttemptId, attemptId);

    const first = await backupMod.reconcileRestoreCommitOutcome(attemptId);
    const second = await backupMod.reconcileRestoreCommitOutcome(attemptId);
    assert.equal(first.outcome, 'committed');
    assert.equal(first.committed, true);
    assert.equal(second.outcome, 'committed');
    assert.equal(second.committed, true);
  } finally {
    await pool.query('DELETE FROM restore_attempt_markers WHERE attempt_id = $1', [attemptId]).catch(() => {});
    cleanupJournalFixture(fixture);
  }
});
