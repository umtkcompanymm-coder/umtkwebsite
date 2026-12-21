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
let cloudTimer = null;
let cloudFirstRunTimer = null;
let reconTimer = null;
let lastCloudWrap = null;
let reconRunning = false;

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

async function cloudAutoConfig() {
  const cfg = { enabled: '0', hours: '24' };
  try {
    const v = await getSettings(['cloud_auto_enabled', 'cloud_auto_hours']);
    if (v.cloud_auto_enabled !== undefined) cfg.enabled = v.cloud_auto_enabled;
    if (v.cloud_auto_hours !== undefined) cfg.hours = v.cloud_auto_hours;
  } catch { /* settings table missing / startup race — defaults */ }
  return cfg;
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.firstRun] boot ပြီး ၅ မိနစ်အကြာ ပထမဆုံး run
 * @param {((fn: Function) => Function)|null} [opts.wrap] — run တိုင်းကို ပတ်ပေးသည်
 *        (index.js က scheduler leader-lock ဖြင့် ပတ်ရန် ပေးသည် — instance ၂ ခု ဖွင့်လျှင်
 *         backup ZIP (၇၆၃ MB အထိ) နှစ်ခု တပြိုင်နက် ဆောက်ခြင်းကို ကာသည်)
 */
export async function rescheduleCloudAutoBackup({ firstRun = true, wrap = null } = {}) {
  if (wrap) lastCloudWrap = wrap;
  const resolvedWrap = wrap || lastCloudWrap;
  if (cloudTimer) { clearInterval(cloudTimer); cloudTimer = null; }
  if (cloudFirstRunTimer) { clearTimeout(cloudFirstRunTimer); cloudFirstRunTimer = null; }
  if (reconTimer) { clearInterval(reconTimer); reconTimer = null; }
  const cfg = await cloudAutoConfig();
  if (cfg.enabled !== '1') {
    console.log('[cloud-backup] auto disabled — no schedule');
    // Still run background reconciliation even when auto-backup is disabled.
    const reconFn = async () => {
      if (reconRunning) return;
      reconRunning = true;
      try {
        try { await reconcileCloudBackupClaims(); } catch (e) { console.error('[cloud-backup] reconciliation failed:', e.message); }
        try { await reconcileCloudBackupStatus(); } catch (e) { console.error('[cloud-backup] status reconciliation failed:', e.message); }
      } finally { reconRunning = false; }
    };
    const gatedRecon = resolvedWrap ? resolvedWrap(reconFn) : reconFn;
    reconTimer = setInterval(gatedRecon, 30 * 60 * 1000);
    reconTimer.unref?.();
    return;
  }

  const hours = Math.max(1, Math.min(720, parseInt(cfg.hours, 10) || 24));
  const run = async () => {
    try {
      // Reconcile stale cloud backup claims before starting a new backup.
      try { await reconcileCloudBackupClaims(); } catch (e) { console.error('[cloud-backup] reconciliation failed:', e.message); }
      // Recover completed-but-unpersisted cloud statuses.
      try { await reconcileCloudBackupStatus(); } catch (e) { console.error('[cloud-backup] status reconciliation failed:', e.message); }
      const c = await cloudConfig();
      if (!hasCloudDestination(c)) {
        console.log('[cloud-backup] auto skip — no cloud destination configured');
        return;
      }
      // Stable idempotency for the same logical auto-backup run across retries/restarts.
      // The key is persisted in settings until the attempt reaches a final cloud result.
      let pendingKey = null;
      try {
        const row = await q1("SELECT value FROM settings WHERE key = 'cloud_auto_pending_key'");
        pendingKey = row?.value ? String(row.value).trim() : null;
      } catch {}
      if (!pendingKey) {
        const candidate = `auto-${crypto.randomUUID()}`;
        try {
          await q1("INSERT INTO settings (key, value) VALUES ('cloud_auto_pending_key', $1) ON CONFLICT (key) DO NOTHING", [candidate]);
          const row = await q1("SELECT value FROM settings WHERE key = 'cloud_auto_pending_key'");
          pendingKey = row?.value ? String(row.value).trim() : candidate;
        } catch { pendingKey = candidate; }
      }
      const r = await createCloudBackup({ note: '☁️ Cloud Auto Backup', idempotencyKey: pendingKey, attemptId: pendingKey });
      if (r?.cloud?.aggregate === CLOUD_OUTCOME.CLOUD_SUCCESS || r?.cloud?.aggregate === CLOUD_OUTCOME.PARTIAL_CLOUD_SUCCESS || r?.cloud?.aggregate === CLOUD_OUTCOME.NO_CLOUD_DESTINATION) {
        try { await q1("DELETE FROM settings WHERE key = 'cloud_auto_pending_key' AND value = $1", [pendingKey]); } catch {}
      }
      console.log(`[cloud-backup] auto pushed ${r.filename} (${r.size} bytes)`);
    } catch (e) {
      console.error('[cloud-backup] auto push failed:', e.message);
    }
  };
  const gatedRun = wrap ? wrap(run) : run;
  cloudTimer = setInterval(gatedRun, hours * 60 * 60 * 1000);
  cloudTimer.unref?.();
  // ပထမဆုံးအကြိမ် — server စတင်ပြီး ၅ မိနစ်အကြာတွင် (restart တိုင်း ချက်ချင်း မလုပ်ဘဲ)
  if (firstRun) {
    cloudFirstRunTimer = setTimeout(gatedRun, 5 * 60 * 1000);
    cloudFirstRunTimer.unref?.();
  }
  // Background reconciliation timer (runs every 30 min regardless of backup schedule).
  const reconFn2 = async () => {
    if (reconRunning) return;
    reconRunning = true;
    try {
      try { await reconcileCloudBackupClaims(); } catch (e) { console.error('[cloud-backup] reconciliation failed:', e.message); }
      try { await reconcileCloudBackupStatus(); } catch (e) { console.error('[cloud-backup] status reconciliation failed:', e.message); }
    } finally { reconRunning = false; }
  };
  const gatedRecon2 = resolvedWrap ? resolvedWrap(reconFn2) : reconFn2;
  reconTimer = setInterval(gatedRecon2, 30 * 60 * 1000);
  reconTimer.unref?.();
  console.log(`[cloud-backup] auto scheduled — every ${hours}h (cloud only, no local)`);
}

// backward-compat — index.js မှ ခေါ်သည်
export function startCloudAutoBackup({ wrap = null } = {}) {
  rescheduleCloudAutoBackup({ wrap });
}

export function stopCloudAutoBackupTimers() {
  if (cloudTimer) { clearInterval(cloudTimer); cloudTimer = null; }
  if (cloudFirstRunTimer) { clearTimeout(cloudFirstRunTimer); cloudFirstRunTimer = null; }
  if (reconTimer) { clearInterval(reconTimer); reconTimer = null; }
}
