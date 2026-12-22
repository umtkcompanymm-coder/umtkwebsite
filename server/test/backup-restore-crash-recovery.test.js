import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'path';
import crypto from 'crypto';

const backupMod = await import('../src/routes/backup.js');
const dbMod = await import('../src/db.js');
const { UPLOAD_DIR } = await import('../src/lib/paths.js');
const {
  promoteStagedUploads,
  rollbackPromotedUploads,
  performRestore,
  RESTORE_STAGING_ROOT,
  inspectRestoreRecovery,
} = backupMod;
const { pool } = dbMod;

let queryHook = null;

function makeFakeClient() {
  let released = 0;
  const calls = [];
  const client = {
    release() { released += 1; },
    get released() { return released; },
    async query(sql, params) {
      calls.push({ sql: String(sql), params });
      const u = String(sql).trim().toUpperCase();
      if (queryHook) {
        const err = queryHook(u, sql, params);
        if (err) throw err;
      }
      if (u === 'ROLLBACK' || u === 'COMMIT' || u === 'BEGIN') return { rows: [] };
      if (sql.includes('information_schema.columns') && sql.includes('is_generated')) {
        const rows = [];
        for (const t of backupMod.TABLES) rows.push({ table_name: t, column_name: 'id' });
        return { rows };
      }
      if (sql.includes("FROM information_schema.columns") && sql.includes("column_name='id'")) return { rows: [{ n: 1 }] };
      if (sql.includes('pg_get_serial_sequence')) return { rows: [{ seq: null }] };
      if (sql.includes('SELECT id FROM users')) return { rows: [] };
      if (sql.includes("data_type IN ('json','jsonb')")) return { rows: [] };
      if (sql.includes('COUNT(*)::int AS n')) return { rows: [{ n: 0 }] };
      return { rows: [] };
    },
  };
  return { client, calls, getReleased: () => released };
}

function patchPool(fakeClient) {
  const originalConnect = pool.connect.bind(pool);
  const originalQuery = pool.query.bind(pool);
  let connectCount = 0;
  pool.connect = async () => {
    connectCount += 1;
    return fakeClient;
  };
  pool.query = async () => ({ rows: [] });
  return {
    get connectCount() { return connectCount; },
    restore() { pool.connect = originalConnect; pool.query = originalQuery; },
  };
}

function makeValidBackup() {
  const data = {};
  for (const t of backupMod.TABLES) data[t] = [];
  return { app: 're-app', version: 1, created_at: new Date().toISOString(), data };
}

test('promoteStagedUploads stops after lock loss and records completed files', async () => {
  const stageDir = fs.mkdtempSync(path.join(RESTORE_STAGING_ROOT, 'crash-stage-'));
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  const liveDir = fs.mkdtempSync(path.join(UPLOAD_DIR, 'crash-live-'));
  const stageFileA = path.join(stageDir, 'a.txt');
  const stageFileB = path.join(stageDir, 'b.txt');
  fs.writeFileSync(stageFileA, 'file-a');
  fs.writeFileSync(stageFileB, 'file-b');
  const destA = path.join(liveDir, 'a.txt');
  const destB = path.join(liveDir, 'b.txt');
  const stagedFiles = [
    { rel: 'a.txt', stagePath: stageFileA, dest: destA, size: 6 },
    { rel: 'b.txt', stagePath: stageFileB, dest: destB, size: 6 },
  ];
  const journal = { status: 'promoting', promoted: [] };
  let lockCalls = 0;
  const lockCheck = async () => {
    lockCalls += 1;
    return lockCalls <= 1;
  };
  try {
    await assert.rejects(
      () => promoteStagedUploads(stagedFiles, journal, stageDir, lockCheck),
      (err) => err?.status === 503 && /lock connection lost during filesystem promotion/i.test(String(err?.message || ''))
    );
    assert.equal(journal.promoted.length, 1);
    assert.equal(journal.promoted[0], 'a.txt');
    assert.equal(fs.readFileSync(destA, 'utf8'), 'file-a');
    assert.equal(fs.existsSync(destB), false);
    assert.equal(fs.existsSync(stageFileA), true);
    assert.equal(fs.existsSync(stageFileB), true);
    const persisted = JSON.parse(fs.readFileSync(`${stageDir}.json`, 'utf8'));
    assert.equal(persisted.promoted.length, 1);
    assert.equal(persisted.promoted[0], 'a.txt');
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.rmSync(liveDir, { recursive: true, force: true });
    try { fs.rmSync(`${stageDir}.json`, { force: true }); } catch {}
  }
});

test('rollbackPromotedUploads reports failures and retains artifacts', async () => {
  const liveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crash-rollback-'));
  const dest = path.join(liveDir, 'live.txt');
  fs.writeFileSync(dest, 'live-content');
  const missingBackup = path.join(liveDir, 'missing-backup.txt');
  const journal = {
    replaced: [
      { rel: 'live.txt', dest, existed: true, backupPath: missingBackup },
    ],
  };
  try {
    const errors = await rollbackPromotedUploads(journal, async () => true);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /live\.txt/);
    assert.equal(fs.readFileSync(dest, 'utf8'), 'live-content');
  } finally {
    fs.rmSync(liveDir, { recursive: true, force: true });
  }
});

test('performRestore commits through a controlled fake database client', async () => {
  queryHook = null;
  const fake = makeFakeClient();
  const patch = patchPool(fake.client);
  try {
    await performRestore(makeValidBackup());
    assert.equal(patch.connectCount, 1);
    assert.equal(fake.getReleased(), 1);
    assert.ok(fake.calls.some((c) => c.sql.trim().toUpperCase() === 'BEGIN'));
    assert.ok(fake.calls.some((c) => c.sql.trim().toUpperCase() === 'COMMIT'));
    assert.ok(!fake.calls.some((c) => c.sql.trim().toUpperCase() === 'ROLLBACK'));
  } finally {
    patch.restore();
  }
});

test('performRestore rolls back and reports failure through a controlled fake database client', async () => {
  queryHook = (u) => (u.startsWith('DELETE FROM ') ? new Error('boom-delete') : null);
  const fake = makeFakeClient();
  const patch = patchPool(fake.client);
  try {
    await assert.rejects(() => performRestore(makeValidBackup()), (err) => {
      assert.equal(err?.status, 400);
      assert.equal(err?.message, 'Restore failed');
      return true;
    });
    assert.equal(patch.connectCount, 1);
    assert.equal(fake.getReleased(), 1);
    assert.ok(fake.calls.some((c) => c.sql.trim().toUpperCase() === 'BEGIN'));
    assert.ok(fake.calls.some((c) => c.sql.trim().toUpperCase() === 'ROLLBACK'));
    assert.ok(!fake.calls.some((c) => c.sql.trim().toUpperCase() === 'COMMIT'));
  } finally {
    patch.restore();
    queryHook = null;
  }
});

test('restore source preserves db-committed and by-id recovery messages', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'routes', 'backup.js'), 'utf8');
  assert.match(src, /failed-lock-lost-after-db-commit/);
  assert.match(src, /Database may be restored but filesystem promotion did not start/);
  assert.match(src, /no filesystem promotion occurs for by-ID restore/);
});

test('performRestore writes a durable marker row when an attempt ID is supplied', async () => {
  queryHook = null;
  const fake = makeFakeClient();
  const patch = patchPool(fake.client);
  try {
    await performRestore(makeValidBackup(), { restoreAttemptId: 'attempt-marker-1', restoreKind: 'upload', backupId: null });
    assert.ok(fake.calls.some((c) => /INSERT INTO "restore_attempt_markers"/.test(c.sql) && c.params?.[0] === 'attempt-marker-1'));
    assert.ok(fake.calls.some((c) => c.sql.trim().toUpperCase() === 'COMMIT'));
  } finally {
    patch.restore();
  }
});

test('performRestore reports an unknown commit outcome when COMMIT throws', async () => {
  queryHook = (u) => (u === 'COMMIT' ? new Error('commit-ack-lost') : null);
  const fake = makeFakeClient();
  const patch = patchPool(fake.client);
  try {
    await assert.rejects(() => performRestore(makeValidBackup(), 'attempt-unknown-1'), (err) => {
      assert.equal(err?.status, 400);
      assert.equal(err?.message, 'Restore failed');
      assert.equal(err?.commitOutcome, 'unknown');
      assert.equal(err?.restoreAttemptId, 'attempt-unknown-1');
      return true;
    });
    assert.ok(fake.calls.some((c) => c.sql.trim().toUpperCase() === 'ROLLBACK'));
  } finally {
    patch.restore();
    queryHook = null;
  }
});

test('performRestore reports a rolled-back outcome when failure occurs before COMMIT', async () => {
  queryHook = (u) => (u.startsWith('DELETE FROM ') ? new Error('delete-failed') : null);
  const fake = makeFakeClient();
  const patch = patchPool(fake.client);
  try {
    await assert.rejects(() => performRestore(makeValidBackup(), 'attempt-rolled-back-1'), (err) => {
      assert.equal(err?.status, 400);
      assert.equal(err?.message, 'Restore failed');
      assert.equal(err?.commitOutcome, 'rolled-back');
      return true;
    });
    assert.ok(!fake.calls.some((c) => c.sql.trim().toUpperCase() === 'COMMIT'));
  } finally {
    patch.restore();
    queryHook = null;
  }
});

test('commit-outcome-unknown journal state is classified distinctly', () => {
  const id = `commit-unknown-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'commit-outcome-unknown',
    createdAt: '2026-01-01T00:00:00.000Z',
    restoreAttemptId: 'attempt-classify-1',
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found);
    assert.equal(found.state, 'commit-outcome-unknown');
    assert.equal(found.restoreAttemptId, 'attempt-classify-1');
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.rmSync(journalPath, { force: true });
  }
});
