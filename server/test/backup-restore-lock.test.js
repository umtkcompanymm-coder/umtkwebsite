import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { loadServerEnv } from '../src/lib/loadEnv.js';
import { acquireRestoreLock, RESTORE_ADVISORY_LOCK_KEY } from '../src/lib/restoreLock.js';
import { createStandaloneClientConfig, STMT_TIMEOUT } from '../src/db.js';

loadServerEnv();

function makeClient() {
  return new pg.Client({ connectionString: process.env.DATABASE_URL });
}

test('restore advisory lock acquires and releases', async () => {
  const lock = await acquireRestoreLock();
  try {
    assert.equal(typeof lock.release, 'function');
    assert.equal(typeof lock.probe, 'function');
    assert.equal(lock.key, RESTORE_ADVISORY_LOCK_KEY);
    assert.equal(await lock.probe(), true);
  } finally {
    await lock.release();
  }
});

test('second restore lock attempt fails while first lock is held', async () => {
  const lock = await acquireRestoreLock();
  try {
    await assert.rejects(() => acquireRestoreLock(), (err) => err?.status === 409);
  } finally {
    await lock.release();
  }
});

test('lock is released after explicit release and can be acquired again', async () => {
  const lock = await acquireRestoreLock();
  await lock.release();
  const lock2 = await acquireRestoreLock();
  await lock2.release();
});

test('terminated lock session allows subsequent session to acquire lock', async () => {
  const c1 = makeClient();
  await c1.connect();
  try {
    const r = await c1.query('SELECT pg_try_advisory_lock($1::bigint) AS got', [RESTORE_ADVISORY_LOCK_KEY]);
    assert.equal(r.rows[0].got, true);
    // Simulate crash: end without unlock.
    await c1.end();
  } catch (e) {
    try { await c1.end(); } catch {}
    throw e;
  }

  const lock = await acquireRestoreLock();
  await lock.release();
});

test('lock acquisition fails closed when DB connection config is invalid', async () => {
  const prev = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgres://invalid:invalid@127.0.0.1:1/invalid';
  try {
    await assert.rejects(() => acquireRestoreLock(), (err) => err?.status === 503);
  } finally {
    if (prev === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prev;
  }
});

test('probe returns false after lock connection is closed', async () => {
  const lock = await acquireRestoreLock();
  // Force-close underlying connection to simulate loss.
  await lock.client.end();
  const healthy = await lock.probe();
  assert.equal(healthy, false);
  await lock.release(); // should be safe best-effort
});

test('advisory lock key is represented as a decimal string', () => {
  assert.equal(typeof RESTORE_ADVISORY_LOCK_KEY, 'string');
  assert.equal(RESTORE_ADVISORY_LOCK_KEY, '7261849302174852');
});

test('standalone client config uses the shared statement timeout setting', () => {
  const cfg = createStandaloneClientConfig();
  if (STMT_TIMEOUT > 0) {
    assert.equal(cfg.statement_timeout, STMT_TIMEOUT);
  } else {
    assert.equal(cfg.statement_timeout, undefined);
  }
});
