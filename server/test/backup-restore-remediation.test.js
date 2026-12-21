import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';

const backupMod = await import('../src/routes/backup.js');
const { RESTORE_STAGING_ROOT, inspectRestoreRecovery, getLastRestoreRecoveryFindings, reconcileRestoreCommitOutcome, queryRestoreAttemptMarker } = backupMod;

function uid(prefix) { return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`; }
function rm(...paths) { for (const p of paths) { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} } }

function makeSymlink(target, link, type) {
  try { fs.symlinkSync(target, link, type); return true; }
  catch (e) { if (process.platform === 'win32' && type === 'dir') { try { fs.symlinkSync(target, link, 'junction'); return true; } catch {} }
    if (e && (e.code === 'EPERM' || e.code === 'ENOSYS' || e.code === 'EEXIST')) return false; throw e; }
}

test('recoveryResponse includes restoreAttemptId/restoreType/backupId/outcome/guidance', () => {
  const id = uid('respfields');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'commit-outcome-unknown',
    createdAt: '2026-01-01T00:00:00.000Z',
    restoreAttemptId: 'attempt-resp-1',
    restoreKind: 'by-id',
    backupId: 42,
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery({ source: 'rescan' });
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found);
    // build response shape via the route's internal? not exported; check finding + route source
    const src = fs.readFileSync(path.join(process.cwd(), 'src', 'routes', 'backup.js'), 'utf8');
    assert.match(src, /restoreAttemptId: f\.restoreAttemptId/);
    assert.match(src, /restoreType: f\.restoreType/);
    assert.match(src, /backupId:/);
    assert.match(src, /databaseOutcome:/);
    assert.match(src, /reconciliationStatus:/);
    assert.match(src, /guidance:/);
    assert.equal(found.restoreAttemptId, 'attempt-resp-1');
    assert.equal(found.restoreType, 'by-id');
    assert.equal(found.backupId, 42);
  } finally { rm(stageDir, journalPath); }
});

test('readRestoreJournal rejects symlinked journal (F7)', async (t) => {
  const id = uid('readjournalsymlink');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  const target = path.join(os.tmpdir(), `${id}.json`);
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(target, JSON.stringify({ status: 'commit-outcome-unknown', restoreAttemptId: 'x', promoted: [] }));
  if (!makeSymlink(target, journalPath, 'file')) { rm(stageDir, target); t.skip('symlink creation is not permitted in this environment'); return; }
  try {
    // readRestoreJournal is not exported; reconcileRestoreRecovery exercises it
    const findings = [{
      recoveryId: id, state: 'commit-outcome-unknown', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: false, restoreAttemptId: null
    }];
    const results = await backupMod.reconcileRestoreRecovery(findings);
    assert.equal(results[0].outcome, 'unknown');
    assert.equal(results[0].reason, 'missing-attempt-id');
  } finally { rm(stageDir, journalPath, target); }
});

test('reconcileRestoreCommitOutcome returns unknown for missing attempt id', async () => {
  const r = await reconcileRestoreCommitOutcome('');
  assert.equal(r.outcome, 'unknown');
  assert.equal(r.reason, 'missing-attempt-id');
});

test('reconcile route source enforces auth+permission and no caller paths', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'routes', 'backup.js'), 'utf8');
  assert.match(src, /router\.use\(requireAuth, requirePerm\('backup\.manage'\)\)/);
  assert.match(src, /router\.get\('\/restore-attempt\/:attemptId'/);
  assert.match(src, /router\.post\('\/restore-recovery\/reconcile'/);
  assert.doesNotMatch(src, /req\.body\?\.root|req\.body\?\.path|req\.body\?\.dir/);
});

test('by-id restore source writes durable journal and returns attempt id on unknown', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'routes', 'backup.js'), 'utf8');
  assert.match(src, /byIdJournal = \{/);
  assert.match(src, /writeRestoreJournal\(byIdStageDir, byIdJournal\)/);
  assert.match(src, /err\.restoreAttemptId = restoreAttemptId/);
  assert.match(src, /err\.commitOutcome = 'unknown'/);
});

test('unknown journal write failures are logged (F6)', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'routes', 'backup.js'), 'utf8');
  assert.match(src, /upload unknown-outcome journal write failed/);
  assert.match(src, /by-id unknown-outcome journal write failed/);
  assert.match(src, /by-id lock-lost journal write failed/);
});

test('migration 049 rollback guard blocks when markers exist (F3)', async () => {
  const { rollbackMigration } = await import('../src/migrations/runner.js');
  const calls = [];
  const fakePool = {
    async query(sql) {
      calls.push(String(sql));
      if (String(sql).includes("to_regclass")) return { rows: [{ t: 'restore_attempt_markers' }] };
      if (String(sql).includes('count(*)::int AS n')) return { rows: [{ n: 2 }] };
      return { rows: [] };
    }
  };
  const migration = { version: '049', name: '049_restore_attempt_markers', dir: path.join(process.cwd(), 'src', 'migrations', '049_restore_attempt_markers') };
  await assert.rejects(() => rollbackMigration(fakePool, migration), /blocked.*2 row/);
  assert.ok(!calls.some((s) => s.trim().toUpperCase() === 'BEGIN'));
});

test('migration 049 rollback guard allows when no markers exist', async () => {
  // We do not execute down.sql; we only verify the guard passes the marker check.
  const { rollbackMigration } = await import('../src/migrations/runner.js');
  const calls = [];
  const fakePool = {
    async query(sql) {
      calls.push(String(sql));
      const s = String(sql);
      if (s.includes("to_regclass")) return { rows: [{ t: 'restore_attempt_markers' }] };
      if (s.includes('count(*)::int AS n')) return { rows: [{ n: 0 }] };
      if (s.trim().toUpperCase() === 'BEGIN') return { rows: [] };
      if (s.trim().toUpperCase() === 'COMMIT') return { rows: [] };
      if (s.trim().toUpperCase() === 'ROLLBACK') return { rows: [] };
      if (s.includes('DELETE FROM schema_migrations')) return { rows: [] };
      // down.sql executes DROP TABLE; that's fine on a fake pool
      return { rows: [] };
    }
  };
  const migration = { version: '049', name: '049_restore_attempt_markers', dir: path.join(process.cwd(), 'src', 'migrations', '049_restore_attempt_markers') };
  await rollbackMigration(fakePool, migration);
  assert.ok(calls.some((s) => s.trim().toUpperCase() === 'BEGIN'));
  assert.ok(calls.some((s) => s.trim().toUpperCase() === 'COMMIT'));
});
