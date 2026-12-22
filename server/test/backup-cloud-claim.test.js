import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { setupTestDb, dropTestDb, testDbUrl } from './helpers.js';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let pool;
let cloudMod;

test.before(async () => {
  process.env.DOTENV_NO_OVERRIDE = '1';
  await setupTestDb();
  process.env.DATABASE_URL = testDbUrl();
  const dbMod = await import('../src/db.js');
  pool = dbMod.pool;
  cloudMod = await import('../src/lib/cloudBackup.js');
});

test.after(async () => {
  await dropTestDb().catch(() => {});
});

test('G1 invalid attempt_id cases still rejected', async () => {
  const r1 = await cloudMod.persistCloudStatus({ attempt_id: null, attempt_at: new Date().toISOString() });
  assert.equal(r1, false);
  const r2 = await cloudMod.persistCloudStatus({ attempt_id: '', attempt_at: new Date().toISOString() });
  assert.equal(r2, false);
  const r3 = await cloudMod.persistCloudStatus({ attempt_id: '   ', attempt_at: new Date().toISOString() });
  assert.equal(r3, false);
});

test('acquire new claim succeeds', async () => {
  const key = `test-new-${Date.now()}`;
  const r = await cloudMod.acquireCloudBackupClaim(key, 'attempt-1', 42);
  assert.equal(r.acquired, true);
  assert.equal(r.reason, 'new-claim');
  assert.ok(r.claim);
});

test('same key sequential retry: second returns in-progress (active lease)', async () => {
  const key = `test-seq-${Date.now()}`;
  const r1 = await cloudMod.acquireCloudBackupClaim(key, 'attempt-a', 1);
  assert.equal(r1.acquired, true);
  const r2 = await cloudMod.acquireCloudBackupClaim(key, 'attempt-b', 1);
  assert.equal(r2.acquired, false);
  assert.equal(r2.reason, 'in-progress');
});

test('completed claim returns existing result without re-upload', async () => {
  const key = `test-completed-${Date.now()}`;
  await cloudMod.acquireCloudBackupClaim(key, 'attempt-c', 1);
  await cloudMod.updateCloudBackupClaim(key, 'completed', { aggregate: 'CLOUD_SUCCESS', persisted: true });
  const r = await cloudMod.acquireCloudBackupClaim(key, 'attempt-d', 1);
  assert.equal(r.acquired, false);
  assert.equal(r.reason, 'already-completed');
  assert.ok(r.claim.result_json);
});

test('failed claim allows retry', async () => {
  const key = `test-failed-${Date.now()}`;
  await cloudMod.acquireCloudBackupClaim(key, 'attempt-e', 1);
  await cloudMod.updateCloudBackupClaim(key, 'failed', null, 'upload_failed');
  const r = await cloudMod.acquireCloudBackupClaim(key, 'attempt-f', 1);
  assert.equal(r.acquired, true);
  assert.equal(r.reason, 'retry-after-failure');
});

test('stale claimed attempt (expired lease) is recovered with same logical attempt identity', async () => {
  const key = `test-stale-${Date.now()}`;
  // Insert a claim with an already-expired lease.
  await pool.query(
    `INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at)
     VALUES ($1, 'old-attempt', 1, 'claimed', now(), now() - interval '1 hour')`,
    [key]
  );
  const r = await cloudMod.acquireCloudBackupClaim(key, 'old-attempt', 1);
  assert.equal(r.acquired, true);
  assert.equal(r.reason, 'stale-recovered');
  assert.equal(r.claim.attempt_id, 'old-attempt');
});

test('expired uploading attempt is marked ambiguous and blocks retry', async () => {
  const key = `test-uploading-expired-${Date.now()}`;
  await pool.query(
    `INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at, owner_token)
     VALUES ($1, 'attempt-up', 1, 'uploading', now(), now() - interval '1 hour', 'old-owner')`,
    [key]
  );
  const r = await cloudMod.acquireCloudBackupClaim(key, 'attempt-up', 1);
  assert.equal(r.acquired, false);
  assert.equal(r.reason, 'ambiguous');
  const row = await pool.query('SELECT status FROM cloud_backup_attempts WHERE idempotency_key = $1', [key]);
  assert.equal(row.rows[0].status, 'ambiguous');
});

test('failed retry preserves the original attempt identity', async () => {
  const key = `test-retry-identity-${Date.now()}`;
  const first = await cloudMod.acquireCloudBackupClaim(key, 'stable-attempt', 1);
  assert.equal(first.acquired, true);
  const originalAt = new Date(first.claim.attempt_at).toISOString();
  await cloudMod.updateCloudBackupClaim(key, 'failed', null, 'definite_failure', first.ownerToken);
  const retry = await cloudMod.acquireCloudBackupClaim(key, 'stable-attempt', 1);
  assert.equal(retry.acquired, true);
  assert.equal(retry.reason, 'retry-after-failure');
  assert.equal(retry.claim.attempt_id, 'stable-attempt');
  assert.equal(new Date(retry.claim.attempt_at).toISOString(), originalAt);
});

test('different keys produce independent attempts', async () => {
  const key1 = `test-diff1-${Date.now()}`;
  const key2 = `test-diff2-${Date.now()}`;
  const r1 = await cloudMod.acquireCloudBackupClaim(key1, 'a1', 1);
  const r2 = await cloudMod.acquireCloudBackupClaim(key2, 'a2', 2);
  assert.equal(r1.acquired, true);
  assert.equal(r2.acquired, true);
  assert.notEqual(r1.claim.idempotency_key, r2.claim.idempotency_key);
});

test('reconcileCloudBackupClaims expires only never-started claims', async () => {
  const claimedKey = `test-recon-claimed-${Date.now()}`;
  const uploadingKey = `test-recon-uploading-${Date.now()}`;
  await pool.query(
    `INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at)
     VALUES ($1, 'old-claimed', 1, 'claimed', now(), now() - interval '1 hour')`,
    [claimedKey]
  );
  await pool.query(
    `INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at)
     VALUES ($1, 'old-uploading', 1, 'uploading', now(), now() - interval '1 hour')`,
    [uploadingKey]
  );
  const ok = await cloudMod.reconcileCloudBackupClaims();
  assert.equal(ok, true);
  const claimedRow = await pool.query('SELECT status FROM cloud_backup_attempts WHERE idempotency_key = $1', [claimedKey]);
  assert.equal(claimedRow.rows[0].status, 'expired');
  const uploadingRow = await pool.query('SELECT status FROM cloud_backup_attempts WHERE idempotency_key = $1', [uploadingKey]);
  assert.equal(uploadingRow.rows[0].status, 'ambiguous');
});

test('concurrent reconcile is safe', async () => {
  const results = await Promise.all([
    cloudMod.reconcileCloudBackupClaims(),
    cloudMod.reconcileCloudBackupClaims(),
    cloudMod.reconcileCloudBackupClaims(),
  ]);
  for (const r of results) assert.equal(r, true);
});

test('legacy compatibility: getCloudBackupClaim returns null for missing key', async () => {
  const r = await cloudMod.getCloudBackupClaim('nonexistent-key-xyz');
  assert.equal(r, null);
});

test('cross-process: only one process acquires claim for same key', async () => {
  const key = `cross-${Date.now()}`;
  const workerPath = path.resolve(__dirname, '_claim_worker.mjs');
  function run(attemptId) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [workerPath, key, attemptId, '99'], {
        env: { ...process.env, DATABASE_URL: testDbUrl() },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      child.stdout.on('data', (d) => { out += d.toString(); });
      let err = '';
      child.stderr.on('data', (d) => { err += d.toString(); });
      child.on('close', (code) => {
        if (code !== 0) return reject(new Error('child exited ' + code + ': ' + err + '|' + out));
        try {
          // Extract last JSON line (db.js logs may pollute stdout)
          const lines = out.trim().split('\n').map((l) => l.trim()).filter(Boolean);
          const jsonLine = lines.reverse().find((l) => l.startsWith('{'));
          resolve(JSON.parse(jsonLine));
        } catch (e) { reject(new Error('parse failed: ' + e.message + ' out=' + out)); }
      });
    });
  }
  const [r1, r2] = await Promise.all([run('proc-a'), run('proc-b')]);
  const acquired = [r1, r2].filter((r) => r.acquired === true);
  const rejected = [r1, r2].filter((r) => r.acquired === false);
  assert.equal(acquired.length, 1, `expected 1 acquired, got ${acquired.length}: ${JSON.stringify([r1, r2])}`);
  assert.equal(rejected.length, 1, `expected 1 rejected, got ${rejected.length}`);
  assert.equal(rejected[0].reason, 'in-progress');
});

test('G1 invalid attempt_id still rejected in persistCloudStatus', async () => {
  // Already covered above; verify cloudBackupStatus still works.
  const status = {
    attempt_id: `valid-${Date.now()}`,
    attempt_at: new Date().toISOString(),
    aggregate: 'CLOUD_PENDING',
    telegram: { configured: false, status: 'skipped', ok: false, at: null, error: '' },
    mega: { configured: false, status: 'skipped', ok: false, at: null, error: '' },
  };
  // This may fail due to missing cloud_status setting but should not throw.
  await assert.doesNotReject(async () => {
    await cloudMod.persistCloudStatus(status);
  });
});
