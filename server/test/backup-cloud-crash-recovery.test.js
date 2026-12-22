import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setupTestDb, dropTestDb, testDbUrl } from './helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.resolve(__dirname, '_cloud_fault_worker.mjs');

let pool;
let cloudMod;

async function sql(text, params) {
  return pool.query(text, params);
}

async function upsertSetting(key, value) {
  await sql(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, value]
  );
}

async function resetCloudState() {
  await sql('DELETE FROM cloud_backup_attempts');
  await sql("DELETE FROM settings WHERE key = 'cloud_status'");
  await upsertSetting('tg_enabled', '1');
  await upsertSetting('tg_token', 'stub-token');
  await upsertSetting('tg_chat_id', '-1001');
  await upsertSetting('mega_enabled', '0');
  await upsertSetting('mega_email', '');
  await upsertSetting('mega_password', '');
}

function tmpFile(content = 'backup-bytes') {
  const p = path.join(os.tmpdir(), `umtk-cloud-fault-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.zip`);
  fs.writeFileSync(p, content);
  return p;
}

function countLines(file) {
  if (!fs.existsSync(file)) return 0;
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).length;
}

function runWorker(mode, key, attemptId, filePath, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WORKER, mode, key, attemptId, filePath], {
      env: {
        ...process.env,
        DATABASE_URL: testDbUrl(),
        DOTENV_NO_OVERRIDE: '1',
        ...extraEnv,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('close', (code) => {
      const lines = out.trim().split('\n').map((l) => l.trim()).filter(Boolean);
      const jsonLine = [...lines].reverse().find((l) => l.startsWith('{'));
      let parsed = null;
      if (jsonLine) { try { parsed = JSON.parse(jsonLine); } catch {} }
      resolve({ code, out, err, result: parsed });
    });
    child.on('error', reject);
  });
}

async function dropTrigger(name, table) {
  await sql(`DROP TRIGGER IF EXISTS ${name} ON ${table}`);
  await sql(`DROP FUNCTION IF EXISTS ${name}_fn()`);
}

test.before(async () => {
  process.env.DOTENV_NO_OVERRIDE = '1';
  await setupTestDb();
  process.env.DATABASE_URL = testDbUrl();
  const dbMod = await import('../src/db.js');
  pool = dbMod.pool;
  cloudMod = await import('../src/lib/cloudBackup.js');
});

test.after(async () => {
  try { await dropTrigger('test_fail_cloud_status_success', 'settings'); } catch {}
  try { await dropTrigger('test_fail_claim_completion', 'cloud_backup_attempts'); } catch {}
  try { await dropTrigger('test_fail_claim_start', 'cloud_backup_attempts'); } catch {}
  try { await sql('ALTER TABLE IF EXISTS cloud_backup_attempts_offline RENAME TO cloud_backup_attempts'); } catch {}
  await dropTestDb().catch(() => {});
});

test('scenario 1, 2, 8: crash after provider accepted before DB success; retry and repeated restart recovery do not duplicate', async () => {
  await resetCloudState();
  const file = tmpFile();
  const countFile = path.join(os.tmpdir(), `umtk-count-crash-${Date.now()}.jsonl`);
  try {
    const key = `crash-${Date.now()}`;
    const attemptId = 'attempt-crash-1';
    const first = await runWorker('crash', key, attemptId, file, { TEST_CLOUD_UPLOAD_COUNT_FILE: countFile });
    assert.equal(first.code, 77, `worker should terminate inside provider after acceptance: ${first.err}`);
    assert.equal(countLines(countFile), 1, 'provider accepted exactly one external upload');

    let row = (await sql('SELECT * FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'uploading');
    assert.equal(row.attempt_id, attemptId);
    const progress = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
    assert.equal(progress.providers.telegram.status, 'uploading');

    // Simulate restart after lease expiry. Retry must not upload again.
    await sql("UPDATE cloud_backup_attempts SET lease_expires_at = now() - interval '1 hour' WHERE idempotency_key = $1", [key]);
    const retry = await runWorker('normal', key, attemptId, file, { TEST_CLOUD_UPLOAD_COUNT_FILE: countFile });
    assert.equal(retry.code, 0, retry.err);
    assert.equal(retry.result.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_AMBIGUOUS);
    assert.equal(retry.result.deduplicated, true);
    assert.equal(countLines(countFile), 1, 'retry must not duplicate external upload');

    row = (await sql('SELECT * FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'ambiguous');
    const status = await cloudMod.getCloudBackupStatus();
    assert.equal(status.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_PENDING, 'unconfirmed outcome must not be persisted as success or definite failure');

    // Another process restart and repeated reconciliation keep fail-closed.
    const again = await runWorker('normal', key, attemptId, file, { TEST_CLOUD_UPLOAD_COUNT_FILE: countFile });
    assert.equal(again.code, 0, again.err);
    assert.equal(again.result.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_AMBIGUOUS);
    assert.equal(countLines(countFile), 1);
    await cloudMod.reconcileCloudBackupClaims({ lookupMega: async () => null });
    await cloudMod.reconcileCloudBackupClaims({ lookupMega: async () => null });
    row = (await sql('SELECT * FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'ambiguous');
    assert.equal(countLines(countFile), 1);
  } finally {
    try { fs.unlinkSync(file); } catch {}
    try { fs.unlinkSync(countFile); } catch {}
  }
});

test('scenario 3: provider response lost after send is ambiguous, not failed or success; retry blocked', async () => {
  await resetCloudState();
  const file = tmpFile();
  try {
    const key = `timeout-${Date.now()}`;
    const attemptId = 'attempt-timeout';
    let providerCalls = 0;
    const uploaders = {
      telegram: async () => {
        providerCalls += 1;
        const e = new Error('socket timeout after request body sent');
        e.ambiguous = true;
        throw e;
      },
    };
    const first = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key, attemptId, uploaders,
    });
    assert.equal(providerCalls, 1);
    assert.equal(first.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_AMBIGUOUS);
    assert.equal(first.telegram.status, 'unknown');
    assert.notEqual(first.telegram.status, 'failed');
    assert.notEqual(first.telegram.status, 'success');

    const second = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key, attemptId, uploaders,
    });
    assert.equal(providerCalls, 1, 'ambiguous attempt must not re-upload');
    assert.equal(second.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_AMBIGUOUS);
    assert.equal(second.deduplicated, true);
    const row = (await sql('SELECT status FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'ambiguous');
  } finally {
    try { fs.unlinkSync(file); } catch {}
  }
});

test('Telegram provider error classification: explicit 4xx rejection vs network/5xx/unreadable ambiguity', async () => {
  const file = tmpFile();
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ status: 400, json: async () => ({ ok: false, description: 'Bad Request' }) });
    await assert.rejects(
      () => cloudMod.uploadTelegramFile('t', '1', file, 'b.zip'),
      (e) => e.ambiguous === false
    );
    globalThis.fetch = async () => ({ status: 500, json: async () => ({ ok: false, description: 'Server Error' }) });
    await assert.rejects(
      () => cloudMod.uploadTelegramFile('t', '1', file, 'b.zip'),
      (e) => e.ambiguous === true
    );
    globalThis.fetch = async () => { throw new Error('socket timeout'); };
    await assert.rejects(
      () => cloudMod.uploadTelegramFile('t', '1', file, 'b.zip'),
      (e) => e.ambiguous === true
    );
    globalThis.fetch = async () => ({ status: 200, json: async () => { throw new Error('bad response body'); } });
    await assert.rejects(
      () => cloudMod.uploadTelegramFile('t', '1', file, 'b.zip'),
      (e) => e.ambiguous === true
    );
    globalThis.fetch = async () => ({ status: 200, json: async () => ({ ok: true, result: { message_id: 1 } }) });
    const ok = await cloudMod.uploadTelegramFile('t', '1', file, 'b.zip');
    assert.equal(ok.ok, true);
  } finally {
    globalThis.fetch = realFetch;
    try { fs.unlinkSync(file); } catch {}
  }
});

test('scenario 4: two concurrent workers on the same logical upload do not duplicate provider ops', async () => {
  await resetCloudState();
  const file = tmpFile();
  const countFile = path.join(os.tmpdir(), `umtk-count-conc-${Date.now()}.jsonl`);
  try {
    const key = `conc-${Date.now()}`;
    const attemptId = 'attempt-conc';
    const env = { TEST_CLOUD_UPLOAD_COUNT_FILE: countFile };
    const [a, b] = await Promise.all([
      runWorker('concurrent', key, attemptId, file, env),
      runWorker('concurrent', key, attemptId, file, env),
    ]);
    assert.equal(a.code, 0, a.err);
    assert.equal(b.code, 0, b.err);
    assert.equal(countLines(countFile), 1, 'exactly one external provider call');
    const results = [a.result, b.result];
    const successes = results.filter((r) => r.aggregate === cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    assert.equal(successes.length, 1);
    const blocked = results.filter((r) => r.deduplicated === true || r.skipped_reason === 'in-progress');
    assert.ok(blocked.length >= 1, JSON.stringify(results));
    const row = (await sql('SELECT status, attempt_id FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'completed');
    assert.equal(row.attempt_id, attemptId);
  } finally {
    try { fs.unlinkSync(file); } catch {}
    try { fs.unlinkSync(countFile); } catch {}
  }
});

test('scenario 5: concurrent reconciliation workers are serialized by the advisory leader lock', async () => {
  await resetCloudState();
  await upsertSetting('mega_enabled', '1');
  await upsertSetting('mega_email', 'stub@example.test');
  await upsertSetting('mega_password', 'stub-password');
  const logFile = path.join(os.tmpdir(), `umtk-recon-log-${Date.now()}.jsonl`);
  try {
    const key = `recon-${Date.now()}`;
    const attemptAt = new Date().toISOString();
    const progress = {
      kind: 'cloud_backup_progress', version: 1,
      backup_id: null, attempt_id: 'attempt-recon', attempt_at: attemptAt,
      plan: { filename: 'full-backup_recon.zip', size: 1234, destinations: { telegram: false, mega: true } },
      providers: {
        telegram: { configured: false, status: 'not_configured', ok: false, at: null, error: '' },
        mega: { configured: true, status: 'uploading', ok: false, at: null, error: '' },
      },
    };
    await sql(
      `INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at, owner_token, result_json)
       VALUES ($1, 'attempt-recon', NULL, 'ambiguous', $2, now() + interval '1 hour', 'owner-recon', $3)`,
      [key, attemptAt, JSON.stringify(progress)]
    );
    const env = { TEST_RECONCILE_LOG_FILE: logFile };
    const [a, b] = await Promise.all([
      runWorker('reconcile-concurrent', key, 'attempt-recon', '', env),
      runWorker('reconcile-concurrent', key, 'attempt-recon', '', env),
    ]);
    assert.equal(a.code, 0, a.err);
    assert.equal(b.code, 0, b.err);
    assert.equal(a.result.ok, true);
    assert.equal(b.result.ok, true);
    const events = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const starts = events.filter((e) => e.event === 'start').sort((x, y) => x.at - y.at);
    const ends = events.filter((e) => e.event === 'end').sort((x, y) => x.at - y.at);
    assert.equal(starts.length, 2);
    assert.equal(ends.length, 2);
    assert.ok(ends[0].at <= starts[1].at, `lookup intervals overlapped: ${JSON.stringify(events)}`);
    assert.ok(ends[0].at - starts[0].at >= 250, 'first reconcile lookup should complete before second starts');
  } finally {
    try { fs.unlinkSync(logFile); } catch {}
  }
});

test('scenario 6: worker loses ownership during upload; stale worker cannot complete claim or persist success', async () => {
  await resetCloudState();
  const file = tmpFile();
  try {
    const key = `own-loss-${Date.now()}`;
    const attemptId = 'attempt-own-loss';
    let providerCalls = 0;
    const uploaders = {
      telegram: async () => {
        providerCalls += 1;
        await sql("UPDATE cloud_backup_attempts SET owner_token = 'other-owner' WHERE idempotency_key = $1", [key]);
        return { parts: 1, size: fs.statSync(file).size };
      },
    };
    const res = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key, attemptId, uploaders,
    });
    assert.equal(providerCalls, 1);
    assert.equal(res.ownership_lost, true);
    assert.equal(res.persisted, false);
    let row = (await sql('SELECT status, owner_token, result_json FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.owner_token, 'other-owner');
    assert.equal(row.status, 'uploading');
    const progress = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
    assert.equal(progress.providers.telegram.status, 'uploading', 'stale worker result must not overwrite durable progress');

    const renew = await cloudMod.renewCloudBackupClaim(key, 'stale-token');
    assert.equal(renew.ownershipLost, true);

    await sql("UPDATE cloud_backup_attempts SET lease_expires_at = now() - interval '1 hour' WHERE idempotency_key = $1", [key]);
    await cloudMod.reconcileCloudBackupClaims({ lookupMega: async () => null });
    row = (await sql('SELECT status FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'ambiguous');
    const status = await cloudMod.getCloudBackupStatus();
    assert.notEqual(status?.telegram?.status, 'success');
  } finally {
    try { fs.unlinkSync(file); } catch {}
  }
});

test('scenario 7: DB status persistence fails after provider success; ambiguous claim evidence recovers status', async () => {
  await resetCloudState();
  const file = tmpFile();
  try {
    const key = `persist-fail-${Date.now()}`;
    const attemptId = 'attempt-persist-fail';
    let providerCalls = 0;
    await sql(`
      CREATE OR REPLACE FUNCTION test_fail_cloud_status_success_fn() RETURNS trigger AS $$
      BEGIN
        IF NEW.key = 'cloud_status' AND NEW.value LIKE '%"aggregate":"cloud_success"%' THEN
          RAISE EXCEPTION 'injected cloud_status persistence failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER test_fail_cloud_status_success
        BEFORE INSERT OR UPDATE ON settings
        FOR EACH ROW EXECUTE FUNCTION test_fail_cloud_status_success_fn();
    `);
    const res = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key, attemptId,
      uploaders: { telegram: async () => { providerCalls += 1; return { parts: 1, size: fs.statSync(file).size }; } },
    });
    assert.equal(providerCalls, 1);
    assert.equal(res.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_AMBIGUOUS);
    assert.equal(res.persisted, false);
    let row = (await sql('SELECT status, result_json FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'ambiguous');
    const claimResult = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
    assert.equal(claimResult.persisted, false);

    await dropTrigger('test_fail_cloud_status_success', 'settings');
    const ok = await cloudMod.reconcileCloudBackupClaims({ lookupMega: async () => null });
    assert.equal(ok, true);
    row = (await sql('SELECT status, result_json FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'completed');
    const status = await cloudMod.getCloudBackupStatus();
    assert.equal(status.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    assert.equal(status.attempt_id, attemptId);
    row = (await sql('SELECT result_json FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    const reconciled = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
    assert.equal(reconciled.persisted, true);

    const retry = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key, attemptId, uploaders: { telegram: async () => { providerCalls += 1; } },
    });
    assert.equal(providerCalls, 1, 'completed retry must not upload again');
    assert.equal(retry.deduplicated, true);
  } finally {
    try { await dropTrigger('test_fail_cloud_status_success', 'settings'); } catch {}
    try { fs.unlinkSync(file); } catch {}
  }
});

test('scenario 7b: claim completion update failure after provider success recovers from durable progress', async () => {
  await resetCloudState();
  const file = tmpFile();
  try {
    const key = `claim-fail-${Date.now()}`;
    const attemptId = 'attempt-claim-fail';
    let providerCalls = 0;
    await sql(`
      CREATE OR REPLACE FUNCTION test_fail_claim_completion_fn() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'completed' AND NEW.result_json IS NOT NULL AND NEW.result_json->>'aggregate' = 'cloud_success' THEN
          RAISE EXCEPTION 'injected claim completion failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER test_fail_claim_completion
        BEFORE UPDATE ON cloud_backup_attempts
        FOR EACH ROW EXECUTE FUNCTION test_fail_claim_completion_fn();
    `);
    const res = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key, attemptId,
      uploaders: { telegram: async () => { providerCalls += 1; return { parts: 1, size: fs.statSync(file).size }; } },
    });
    assert.equal(providerCalls, 1);
    assert.equal(res.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    let row = (await sql('SELECT status, result_json FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'uploading');
    const progress = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
    assert.equal(progress.providers.telegram.status, 'success');

    await dropTrigger('test_fail_claim_completion', 'cloud_backup_attempts');
    await sql("UPDATE cloud_backup_attempts SET lease_expires_at = now() - interval '1 hour' WHERE idempotency_key = $1", [key]);
    await cloudMod.reconcileCloudBackupClaims({ lookupMega: async () => null });
    row = (await sql('SELECT status, result_json FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'completed');
    const finalResult = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
    assert.equal(finalResult.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    const status = await cloudMod.getCloudBackupStatus();
    assert.equal(status.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    assert.equal(status.attempt_id, attemptId);
    assert.equal(providerCalls, 1, 'recovery must not upload again');
  } finally {
    try { await dropTrigger('test_fail_claim_completion', 'cloud_backup_attempts'); } catch {}
    try { fs.unlinkSync(file); } catch {}
  }
});

test('database errors fail closed: claim table error and claim start update failure never reach provider', async () => {
  await resetCloudState();
  const file = tmpFile();
  try {
    let providerCalls = 0;
    const uploaders = { telegram: async () => { providerCalls += 1; return { parts: 1, size: 1 }; } };
    await sql('ALTER TABLE cloud_backup_attempts RENAME TO cloud_backup_attempts_offline');
    let res;
    try {
      res = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
        idempotencyKey: `db-down-${Date.now()}`, attemptId: 'attempt-db-down', uploaders,
      });
    } finally {
      await sql('ALTER TABLE cloud_backup_attempts_offline RENAME TO cloud_backup_attempts');
    }
    assert.equal(providerCalls, 0);
    assert.equal(res.persisted, false);
    assert.equal(res.deduplicated, false);
    assert.match(String(res.error), /claim_not_acquired:error/);

    await sql(`
      CREATE OR REPLACE FUNCTION test_fail_claim_start_fn() RETURNS trigger AS $$
      BEGIN
        IF NEW.status = 'uploading' AND NEW.result_json IS NOT NULL AND NEW.result_json ? 'plan' THEN
          RAISE EXCEPTION 'injected claim start persistence failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
      CREATE TRIGGER test_fail_claim_start
        BEFORE UPDATE ON cloud_backup_attempts
        FOR EACH ROW EXECUTE FUNCTION test_fail_claim_start_fn();
    `);
    const key = `claim-start-fail-${Date.now()}`;
    res = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key, attemptId: 'attempt-start-fail', uploaders,
    });
    assert.equal(providerCalls, 0, 'claim start DB failure must stop before provider upload');
    assert.equal(res.skipped_reason, 'claim-update-failed');
    const row = (await sql('SELECT status FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'claimed');
  } finally {
    try { await dropTrigger('test_fail_claim_start', 'cloud_backup_attempts'); } catch {}
    try { fs.unlinkSync(file); } catch {}
  }
});

test('MEGA provider lookup reconciles an expired ambiguous upload without re-upload', async () => {
  await resetCloudState();
  await upsertSetting('mega_enabled', '1');
  await upsertSetting('mega_email', 'stub@example.test');
  await upsertSetting('mega_password', 'stub-password');
  try {
    const key = `mega-recover-${Date.now()}`;
    const attemptAt = new Date().toISOString();
    const progress = {
      kind: 'cloud_backup_progress', version: 1,
      backup_id: null, attempt_id: 'attempt-mega', attempt_at: attemptAt,
      plan: { filename: 'full-backup_mega.zip', size: 42, destinations: { telegram: false, mega: true } },
      providers: {
        telegram: { configured: false, status: 'not_configured', ok: false, at: null, error: '' },
        mega: { configured: true, status: 'uploading', ok: false, at: null, error: '' },
      },
    };
    await sql(
      `INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at, owner_token, result_json)
       VALUES ($1, 'attempt-mega', NULL, 'uploading', $2, now() - interval '1 hour', 'owner-mega', $3)`,
      [key, attemptAt, JSON.stringify(progress)]
    );
    let lookupCalls = 0;
    await cloudMod.reconcileCloudBackupClaims({
      lookupMega: async (cfg, filename, size) => {
        lookupCalls += 1;
        assert.equal(filename, 'full-backup_mega.zip');
        assert.equal(size, 42);
        return { filename, size, node_id: 'mega-node-1' };
      },
    });
    assert.equal(lookupCalls, 1);
    const row = (await sql('SELECT status, result_json FROM cloud_backup_attempts WHERE idempotency_key = $1', [key])).rows[0];
    assert.equal(row.status, 'completed');
    const result = typeof row.result_json === 'string' ? JSON.parse(row.result_json) : row.result_json;
    assert.equal(result.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    assert.equal(result.mega.status, 'success');
    const status = await cloudMod.getCloudBackupStatus();
    assert.equal(status.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    assert.equal(status.attempt_id, 'attempt-mega');
  } finally {
    // reset by next test if any
  }
});

test('stable idempotency defaults: key-only retry reuses attempt identity; different keys stay independent', async () => {
  await resetCloudState();
  const file = tmpFile();
  try {
    let calls = 0;
    const key = `key-only-${Date.now()}`;
    const first = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key,
      uploaders: { telegram: async () => { calls += 1; const e = new Error('bad request'); e.ambiguous = false; throw e; } },
    });
    assert.equal(calls, 1);
    assert.equal(first.attempt_id, key);
    assert.equal(first.aggregate, cloudMod.CLOUD_OUTCOME.ALL_CLOUD_FAILED);
    const t1 = first.attempt_at;

    const second = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key,
      uploaders: { telegram: async () => { calls += 1; return { parts: 1, size: 1 }; } },
    });
    assert.equal(calls, 2);
    assert.equal(second.attempt_id, key);
    assert.equal(second.attempt_at, t1);
    assert.equal(second.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);

    const third = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key,
      uploaders: { telegram: async () => { calls += 1; } },
    });
    assert.equal(calls, 2, 'completed logical key must not upload again');
    assert.equal(third.deduplicated, true);
    assert.equal(third.attempt_id, key);

    const key2 = `other-key-${Date.now()}`;
    const other = await cloudMod.pushCloudFile(file, path.basename(file), fs.statSync(file).size, {
      idempotencyKey: key2,
      uploaders: { telegram: async () => { calls += 1; return { parts: 1, size: 1 }; } },
    });
    assert.equal(calls, 3, 'different key is independent');
    assert.equal(other.aggregate, cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS);
    assert.notEqual(other.attempt_id, key);
  } finally {
    try { fs.unlinkSync(file); } catch {}
  }
});
