import test from 'node:test';
import assert from 'node:assert/strict';
import { setupTestDb, dropTestDb, testDbUrl } from './helpers.js';

let orchestrator;
let cloudMod;
let pool;

test.before(async () => {
  process.env.DOTENV_NO_OVERRIDE = '1';
  await setupTestDb();
  process.env.DATABASE_URL = testDbUrl();
  const dbMod = await import('../src/db.js');
  pool = dbMod.pool;
  orchestrator = await import('../src/lib/backupCloudOrchestrator.js');
  cloudMod = await import('../src/lib/cloudBackup.js');
  orchestrator.resetCloudAutoBackupStatusForTests();
});

test.after(async () => {
  orchestrator.stopCloudAutoBackupTimers();
  await dropTestDb().catch(() => {});
});

function createFakeTimers() {
  let nextId = 1;
  const intervals = new Map();
  const timeouts = new Map();
  const makeHandle = (map, kind, fn, ms) => {
    const handle = {
      kind,
      id: nextId++,
      fn,
      ms,
      unref() { return handle; },
    };
    map.set(handle.id, handle);
    return handle;
  };
  return {
    intervals,
    timeouts,
    api: {
      setInterval: (fn, ms) => makeHandle(intervals, 'interval', fn, ms),
      clearInterval: (handle) => { if (handle?.id) intervals.delete(handle.id); },
      setTimeout: (fn, ms) => makeHandle(timeouts, 'timeout', fn, ms),
      clearTimeout: (handle) => { if (handle?.id) timeouts.delete(handle.id); },
    },
    activeIntervals: () => [...intervals.values()],
    activeTimeouts: () => [...timeouts.values()],
  };
}

function makeFakeLeaderGate({ leader = true } = {}) {
  const state = { leader, calls: 0, passed: 0, active: 0, maxActive: 0 };
  state.wrap = (fn) => async (...args) => {
    state.calls += 1;
    if (!state.leader) return { ran: false, reason: 'not-leader' };
    state.passed += 1;
    state.active += 1;
    state.maxActive = Math.max(state.maxActive, state.active);
    try {
      const result = await fn(...args);
      return { ran: true, result };
    } finally {
      state.active -= 1;
    }
  };
  return state;
}

function makeSharedLock() {
  let held = false;
  const state = { acquires: 0, concurrentBlocked: 0 };
  state.wrapFor = () => (fn) => async (...args) => {
    if (held) {
      state.concurrentBlocked += 1;
      return { ran: false, reason: 'busy' };
    }
    held = true;
    state.acquires += 1;
    try {
      const result = await fn(...args);
      return { ran: true, result };
    } finally {
      held = false;
    }
  };
  return state;
}

function makeSchedulerHarness({ timers = createFakeTimers(), config = { enabled: '1', hours: '1' }, overrides = {} } = {}) {
  const calls = { upload: 0, reconcileClaims: 0, reconcileStatus: 0 };
  const deps = {
    cloudAutoConfig: async () => config,
    cloudConfig: async () => ({ telegramConfigured: true }),
    hasCloudDestination: () => true,
    getSettings: async () => ({}),
    reconcileCloudBackupClaims: async () => { calls.reconcileClaims += 1; return true; },
    reconcileCloudBackupStatus: async () => { calls.reconcileStatus += 1; return true; },
    q1: async (sql) => {
      if (/SELECT value FROM settings/i.test(sql)) return null;
      return null;
    },
    createCloudBackup: async () => {
      calls.upload += 1;
      return { filename: 'cloud.zip', size: 1, cloud: { aggregate: cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS } };
    },
    ...overrides,
  };
  const scheduler = orchestrator.createCloudAutoBackupScheduler({ deps, timerApi: timers.api });
  return { scheduler, timers, calls, deps };
}

function mainCallback(timers) {
  const m = timers.activeIntervals().find((h) => h.ms === 60 * 60 * 1000);
  assert.ok(m, 'main backup interval must exist');
  return m.fn;
}

function reconCallback(timers) {
  const m = timers.activeIntervals().find((h) => h.ms === 30 * 60 * 1000);
  assert.ok(m, 'reconciliation interval must exist');
  return m.fn;
}

test('boot start schedules timers without immediate provider upload', async () => {
  const { scheduler, timers, calls } = makeSchedulerHarness();
  const gate = makeFakeLeaderGate();
  await scheduler.start({ wrap: gate.wrap });
  assert.equal(calls.upload, 0);
  assert.equal(gate.calls, 0, 'startup must not invoke the wrapped job');
  assert.equal(timers.activeIntervals().length, 2);
  assert.equal(timers.activeTimeouts().length, 1);
  assert.equal(scheduler.getStatus().hasCloudTimer, true);
  assert.equal(scheduler.getStatus().hasReconTimer, true);
});

test('settings reschedule preserves the original leader wrapper and main callback runs through it', async () => {
  const { scheduler, timers, calls } = makeSchedulerHarness();
  const gate = makeFakeLeaderGate({ leader: false });
  await scheduler.start({ wrap: gate.wrap });
  await scheduler.reschedule({ firstRun: false });
  assert.equal(timers.activeTimeouts().length, 0);
  const runMain = mainCallback(timers);
  const nonLeader = await runMain();
  assert.equal(nonLeader.ran, false);
  assert.equal(calls.upload, 0);
  gate.leader = true;
  const leader = await runMain();
  assert.equal(leader.ran, true);
  assert.equal(calls.upload, 1);
  assert.ok(gate.calls >= 2);
  const recon = reconCallback(timers);
  await recon();
  assert.ok(calls.reconcileClaims >= 1);
});

test('a non-leader cannot invoke provider upload on any timer callback', async () => {
  const { scheduler, timers, calls } = makeSchedulerHarness();
  const gate = makeFakeLeaderGate({ leader: false });
  await scheduler.start({ wrap: gate.wrap });
  const callbacks = [
    mainCallback(timers),
    reconCallback(timers),
    timers.activeTimeouts()[0].fn,
  ];
  for (const cb of callbacks) {
    const r = await cb();
    if (r) assert.equal(r.ran, false);
  }
  assert.equal(calls.upload, 0);
  assert.equal(calls.reconcileClaims, 0);
});

test('two instances cannot run the same scheduled work concurrently', async () => {
  const shared = makeSharedLock();
  let releaseFirst;
  const gate = new Promise((resolve) => { releaseFirst = resolve; });
  const a = makeSchedulerHarness({ overrides: {
    createCloudBackup: async () => {
      await gate;
      return { filename: 'a.zip', size: 1, cloud: { aggregate: cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS } };
    },
  } });
  const b = makeSchedulerHarness({ overrides: {
    createCloudBackup: async () => ({ filename: 'b.zip', size: 1, cloud: { aggregate: cloudMod.CLOUD_OUTCOME.CLOUD_SUCCESS } }),
  } });
  await a.scheduler.start({ wrap: shared.wrapFor('a') });
  await b.scheduler.start({ wrap: shared.wrapFor('b') });
  const p1 = mainCallback(a.timers)();
  const p2 = mainCallback(b.timers)();
  const second = await p2;
  assert.equal(second.ran, false);
  assert.ok(shared.concurrentBlocked >= 1);
  releaseFirst();
  const first = await p1;
  assert.equal(first.ran, true);
  assert.equal(shared.acquires, 1);
});

test('leader loss blocks further provider side effects', async () => {
  const { scheduler, timers, calls } = makeSchedulerHarness();
  const gate = makeFakeLeaderGate({ leader: true });
  await scheduler.start({ wrap: gate.wrap });
  const runMain = mainCallback(timers);
  assert.equal((await runMain()).ran, true);
  assert.equal(calls.upload, 1);
  gate.leader = false;
  const afterLoss = await runMain();
  assert.equal(afterLoss.ran, false);
  assert.equal(calls.upload, 1);
  assert.equal(calls.reconcileClaims, 1);
});

test('repeated and concurrent reschedule does not create duplicate timers', async () => {
  const { scheduler, timers, calls } = makeSchedulerHarness();
  const gate = makeFakeLeaderGate({ leader: false });
  await Promise.all([
    scheduler.start({ wrap: gate.wrap }),
    scheduler.reschedule({ firstRun: false }),
    scheduler.reschedule({ firstRun: true }),
    scheduler.start({ wrap: gate.wrap }),
    scheduler.reschedule({ firstRun: false }),
  ]);
  assert.equal(timers.activeIntervals().length, 2);
  assert.ok(timers.activeTimeouts().length <= 1);
  await scheduler.reschedule({ firstRun: true });
  assert.equal(timers.activeIntervals().length, 2);
  assert.equal(timers.activeTimeouts().length, 1);
  const runMain = mainCallback(timers);
  const r = await runMain();
  assert.equal(r.ran, false);
  assert.equal(calls.upload, 0);
  assert.equal(scheduler.getStatus().started, true);
});

test('startup failure is observable and does not mark the scheduler active', async () => {
  const { scheduler, timers } = makeSchedulerHarness({
    overrides: {
      cloudAutoConfig: async () => { throw new Error('settings unavailable'); },
    },
  });
  await assert.rejects(() => scheduler.start({ wrap: (fn) => fn }), /settings unavailable/);
  const status = scheduler.getStatus();
  assert.equal(status.started, false);
  assert.equal(status.hasCloudTimer, false);
  assert.equal(status.hasReconTimer, false);
  assert.equal(timers.activeIntervals().length, 0);
  assert.equal(timers.activeTimeouts().length, 0);
});

test('shutdown stops timers and releases only safely idle owned claims', async () => {
  const { scheduler, timers } = makeSchedulerHarness();
  await scheduler.start({ wrap: (fn) => fn });
  assert.ok(timers.activeIntervals().length > 0);
  scheduler.stop();
  assert.equal(timers.activeIntervals().length, 0);
  assert.equal(timers.activeTimeouts().length, 0);
  assert.equal(scheduler.getStatus().started, false);

  const ownPrefix = cloudMod.CLOUD_OWNER_INSTANCE_ID;
  const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const idleKey = `shutdown-idle-${suffix}`;
  const uploadingKey = `shutdown-uploading-${suffix}`;
  const ambiguousKey = `shutdown-ambiguous-${suffix}`;
  const otherKey = `shutdown-other-${suffix}`;
  const insert = (key, status, owner) => pool.query(
    `INSERT INTO cloud_backup_attempts (idempotency_key, attempt_id, backup_id, status, attempt_at, lease_expires_at, owner_token)
     VALUES ($1, $2, 1, $3, now(), now() + interval '10 minutes', $4)`,
    [key, key, status, owner]
  );
  await insert(idleKey, 'claimed', `${ownPrefix}:idle`);
  await insert(uploadingKey, 'uploading', `${ownPrefix}:uploading`);
  await insert(ambiguousKey, 'ambiguous', `${ownPrefix}:ambiguous`);
  await insert(otherKey, 'claimed', 'other-instance:claimed');

  const summary = await cloudMod.releaseIdleOwnedCloudClaims();
  assert.ok(summary.released >= 1);
  assert.ok(summary.retained >= 2);
  const rows = await pool.query(
    'SELECT idempotency_key, status FROM cloud_backup_attempts WHERE idempotency_key = ANY($1::text[])',
    [[idleKey, uploadingKey, ambiguousKey, otherKey]]
  );
  const byKey = Object.fromEntries(rows.rows.map((r) => [r.idempotency_key, r.status]));
  assert.equal(byKey[idleKey], undefined, 'idle owned claim is released');
  assert.equal(byKey[uploadingKey], 'uploading', 'in-flight uploading claim retained');
  assert.equal(byKey[ambiguousKey], 'ambiguous', 'ambiguous claim retained for reconciliation');
  assert.equal(byKey[otherKey], 'claimed', 'other instance claim untouched');
});
