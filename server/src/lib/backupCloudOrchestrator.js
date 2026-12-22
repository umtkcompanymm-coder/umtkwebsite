// Cloud backup orchestration and scheduler — extracted from routes/backup.js (MA-04 Step 4).
import crypto from 'crypto';
import fs from 'fs';
import { q1 } from '../db.js';
import {
  cloudConfig,
  hasCloudDestination,
  pushCloudFile,
  getCloudBackupClaim,
  CLOUD_OUTCOME,
  reconcileCloudBackupClaims,
  reconcileCloudBackupStatus,
} from './cloudBackup.js';
import { buildFullZipFile } from './backupCreate.js';
import { getZipPassword } from './zipPassword.js';
import { getSettings } from './settings.js';

// ---------------- CLOUD AUTO BACKUP (cloud ကိုပဲ — local မသိမ်း) ----------------
// ဖွင့်ထားသော cloud service (Telegram/MEGA) များသို့ backup ကို နာရီအလိုက် အလိုအလျောက်
// ပို့သည် — local ဖိုင် / backups ဇယား row လုံးဝ မသိမ်း (disk မကုန်)

const DEFAULT_TIMER_API = {
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
};

export async function createCloudBackup({ note = '☁️ Cloud Auto Backup', idempotencyKey = null, attemptId = null } = {}) {
  // Auto backup လည်း manual ကဲ့သို့ပင် — admin စကားဝှက်ဖြင့် ကာကွယ်ထားသော full ZIP (cloud ကိုသာ — local မသိမ်း)
  const password = await getZipPassword();
  const suppliedKey = idempotencyKey && String(idempotencyKey).trim() ? String(idempotencyKey).trim() : null;
  const suppliedAttemptId = attemptId && String(attemptId).trim() ? String(attemptId).trim() : null;
  const stableAttemptId = suppliedAttemptId || suppliedKey || `cloud-${Date.now()}-${crypto.randomUUID()}`;
  const stableKey = suppliedKey || stableAttemptId;

  // Resolve the immutable attempt timestamp so the filename is stable across
  // retries/restarts (same attempt -> same stamp -> same remote filename).
  let stableAttemptAt = new Date().toISOString();
  try {
    const existingClaim = await getCloudBackupClaim(stableKey);
    if (existingClaim?.attempt_at) {
      const d = new Date(existingClaim.attempt_at);
      if (!Number.isNaN(d.getTime())) stableAttemptAt = d.toISOString();
    }
  } catch { /* fall back to generated timestamp; claim insert will persist it */ }

  const built = await buildFullZipFile({ note, password, nameToken: stableKey, attemptAt: stableAttemptAt });
  let cloud;
  try {
    cloud = await pushCloudFile(built.path, built.filename, built.size, { attemptId: stableAttemptId, idempotencyKey: stableKey, attemptAt: stableAttemptAt });
  } finally {
    // upload ပြီး/မအောင် ဖြစ်ပါစေ temp ဖိုင် ချက်ချင်း ဖျက်သည် (disk မကုန်စေရ)
    try { fs.unlinkSync(built.path); } catch {}
  }
  return { filename: built.filename, size: built.size, media_files: built.media_files, encrypted: built.encrypted, cloud, idempotency_key: stableKey, attempt_id: stableAttemptId };
}

function defaultSchedulerDeps() {
  return {
    getSettings,
    cloudConfig,
    hasCloudDestination,
    pushCloudFile,
    getCloudBackupClaim,
    reconcileCloudBackupClaims,
    reconcileCloudBackupStatus,
    q1,
    getZipPassword,
    buildFullZipFile,
    createCloudBackup: (opts) => createCloudBackup(opts),
    // Override point for tests and explicit failure simulation.
    cloudAutoConfig: null,
  };
}

async function readCloudAutoConfig(deps) {
  const cfg = { enabled: '0', hours: '24' };
  try {
    const v = await deps.getSettings(['cloud_auto_enabled', 'cloud_auto_hours']);
    if (v.cloud_auto_enabled !== undefined) cfg.enabled = v.cloud_auto_enabled;
    if (v.cloud_auto_hours !== undefined) cfg.hours = v.cloud_auto_hours;
  } catch { /* settings table missing / startup race — defaults */ }
  return cfg;
}

/**
 * Create an isolated scheduler instance. Production uses the singleton below;
 * tests can create instances with fake dependencies/timers and a shared fake lock.
 */
export function createCloudAutoBackupScheduler({ deps = {}, timerApi = DEFAULT_TIMER_API } = {}) {
  const resolved = { ...defaultSchedulerDeps(), ...deps };
  if (typeof resolved.cloudAutoConfig !== 'function') {
    resolved.cloudAutoConfig = () => readCloudAutoConfig(resolved);
  }
  const timers = timerApi || DEFAULT_TIMER_API;

  let cloudTimer = null;
  let cloudFirstRunTimer = null;
  let reconTimer = null;
  let lastWrap = null;
  let reconRunning = false;
  let startCount = 0;
  let active = false;
  let operationChain = Promise.resolve();

  function serialize(fn) {
    const next = operationChain.then(fn, fn);
    operationChain = next.then(() => undefined, () => undefined);
    return next;
  }

  function clearTimers() {
    if (cloudTimer) { timers.clearInterval(cloudTimer); cloudTimer = null; }
    if (cloudFirstRunTimer) { timers.clearTimeout(cloudFirstRunTimer); cloudFirstRunTimer = null; }
    if (reconTimer) { timers.clearInterval(reconTimer); reconTimer = null; }
  }

  async function rescheduleNow({ firstRun = true, wrap = null } = {}) {
    if (typeof wrap === 'function') lastWrap = wrap;
    const resolvedWrap = typeof lastWrap === 'function' ? lastWrap : null;
    clearTimers();
    const cfg = await resolved.cloudAutoConfig();
    if (cfg.enabled !== '1') {
      active = true;
      console.log('[cloud-backup] auto disabled — no schedule');
      // Still run background reconciliation even when auto-backup is disabled.
      const reconFn = async () => {
        if (reconRunning) return;
        reconRunning = true;
        try {
          try { await resolved.reconcileCloudBackupClaims(); } catch (e) { console.error('[cloud-backup] reconciliation failed:', e.message); }
          try { await resolved.reconcileCloudBackupStatus(); } catch (e) { console.error('[cloud-backup] status reconciliation failed:', e.message); }
        } finally { reconRunning = false; }
      };
      const gatedRecon = resolvedWrap ? resolvedWrap(reconFn) : reconFn;
      reconTimer = timers.setInterval(gatedRecon, 30 * 60 * 1000);
      reconTimer?.unref?.();
      return;
    }

    const hours = Math.max(1, Math.min(720, parseInt(cfg.hours, 10) || 24));
    const run = async () => {
      try {
        // Reconcile stale cloud backup claims before starting a new backup.
        try { await resolved.reconcileCloudBackupClaims(); } catch (e) { console.error('[cloud-backup] reconciliation failed:', e.message); }
        // Recover completed-but-unpersisted cloud statuses.
        try { await resolved.reconcileCloudBackupStatus(); } catch (e) { console.error('[cloud-backup] status reconciliation failed:', e.message); }
        const c = await resolved.cloudConfig();
        if (!resolved.hasCloudDestination(c)) {
          console.log('[cloud-backup] auto skip — no cloud destination configured');
          return;
        }
        // Stable idempotency for the same logical auto-backup run across retries/restarts.
        // The key is persisted in settings until the attempt reaches a final cloud result.
        let pendingKey = null;
        try {
          const row = await resolved.q1("SELECT value FROM settings WHERE key = 'cloud_auto_pending_key'");
          pendingKey = row?.value ? String(row.value).trim() : null;
        } catch {}
        if (!pendingKey) {
          const candidate = `auto-${crypto.randomUUID()}`;
          try {
            await resolved.q1("INSERT INTO settings (key, value) VALUES ('cloud_auto_pending_key', $1) ON CONFLICT (key) DO NOTHING", [candidate]);
            const row = await resolved.q1("SELECT value FROM settings WHERE key = 'cloud_auto_pending_key'");
            pendingKey = row?.value ? String(row.value).trim() : candidate;
          } catch { pendingKey = candidate; }
        }
        const r = await resolved.createCloudBackup({ note: '☁️ Cloud Auto Backup', idempotencyKey: pendingKey, attemptId: pendingKey });
        if (r?.cloud?.aggregate === CLOUD_OUTCOME.CLOUD_SUCCESS || r?.cloud?.aggregate === CLOUD_OUTCOME.PARTIAL_CLOUD_SUCCESS || r?.cloud?.aggregate === CLOUD_OUTCOME.NO_CLOUD_DESTINATION) {
          try { await resolved.q1("DELETE FROM settings WHERE key = 'cloud_auto_pending_key' AND value = $1", [pendingKey]); } catch {}
        }
        console.log(`[cloud-backup] auto pushed ${r.filename} (${r.size} bytes)`);
      } catch (e) {
        console.error('[cloud-backup] auto push failed:', e.message);
      }
    };
    const gatedRun = resolvedWrap ? resolvedWrap(run) : run;
    cloudTimer = timers.setInterval(gatedRun, hours * 60 * 60 * 1000);
    cloudTimer?.unref?.();
    // ပထမဆုံးအကြိမ် — server စတင်ပြီး ၅ မိနစ်အကြာတွင် (restart တိုင်း ချက်ချင်း မလုပ်ဘဲ)
    if (firstRun) {
      cloudFirstRunTimer = timers.setTimeout(gatedRun, 5 * 60 * 1000);
      cloudFirstRunTimer?.unref?.();
    }
    // Background reconciliation timer (runs every 30 min regardless of backup schedule).
    const reconFn2 = async () => {
      if (reconRunning) return;
      reconRunning = true;
      try {
        try { await resolved.reconcileCloudBackupClaims(); } catch (e) { console.error('[cloud-backup] reconciliation failed:', e.message); }
        try { await resolved.reconcileCloudBackupStatus(); } catch (e) { console.error('[cloud-backup] status reconciliation failed:', e.message); }
      } finally { reconRunning = false; }
    };
    const gatedRecon2 = resolvedWrap ? resolvedWrap(reconFn2) : reconFn2;
    reconTimer = timers.setInterval(gatedRecon2, 30 * 60 * 1000);
    reconTimer?.unref?.();
    active = true;
    console.log(`[cloud-backup] auto scheduled — every ${hours}h (cloud only, no local)`);
  }

  async function reschedule(opts = {}) {
    return serialize(() => rescheduleNow(opts));
  }

  async function start({ wrap = null } = {}) {
    startCount += 1;
    try {
      await serialize(() => rescheduleNow({ wrap }));
      active = true;
      console.log('[cloud-backup] scheduler initialized during boot');
    } catch (e) {
      active = false;
      console.error('[cloud-backup] scheduler startup failed:', e?.message || String(e));
      throw e;
    }
  }

  function stop() {
    clearTimers();
    active = false;
  }

  function getStatus() {
    return {
      started: active,
      startCount,
      hasCloudTimer: !!cloudTimer,
      hasFirstRunTimer: !!cloudFirstRunTimer,
      hasReconTimer: !!reconTimer,
    };
  }

  function resetForTests() {
    startCount = 0;
    active = false;
  }

  return { reschedule, start, stop, getStatus, resetForTests };
}

const defaultScheduler = createCloudAutoBackupScheduler();

export function rescheduleCloudAutoBackup(opts = {}) {
  return defaultScheduler.reschedule(opts);
}

// backward-compat — index.js မှ ခေါ်သည်
export function startCloudAutoBackup(opts = {}) {
  return defaultScheduler.start(opts);
}

export function getCloudAutoBackupStatus() {
  return defaultScheduler.getStatus();
}

export function resetCloudAutoBackupStatusForTests() {
  defaultScheduler.resetForTests();
}

export function stopCloudAutoBackupTimers() {
  defaultScheduler.stop();
}
