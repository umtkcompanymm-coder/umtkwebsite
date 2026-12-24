import { Router } from 'express';

import crypto from 'crypto';

import fs from 'fs';

import path from 'path';

import { Writable } from 'stream';

import multer from 'multer';

import bcrypt from 'bcryptjs';

import { ZipWriter, ZipReader, BlobReader, Uint8ArrayWriter, TextReader, configure } from '@zip.js/zip.js/index-native.js';

// Node — Web Worker မသုံး (embedded JS zlib)

configure({ useWebWorkers: false });

import { fileURLToPath } from 'url';

import { query, q1, pool } from '../db.js';

import { getSetting } from '../lib/settings.js';

import { requireAuth } from '../middleware/auth.js';

import { requirePerm } from '../lib/permissions.js';

import { logActivity } from '../lib/audit.js';

import { cloudConfig, sendTelegramMessage, testMega, pushBackup, pushCloudFile, recordCloudBackupPending, getCloudBackupStatus, CLOUD_OUTCOME } from '../lib/cloudBackup.js';

import { UPLOAD_DIR, verifyUploadContent } from '../middleware/upload.js';

import { getZipPassword, setZipPassword, isZipPasswordConfigured } from '../lib/zipPassword.js';

import { newTempPath, readHeadBytes, safeUnlink, safeRm } from '../lib/tempArtifacts.js';

import { acquireRestoreLock } from '../lib/restoreLock.js';

import { RESET_SCOPES, resetDataHandler as resetDataHandlerImpl } from '../lib/backupReset.js';
import { configureRestoreRecovery, restoreJournalPath, writeRestoreJournal, readRestoreJournal, isPathWithinConfiguredRoot, isSafeConfiguredPath, readJsonNoFollow, rejectSymlinkFinding, safeRecoveryId, classifyRestoreRecoveryJournal, recordRestoreRecoveryScan, getLastRestoreRecoveryScan, inspectRestoreRecovery, getLastRestoreRecoveryFindings, queryRestoreAttemptMarker, getRestoreAttemptMarker, reconcileRestoreCommitOutcome, reconcileRestoreAttempt, reconcileRestoreRecovery } from '../lib/backupRecovery.js';
import { configureRestoreConfirmations, issueRestoreConfirmation as issueRestoreConfirmationDb, getValidRestoreConfirmation as getValidRestoreConfirmationDb, consumeRestoreConfirmation as consumeRestoreConfirmationDb, pruneExpiredRestoreConfirmations, validateRestorePlanPaths, assertRestoreRootsSafe, assertSharedRestoreStorageConfigured } from '../lib/restoreConfirmations.js';
import { configureBackupCreate, collectUploadFiles, buildFullZipFile } from '../lib/backupCreate.js';
import { createCloudBackup, rescheduleCloudAutoBackup, startCloudAutoBackup, stopCloudAutoBackupTimers } from '../lib/backupCloudOrchestrator.js';
import { readOnlySideEffectGate } from '../lib/readOnlyStartup.js';



const router = Router();

router.use(requireAuth, requirePerm('backup.manage'));



const __dirname = path.dirname(fileURLToPath(import.meta.url));

const CONFIGURED_BACKUP_DIR = String(process.env.BACKUP_DIR || '').trim();
export const BACKUP_DIR = CONFIGURED_BACKUP_DIR
  ? path.resolve(CONFIGURED_BACKUP_DIR)
  : path.join(__dirname, '../../backups');

// 🔒 MA-06 Phase 6E — read-only startup must not create backup/restore directories.
// Invalid MA06_READ_ONLY_STARTUP values throw here before any mkdir side effect.
if (readOnlySideEffectGate()) {
  console.log('[backup] read-only mode — skipped BACKUP_DIR creation');
} else {
  fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
}

// Durable, non-swept restore staging and replaced-file journals. These are never

// deleted automatically by the temp sweeper; incomplete artifacts remain for

// operator recovery after a crash or interrupted promotion.

const CONFIGURED_RESTORE_STAGING = String(process.env.RESTORE_STAGING_ROOT || '').trim();
export const RESTORE_STAGING_ROOT = CONFIGURED_RESTORE_STAGING
  ? path.resolve(CONFIGURED_RESTORE_STAGING)
  : path.join(BACKUP_DIR, 'restore-staging');

const CONFIGURED_RESTORE_REPLACED = String(process.env.RESTORE_REPLACED_ROOT || '').trim();
export const RESTORE_REPLACED_ROOT = CONFIGURED_RESTORE_REPLACED
  ? path.resolve(CONFIGURED_RESTORE_REPLACED)
  : path.join(BACKUP_DIR, 'restore-replaced');

if (readOnlySideEffectGate()) {
  console.log('[backup] read-only mode — skipped restore staging directory creation');
} else {
  fs.mkdirSync(RESTORE_STAGING_ROOT, { recursive: true, mode: 0o700 });
  fs.mkdirSync(RESTORE_REPLACED_ROOT, { recursive: true, mode: 0o700 });
}
configureRestoreRecovery({ stagingRoot: RESTORE_STAGING_ROOT, replacedRoot: RESTORE_REPLACED_ROOT });
configureRestoreConfirmations({
  stagingRoot: RESTORE_STAGING_ROOT,
  replacedRoot: RESTORE_REPLACED_ROOT,
  uploadRoot: UPLOAD_DIR,
  backupRoot: BACKUP_DIR,
});
if (!readOnlySideEffectGate()) {
  assertRestoreRootsSafe();
  assertSharedRestoreStorageConfigured();
}



const TABLES = [

  // Application-owned persistent tables — complete backup/restore coverage (C-2).
  // Order is topologically sorted by foreign-key dependency (parents before
  // children) so restore can re-insert in TABLES order and wipe in reverse.
  // `backups` is deliberately last so it is wiped first and re-inserted last
  // (FK: backups.created_by -> users.id).
  //
  // Intentionally excluded (documented):
  //   - schema_migrations: migration bookkeeping managed by the runner; restoring
  //     it would desync migration state.
  //   - restore_attempt_markers: recovery evidence for an in-flight restore; must
  //     survive restore so it is never wiped/overwritten.
  //   - user_sessions, device_tokens: preserved across restore by M-1 logic
  //     (restoring stale sessions would resurrect expired/revoked logins).
  // `plans` must come before `users` because users.plan_id references plans(id).
  'settings', 'plans', 'user_groups', 'users', 'plan_expiry_notifications', 'activity_logs',
  'security_alerts_sent', 'ip_bans', 'properties', 'property_media', 'property_history',
  'customer_favorites', 'customer_saved_searches', 'customer_notifications', 'customer_broadcasts',
  'clients', 'client_notes', 'client_media', 'follow_ups', 'transactions', 'transaction_media',
  'inquiries', 'inquiry_replies', 'locations', 'announcements', 'agents', 'ads', 'sales_stats',
  'property_view_log', 'knowledge', 'knowledge_files', 'knowledge_view_log', 'property_reports',
  'wanted_listings', 'wanted_property_matches', 'testimonials', 'help_overrides', 'help_section_views',
  'property_alerts', 'property_alert_sends', 'chatbot_faqs', 'chatbot_logs', 'plot_layers',
  'lead_unlocks', 'plot_import_log', 'plot_layers_backup', 'chat_threads', 'chat_presence',
  'chat_messages', 'chat_thread_events', 'cloud_backup_attempts', 'backups',

];



// 🔐 Package A — safe SQL identifier helpers and restore validation.

// Backup JSON can contain arbitrary object keys, so it must never be interpolated

// into SQL. Identifiers are validated against database metadata first; quoting is

// defense in depth only.

function quoteSqlIdentifier(identifier) {

  return `"${String(identifier).replace(/"/g, '""')}"`;

}



function invalidBackupError(message = 'Invalid backup data') {

  const err = new Error(message);

  err.status = 400;

  return err;

}



// 🔐 Package D — authenticated backup integrity metadata.

// A plain digest stored next to the data can be recomputed by anyone who edits

// the backup. The digest is therefore an HMAC keyed by the server secret, so a

// backup can only be altered by someone who also knows that secret.

function stableStringify(value) {

  if (value === null || typeof value !== 'object') return JSON.stringify(value);

  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;

  const keys = Object.keys(value).sort();

  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;

}



function backupIntegrityKey() {

  return process.env.BACKUP_INTEGRITY_SECRET || process.env.JWT_SECRET || '';

}



function computeBackupIntegrity(data) {

  const key = backupIntegrityKey();

  if (!key) return null;

  // Normalize through JSON first so Date/BigInt-like values are represented exactly

  // the same way they are stored in backup.json.

  const normalized = JSON.parse(JSON.stringify(data));

  return crypto.createHmac('sha256', key).update(stableStringify(normalized)).digest('hex');

}

configureBackupCreate({ tables: TABLES, computeBackupIntegrity });



function verifyBackupIntegrity(backup) {

  if (!backup || !backup.integrity) return; // Legacy backups without integrity remain compatible.

  const meta = backup.integrity;

  if (!meta || meta.algorithm !== 'hmac-sha256' || typeof meta.digest !== 'string'

      || !/^[0-9a-f]{64}$/i.test(meta.digest)) {

    throw invalidBackupError('Invalid backup integrity metadata');

  }

  const key = backupIntegrityKey();

  if (!key) throw invalidBackupError('Backup integrity cannot be verified');

  const expected = computeBackupIntegrity(backup.data);

  if (!expected) throw invalidBackupError('Backup integrity cannot be verified');

  const a = Buffer.from(expected, 'hex');

  const b = Buffer.from(meta.digest, 'hex');

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {

    throw invalidBackupError('Backup integrity check failed');

  }

}



// ---------------- ZERO SETTINGS (ဒေတာသုညပြန်ချခြင်း) ----------------

// scope → ရှင်းမည့် table များ (child → parent အစဉ် — FK-safe DELETE အတွက်)

// မှတ်ချက်: transactions.property_id → properties ON DELETE CASCADE ဖြစ်၍ —

// အိမ်ခြံမြေစာရင်း scope ဖျက်လျှင် ဆက်စပ် အရောင်း/ငှားမှတ်တမ်းများလည်း ပါဖျက်သည် (ထို scope ထဲတွင် အတူစုထားသည်)


// scope တစ်ခုချင်းစီ၏ ရှင်းမည့် အရေအတွက်

router.get('/reset-preview', async (req, res) => {

  const scopes = {};

  for (const [key, scope] of Object.entries(RESET_SCOPES)) {

    let count = 0;

    for (const t of scope.tables) {

      const r = await q1(`SELECT COUNT(*)::int AS n FROM ${t} LIMIT 1`);

      count += r.n;

    }

    scopes[key] = { label: scope.label, desc: scope.desc, count };

  }

  res.json({ scopes });

});



// scope များ သုညပြန်ချခြင်း

export async function resetDataHandler(req, res) {
  return resetDataHandlerImpl(req, res, { backupDir: BACKUP_DIR });
}

router.post('/reset', resetDataHandler);



// ---------------- CREATE BACKUP (လက်ဖြင့် + အလိုအလျောက် နှစ်မျိုးလုံး သုံးသည့် core function) ----------------

export async function createBackup({ note = '', userId = null, activity = null } = {}) {

  // 📦 MA-05 Package 1 — streaming backup creation (bounded memory)
  // ---------------------------------------------------------------
  //  ယခင် (v1) က ဇယား **အားလုံး** ကို RAM ထဲ စုပြီး JSON.stringify တစ်ခုတည်း
  //  fs.writeFileSync ဖြင့် ရေးခဲ့သည် (ဒေတာ ပမာဏနှင့် တိုး)။ ယခု —
  //   · ဇယားတစ်ခုစီကို ctid အစဉ်ဖြင့် chunk (BATCH) ဖတ်ပြီး stream ရေးသည်
  //   · တစ်ချိန်တည်း RAM ထဲ ရှိသည်မှာ chunk တစ်ခုစီသာ (bounded)
  //   · ဇယား key များကို **alphabetical** အစဉ် ရေးသည် — stableStringify ၏
  //     object-key sort နှင့် ကိုက်ညီစေရန် (HMAC compatibility)
  //   · HMAC ကို canonical data bytes အပေါ်သာ တွက်သည် (header/integrity မပါ)
  //   · REPEATABLE READ transaction တစ်ခုတည်းဖြင့် snapshot တစ်ခုသာ သုံးသည်
  //     (concurrent writes ကြောင့် mixed snapshot မဖြစ်စေရန်)
  //   · temp file → fsync → atomic rename → DB record → cloud upload (§ file safety)
  //
  //  ⚠️ ctid pagination သည် ဤ REPEATABLE READ transaction အတွင်း သာ လုံခြုံသည် —
  //     snapshot ပြင်ပတွင် ctid က ပြောင်းနိုင်သည် (VACUUM/UPDATE)။ ဤ transaction
  //     ပြင်ပ မ သုံးရ။
  //  ⚠️ request cancellation — Express 4 က AbortSignal မပေးပါ။ ဤ အဆင့်တွင်
  //     cancellation ကို မ ထည့်ပါ (scope ပြင်ပ)။

  const BATCH = 500;

  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const filename = `backup_${stamp}.json`;
  const finalPath = path.join(BACKUP_DIR, filename);
  const tmpPath = path.join(BACKUP_DIR, `.${filename}.tmp-${process.pid}-${Date.now()}`);

  const created_at = new Date().toISOString();

  const key = backupIntegrityKey();
  const hmac = key ? crypto.createHmac('sha256', key) : null;

  // ဇယား key များကို alphabetical အစဉ် (stableStringify ၏ object-key sort နှင့် ကိုက်ညီ)
  const sortedTables = [...TABLES].sort();

  const client = await pool.connect();
  let committed = false;
  let published = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');

    // write stream + backpressure helper
    const stream = fs.createWriteStream(tmpPath, { encoding: 'utf8' });
    let streamError = null;
    stream.on('error', (e) => { streamError = e; });

    const writeChunk = (chunk) => new Promise((resolve, reject) => {
      if (streamError) return reject(streamError);
      const cb = (err) => { if (err) reject(err); else resolve(); };
      const ok = stream.write(chunk, cb);
      if (!ok) {
        // backpressure — drain ဖြစ်မှ ဆက် (callback က drain ပြီးမှ ခေါ်သည်)
      }
    });

    try {
      // header (note က undefined လျှင် ယခင် JSON.stringify ပုံစံအတိုင်း key ကို ချန်ထား)
      let header = `{"app":"re-app","version":1,"created_at":${JSON.stringify(created_at)}`;
      if (note !== undefined) header += `,"note":${JSON.stringify(note)}`;
      header += `,"data":{`;
      await writeChunk(header);
      if (hmac) hmac.update('{');

      let firstTable = true;
      for (const t of sortedTables) {
        if (!firstTable) {
          await writeChunk(',');
          if (hmac) hmac.update(',');
        }
        firstTable = false;
        const tableKey = JSON.stringify(t);
        const tablePrefix = `${tableKey}:[`;
        await writeChunk(tablePrefix);
        if (hmac) hmac.update(tablePrefix);

        let offset = 0;
        let firstRow = true;
        while (true) {
          const res = await client.query(
            `SELECT * FROM ${quoteSqlIdentifier(t)} ORDER BY ctid LIMIT $1 OFFSET $2 /* arch:full-scan */`,
            [BATCH, offset]
          );
          const rows = res.rows || [];
          if (rows.length === 0) break;
          for (const row of rows) {
            if (!firstRow) {
              await writeChunk(',');
              if (hmac) hmac.update(',');
            }
            firstRow = false;
            // JSON round-trip normalization (computeBackupIntegrity နှင့် တူညီစေရန်)
            const normalized = JSON.parse(JSON.stringify(row));
            const canonical = stableStringify(normalized);
            await writeChunk(canonical);
            if (hmac) hmac.update(canonical);
          }
          offset += rows.length;
          if (rows.length < BATCH) break;
        }
        await writeChunk(']');
        if (hmac) hmac.update(']');
      }
      await writeChunk('}');
      if (hmac) hmac.update('}');

      // integrity field (optional, key ရှိမှ)
      if (key && hmac) {
        const digest = hmac.digest('hex');
        await writeChunk(`,"integrity":{"algorithm":"hmac-sha256","digest":${JSON.stringify(digest)}}`);
      }
      await writeChunk('}');

      await new Promise((resolve, reject) => {
        stream.end((err) => { if (err) reject(err); else resolve(); });
      });
      if (streamError) throw streamError;
    } catch (streamErr) {
      try { stream.destroy(); } catch {}
      throw streamErr;
    }

    await client.query('COMMIT');
    committed = true;

    // fsync + atomic rename (publication)
    const fd = fs.openSync(tmpPath, 'r+');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmpPath, finalPath);
    published = true;

    const size = fs.statSync(finalPath).size;
    const row = await q1(
      `INSERT INTO backups (filename, size, note, created_by) VALUES ($1,$2,$3,$4) RETURNING *`,
      [filename, size, note, userId]
    );

    // နောက်ဆုံး keep ခုသာ သိမ်းမည် — disk ပြည့်မသွားစေရန်
    let keep = 30;
    try {
      const keepVal = await getSetting('auto_backup_keep');
      if (keepVal) keep = Math.max(1, Math.min(500, parseInt(keepVal, 10) || 30));
    } catch {}
    const old = await query(
      `SELECT id, filename FROM backups WHERE id <> $1 ORDER BY created_at DESC OFFSET ${Math.max(0, keep - 1)}`,
      [row.id]
    );
    for (const o of old.rows) {
      try { if (fs.existsSync(path.join(BACKUP_DIR, o.filename))) fs.unlinkSync(path.join(BACKUP_DIR, o.filename)); } catch {}
      await q1('DELETE FROM backups WHERE id = $1', [o.id]);
    }

    if (activity) await logActivity(activity, 'create_backup', 'backup', row.id, { filename });

    return row;
  } catch (e) {
    if (!committed) {
      try { await client.query('ROLLBACK'); } catch (rbErr) {
        console.error('[backup/create] rollback failed:', rbErr?.message || rbErr);
      }
    }
    try { fs.unlinkSync(tmpPath); } catch {}
    if (published) {
      try { fs.unlinkSync(finalPath); } catch {}
    }
    throw e;
  } finally {
    client.release();
  }
}



router.post('/create', async (req, res) => {

  const row = await createBackup({ note: req.body?.note || '', userId: req.user.id, activity: req.user });

  const filePath = path.join(BACKUP_DIR, row.filename);

  const attemptId = `create-${row.id}-${Date.now()}-${crypto.randomUUID()}`;

  const attemptAt = new Date().toISOString();

  const pending = await recordCloudBackupPending({ backupId: row.id, attemptId, attemptAt });

  // Cloud upload is intentionally asynchronous so the local backup response is

  // not blocked by Telegram/MEGA. Start it only when the pending tracking record

  // was durably persisted; otherwise report persisted:false honestly.

  if (pending.persisted) {

    pushBackup(filePath, row.filename, { backupId: row.id, attemptId, attemptAt })

      .catch((e) => console.error('[cloud-backup] push failed:', e?.message || e));

  } else {

    console.error('[cloud-backup] pending status was not persisted; upload not started for backup', row.id);

  }

  res.status(201).json({

    backup: row,

    cloud: {

      aggregate: pending.aggregate,

      backup_id: row.id,

      attempt_id: attemptId,

      attempt_at: attemptAt,

      persisted: pending.persisted,

      status_url: `/api/backup/cloud-status?backup_id=${row.id}`,

    },

  });

});



// uploads/ အောက်ရှိ ဖိုင်အစစ်အားလုံး စာရင်း — full backup (ZIP) တွင် ထည့်ရန်




// Encrypted/unencrypted ZIP ဖတ်ခြင်း — backup.json + uploads ဖိုင်များ ပြန်ထုတ်

// password မှားလျှင် (သို့) ZIP ပျက်နေလျှင် → throw (caller က ကိုင်တွယ်သည်)

//

// 🔐 L-6 — ZIP password verification (restore ဘက်):

// Backup သည် WinZIP AES-256 (zip.js `password` option) ဖြင့် ကာကွယ်ထားပြီး — entry.getData()

// ခေါ်တိုင်း AES HMAC auth tag ကို အတည်ပြုသည်။ စကားဝှက် မှားလျှင် decrypt/auth fail → throw

// → ဤ function က null backup ပြန်ပြီး caller က 400 (စကားဝှက် မှားနေပါသည်) ပြန်သည် —

// ဆိုလိုသည်မှာ မှားယွင်းသော စကားဝှက်ဖြင့် restore လုပ်၍ မရ (tamper လုပ်ထားသော ZIP လည်း

// auth tag ကြောင့် မဖွင့်နိုင်)။ unencrypted (အဟောင်း) ZIP များ ဆက်လည်ပတ်ရန် '' ဖြင့် ပြန်စမ်းသည်။

// ⚠️ (2026-10-14) ယခင် `extractFullZip(buf)` သည် archive တစ်ခုလုံးကို RAM ထဲ ဖတ်ပြီး uploads ဖိုင်အားလုံးကို

// `out.files` တွင် Buffer အဖြစ် စုခဲ့သည် (752 MB uploads → 752 MB RAM → OOM)။ ယခု **အဆင့် ၂ ဆင့်** ဖြင့်

// ဖိုင်လမ်းကြောင်းမှ ဖတ်ပြီး entry တစ်ခုချင်းသာ RAM ထဲ ရှိသည် — archive အရွယ်အစားနှင့် မတိုးတော့ပါ။

// အစီအစဉ် မူ မပြောင်း — ① backup.json ဖတ်၍ password စစ် → ② DB restore → ③ uploads ဖိုင်များ disk ပေါ် ရေး။

//

// အဆင့် ၁ — `backup.json` ကိုသာ ဖတ်သည် (ကျန် entry များ၏ data ကို မဖတ်) · password မှားလျှင် throw

// (zip.js AES HMAC auth tag — L-6 verification မူ အတိုင်း) · ဖိုင်မရှိ/မဖွင့်နိုင်လျှင်လည်း throw

async function extractFullZipBackup(filePath, password = '') {

  const zipReader = new ZipReader(new BlobReader(await fs.openAsBlob(filePath)), password ? { password } : {});

  try {

    const entries = await zipReader.getEntries();

    const entry = entries.find((e) => !e.directory && e.filename === 'backup.json');

    if (!entry) return { backup: null, password };

    const data = await entry.getData(new Uint8ArrayWriter());

    return { backup: Buffer.from(data).toString('utf8'), password };

  } finally {

    try { await zipReader.close(); } catch {}

  }

}






function normalizeZipUploadRel(name) {

  const raw = String(name || '');

  if (!raw.startsWith('uploads/')) return null;

  const rel = raw.slice('uploads/'.length);

  if (!rel) return null;

  if (rel.includes(String.fromCharCode(92)) || rel.includes(String.fromCharCode(0))) throw invalidBackupError('Invalid backup archive entry');

  if (path.isAbsolute(rel) || path.win32.isAbsolute(rel)) throw invalidBackupError('Invalid backup archive entry');

  const normalized = path.posix.normalize(rel);

  if (!normalized || normalized === '.' || normalized.startsWith('../') || normalized.includes('/../')) {

    throw invalidBackupError('Invalid backup archive entry');

  }

  const segments = normalized.split('/');

  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {

    throw invalidBackupError('Invalid backup archive entry');

  }

  const dest = path.resolve(UPLOAD_DIR, ...segments);

  const root = path.resolve(UPLOAD_DIR) + path.sep;

  if (!dest.startsWith(root)) throw invalidBackupError('Invalid backup archive entry');

  return { rel: segments.join('/'), dest, segments };

}



async function stageFullZipUploads(filePath, password = '', stageDir, reservedPath = null) {

  const zipReader = new ZipReader(new BlobReader(await fs.openAsBlob(filePath)), password ? { password } : {});

  const staged = [];

  const seen = new Set();

  try {

    const entries = await zipReader.getEntries();

    for (const entry of entries) {

      if (entry.directory) {

        if (String(entry.filename || '').startsWith('uploads/')) {

          // Directory entries are ignored; files create needed directories.

        }

        continue;

      }

      if (!String(entry.filename || '').startsWith('uploads/')) continue;

      const normalized = normalizeZipUploadRel(entry.filename);

      if (!normalized) continue;

      const key = normalized.rel.toLowerCase();

      if (seen.has(key)) throw invalidBackupError('Invalid backup archive entry');

      seen.add(key);

      const data = Buffer.from(await entry.getData(new Uint8ArrayWriter()));

      const stagePath = path.join(stageDir, ...normalized.segments);
      if (reservedPath && path.resolve(stagePath) === path.resolve(reservedPath)) {
        throw invalidBackupError('Invalid backup archive entry');
      }

      fs.mkdirSync(path.dirname(stagePath), { recursive: true, mode: 0o700 });

      fs.writeFileSync(stagePath, data);

      staged.push({ rel: normalized.rel, stagePath, dest: normalized.dest, size: data.length });

    }

    return staged;

  } catch (e) {

    if (e?.status === 400) throw e;

    throw invalidBackupError('Invalid backup file');

  } finally {

    try { await zipReader.close(); } catch {}

  }

}



function backupExistingUploadFiles(stagedFiles, backupDir) {

  const backups = [];

  for (const file of stagedFiles) {

    const uploadRoot = path.resolve(UPLOAD_DIR);

    const replacedRoot = path.resolve(RESTORE_REPLACED_ROOT);

    if (!isSafeConfiguredPath(file.dest, uploadRoot)) {
      const err = new Error('Restore upload destination path is not safe');
      err.status = 400;
      throw err;
    }

    const existed = fs.existsSync(file.dest);

    const record = { rel: file.rel, dest: file.dest, existed, backupPath: null };

    if (existed) {

      const backupPath = path.join(backupDir, ...file.rel.split('/'));

      if (!isSafeConfiguredPath(backupPath, replacedRoot)) {
        const err = new Error('Restore replaced backup path is not safe');
        err.status = 400;
        throw err;
      }

      fs.mkdirSync(path.dirname(backupPath), { recursive: true, mode: 0o700 });

      fs.copyFileSync(file.dest, backupPath);

      record.backupPath = backupPath;

    }

    backups.push(record);

  }

  return backups;

}



async function promoteStagedUploads(stagedFiles, journal, stageDir, lockCheck = null) {

  const promoted = [];

  for (const file of stagedFiles) {

    if (typeof lockCheck === 'function') {

      const healthy = await lockCheck();

      if (!healthy) {

        const err = new Error('Restore lock connection lost during filesystem promotion');

        err.status = 503;

        throw err;

      }

    }

    const uploadRoot = path.resolve(UPLOAD_DIR);

    if (!stageDir || !isSafeConfiguredPath(file.stagePath, path.resolve(stageDir)) || !isSafeConfiguredPath(file.dest, uploadRoot)) {
      const err = new Error('Restore promotion path is not safe');
      err.status = 400;
      throw err;
    }

    const tmpDest = `${file.dest}.restore-tmp-${process.pid}-${Date.now()}`;

    if (!isSafeConfiguredPath(tmpDest, uploadRoot)) {
      const err = new Error('Restore promotion path is not safe');
      err.status = 400;
      throw err;
    }

    await fs.promises.mkdir(path.dirname(file.dest), { recursive: true, mode: 0o755 });

    await fs.promises.copyFile(file.stagePath, tmpDest);

    await fs.promises.rename(tmpDest, file.dest);

    promoted.push(file.rel);

    journal.promoted = promoted.slice();

    writeRestoreJournal(stageDir, journal);

  }

  return promoted;

}



async function rollbackPromotedUploads(journal, lockCheck = null) {

  const replaced = Array.isArray(journal?.replaced) ? journal.replaced : [];

  const errors = [];

  let lockLost = false;

  for (const item of replaced) {

    if (typeof lockCheck === 'function') {

      const healthy = await lockCheck();

      if (!healthy) {

        lockLost = true;

        errors.push('restore lock connection lost during rollback; rollback stopped and recovery artifacts retained');

        break;

      }

    }

    try {

      const uploadRoot = path.resolve(UPLOAD_DIR);

      const replacedRoot = path.resolve(RESTORE_REPLACED_ROOT);

      if (!item.dest || !isSafeConfiguredPath(item.dest, uploadRoot)) {
        throw new Error('unsafe rollback destination path');
      }

      if (item.existed && item.backupPath) {

        if (!isSafeConfiguredPath(item.backupPath, replacedRoot)) {
          throw new Error('unsafe rollback backup path');
        }

        const tmpDest = `${item.dest}.restore-rollback-tmp-${process.pid}-${Date.now()}`;

        if (!isSafeConfiguredPath(tmpDest, uploadRoot)) {
          throw new Error('unsafe rollback temp path');
        }

        await fs.promises.mkdir(path.dirname(item.dest), { recursive: true, mode: 0o755 });

        await fs.promises.copyFile(item.backupPath, tmpDest);

        await fs.promises.rename(tmpDest, item.dest);

      } else if (!item.existed && item.dest) {

        try {

          await fs.promises.access(item.dest);

          await fs.promises.unlink(item.dest);

        } catch (e) {

          if (e.code !== 'ENOENT') throw e;

        }

      }

    } catch (e) {

      errors.push(`${item.rel}: ${e.message}`);

    }

  }

  if (lockLost) {

    errors.push('remaining replaced files were not rolled back because lock ownership was lost');

  }

  return errors;

}



function cleanupRestoreArtifacts(stageDir, replacedDir) {

  const stagingRoot = path.resolve(RESTORE_STAGING_ROOT);

  const replacedRoot = path.resolve(RESTORE_REPLACED_ROOT);

  if (stageDir) {

    if (!isSafeConfiguredPath(stageDir, stagingRoot)) {
      const err = new Error('Restore staging cleanup path is not safe');
      err.status = 400;
      throw err;
    }

    const journalPath = restoreJournalPath(stageDir);

    if (!isSafeConfiguredPath(journalPath, stagingRoot)) {
      const err = new Error('Restore journal cleanup path is not safe');
      err.status = 400;
      throw err;
    }

    safeRm(stageDir);

    safeUnlink(journalPath);

  }

  if (replacedDir) {

    if (!isSafeConfiguredPath(replacedDir, replacedRoot)) {
      const err = new Error('Restore replaced cleanup path is not safe');
      err.status = 400;
      throw err;
    }

    safeRm(replacedDir);

  }

}



// ---------------- Package 5 — read-only restore recovery inspection ----------------

// Startup and operator inspection only. This code never deletes, repairs, promotes,

// or rolls back artifacts. It reports safe metadata only.




// Cloud-first manual backup — App တစ်ခုလုံး (ဒေတာ + ပုံ/ဗီဒီယို/ဖိုင်အစစ်အကုန်)

// admin စကားဝှက်ဖြင့် AES-ကာကွယ်ထားသော ZIP အဖြစ် server တွင် လုံးဝ မသိမ်းဘဲ PC သို့ တိုက်ရိုက် download —

// 1) ZIP တည်ဆောက် → 2) ဖွင့်ထားသော cloud (Telegram/MEGA) သို့ ဦးစားပေး ပို့ → 3) browser သို့ attachment ပြန်ပို့

// ⚠️ ZIP ကို RAM ထဲ မကိုင်တော့ပါ — temp ဖိုင်မှ browser သို့ stream ဖြင့် ပို့သည် (OOM ကာကွယ်ချက်)

router.post('/create-download', async (req, res) => {

  let built = null;

  try {

    const note = req.body?.note || '';

    const suppliedKey = (req.body?.idempotency_key || req.body?.idempotencyKey || '').trim();
    if (!suppliedKey) {
      return res.status(400).json({ error: 'idempotency_key is required for /create-download retries' });
    }

    const password = await getZipPassword(); // admin ၏ စကားဝှက် (settings မှ)

    built = await buildFullZipFile({ note, password });

    // Cloud (Telegram / MEGA) — ပထမဦးစားပေး (ပြီးသည်အထိ စောင့်ပြီး ရလဒ်ကို cloud_status တွင် မှတ်သည်)

    // The download itself remains available even if every cloud destination fails.

    const cloudAttemptId = suppliedKey;

    const cloudAttemptAt = new Date().toISOString();

    const cloudOutcome = await pushCloudFile(built.path, built.filename, built.size, {

      backupId: null,

      attemptId: cloudAttemptId,

      attemptAt: cloudAttemptAt,

      idempotencyKey: cloudAttemptId,

    });

    res.setHeader('X-Cloud-Backup-Aggregate', cloudOutcome.aggregate);

    res.setHeader('X-Cloud-Backup-Attempt-Id', cloudOutcome.attempt_id);

    res.setHeader('X-Cloud-Backup-Attempt-At', cloudOutcome.attempt_at);

    await logActivity(req.user, 'create_backup', 'backup', null, { filename: built.filename, cloud: true, server_storage: false, full: true, media_files: built.media_files, encrypted: built.encrypted, cloud_aggregate: cloudOutcome.aggregate });

    res.setHeader('Content-Type', 'application/zip');

    res.setHeader('Content-Disposition', `attachment; filename="${built.filename}"`);

    res.setHeader('Content-Length', built.size);

    // temp ဖိုင်မှ browser သို့ stream — header ပို့ပြီးနောက် error ဖြစ်လျှင် JSON ပြန်၍ မရတော့သဖြင့် ချိတ်ဆက်မှုကို ရပ်သည်

    await new Promise((resolve, reject) => {

      const rs = fs.createReadStream(built.path);

      rs.on('error', reject);

      res.on('close', () => { rs.destroy(); resolve(); });

      rs.on('end', resolve);

      rs.pipe(res);

    });

  } catch (e) {

    if (!res.headersSent) res.status(400).json({ error: `Backup ဖန်တီးမှု မအောင်ပါ: ${e.message}` });

  } finally {

    if (built?.path) { try { fs.unlinkSync(built.path); } catch {} }

  }

});



// Backup ZIP password အခြေအနေ — သတ်မှတ်ပြီးပြီလား (တန်ဖိုး မပြ · set ရ/မရ သာ)

router.get('/zip-password-status', async (req, res) => {

  res.json({ set: await isZipPasswordConfigured() });

});



// Backup ZIP password သတ်မှတ်ခြင်း — admin ၏ စကားဝှက် မှန်ကြောင်း စစ်ပြီးမှသာ သိမ်းသည်

// (admin စကားဝှက် = ZIP password ဖြစ်ကြောင်း အာမခံ — မှားရိုက်ထည့်၍ မရ)

router.post('/zip-password', async (req, res) => {

  try {

    const { password } = req.body || {};

    if (!password || password.length < 8) {

      return res.status(400).json({ error: 'စကားဝှက် အနည်းဆုံး 8 လုံး ရှိရမည်' });

    }

    const admin = await q1(`SELECT * FROM users WHERE role IN ('admin','superadmin') ORDER BY id ASC LIMIT 1`);

    if (!admin) return res.status(400).json({ error: 'admin အကောင့် မတွေ့ပါ' });

    const ok = await bcrypt.compare(password, admin.password_hash);

    if (!ok) return res.status(400).json({ error: 'admin စကားဝှက် မမှန်ပါ — ZIP password သည် admin ၏ စကားဝှက် ဖြစ်ရမည်' });

    await setZipPassword(password);

    await logActivity(req.user, 'update_settings', 'settings', null, { keys: ['zip_password'] });

    res.json({ ok: true, message: '✅ Backup ZIP password = admin စကားဝှက် — သတ်မှတ်ပြီးပါပြီ' });

  } catch (e) {

    res.status(400).json({ error: e.message });

  }

});



// Telegram bot အချက်အလက် — သိမ်းထားသော token မှ bot username (@...) ကို getMe ဖြင့် ပြန်

// (bot ကို channel ထဲ မှန်မှန် ထည့်နိုင်ရန် — token မှားလျှင်လည်း ဒီမှာ သိမည်)

// ⚠️ သိမ်းထားသော token ဖြင့်သာ စစ်သည် — ဖောင်ထဲ ရိုက်ထည့်ထားသော မသိမ်းရသေးသော token မဟုတ်

router.get('/telegram-bot-info', async (req, res) => {

  try {

    const cfg = await cloudConfig();

    if (!cfg.tg_token) return res.json({ ok: false, error: 'token-not-saved', message: 'Bot token မသိမ်းရသေးပါ — ဆက်တင် သိမ်းပြီးမှ bot နာမည် ပြနိုင်မည်' });

    const r = await fetch(`https://api.telegram.org/bot${cfg.tg_token}/getMe`, { signal: AbortSignal.timeout(15000) });

    const data = await r.json();

    if (!data.ok) return res.json({ ok: false, error: 'invalid-token', message: data.description || 'Token မမှန်ပါ' });

    res.json({

      ok: true,

      // ⚠️ `@` ကို ဤနေရာတွင် မထည့်ရ — client (BackupPage.jsx) က `🤖 @{username}` ဖြင့် ပြသသဖြင့်

      //    နှစ်ဖက်လုံး ထည့်လျှင် `@@umtkbackupbot` ကဲ့သို့ ထပ်နေသည် (username သည် raw ဖြစ်ရမည်)

      username: data.result.username ? String(data.result.username).replace(/^@+/, '') : '',

      name: data.result.first_name || '',

      bot_id: data.result.id,

    });

  } catch (e) {

    res.status(400).json({ error: `Bot အချက်အလက် ရယူ၍ မရပါ: ${e.message}` });

  }

});



// Cloud Backup ဆက်တင် စမ်းသပ်ချက် — Telegram: test message ပို့ · MEGA: ချိတ်ဆက်မှု စစ်

// (သိမ်းထားပြီးသား ဆက်တင်များဖြင့် — ဖောင်ထဲက မသိမ်းရသေးသော တန်ဖိုးနှင့် စမ်းရန် body.tg_token စသည် ထည့်နိုင်)

router.post('/test-cloud', async (req, res) => {

  const b = req.body || {};

  const cfg = await cloudConfig();

  const merged = { ...cfg, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined && v !== null && v !== '')) };

  // 🔐 မျက်နှာဖုံး (••••••••abcd) ကို client က ပြန်ပို့မိလျှင် — သိမ်းထားသည့် token ကို သုံးမည် (mask ဖြင့် Telegram API မခေါ်ရ)

  if (String(merged.tg_token || '').includes('•')) merged.tg_token = cfg.tg_token;

  try {

    if (b.service === 'telegram') {

      if (!merged.tg_token || !merged.tg_chat_id) return res.status(400).json({ error: 'Telegram token + Chat ID နှစ်ခုလုံး ဖြည့်ပါ' });

      await sendTelegramMessage(merged.tg_token, merged.tg_chat_id, '✅ Cloud Backup စနစ် — Telegram ချိတ်ဆက်မှု အောင်မြင်ပါပြီ');

      res.json({ ok: true, message: '✅ Telegram စမ်းသပ်မှု အောင်မြင်ပါပြီ — Channel/chat ထဲ ဝင်ကြည့်ပါ' });

    } else if (b.service === 'mega') {

      if (!merged.mega_email || !merged.mega_password) return res.status(400).json({ error: 'MEGA email + password နှစ်ခုလုံး ဖြည့်ပါ' });

      await testMega(merged);

      res.json({ ok: true, message: '✅ MEGA ချိတ်ဆက်မှု အောင်မြင်ပါပြီ' });

    } else {

      return res.status(400).json({ error: 'service = telegram သို့မဟုတ် mega ဖြစ်ရမည်' });

    }

  } catch (e) {

    res.status(400).json({ error: `စမ်းသပ်မှု မအောင်ပါ: ${e.message}` });

  }

});



// ---------------- MANUAL CLOUD-ONLY BACKUP ----------------

router.post('/create-cloud', async (req, res) => {

  try {

    const suppliedKey = (req.body?.idempotency_key || req.body?.idempotencyKey || '');

    const idempotencyKey = suppliedKey && String(suppliedKey).trim() ? String(suppliedKey).trim() : null;

    const suppliedAttemptId = req.body?.attempt_id || req.body?.attemptId || null;

    const r = await createCloudBackup({

      note: req.body?.note || '☁️ Cloud Auto Backup',

      idempotencyKey,

      attemptId: suppliedAttemptId || idempotencyKey,

    });

    const aggregate = r?.cloud?.aggregate;

    const succeeded = aggregate === CLOUD_OUTCOME.CLOUD_SUCCESS || aggregate === CLOUD_OUTCOME.PARTIAL_CLOUD_SUCCESS;

    if (aggregate === CLOUD_OUTCOME.CLOUD_AMBIGUOUS) {

      return res.status(409).json({

        ok: false,

        error: 'Cloud backup outcome is ambiguous; do not retry automatically',

        filename: r?.filename,

        cloud: r?.cloud,

      });

    }

    if (!succeeded || r?.cloud?.persisted === false) {

      return res.status(400).json({

        ok: false,

        error: `Cloud backup မအောင်ပါ: ${aggregate || 'unknown'}`,

        filename: r?.filename,

        cloud: r?.cloud,

      });

    }

    res.status(201).json({

      ok: true,

      message: `☁️ Cloud backup "${r.filename}" ပို့ပြီးပါပြီ`,

      filename: r.filename,

      cloud: r.cloud,

    });

  } catch (e) {

    res.status(400).json({ error: `Cloud backup မအောင်ပါ: ${e.message}` });

  }

});



// ---------------- CLOUD STATUS (read-only aggregate outcome) ----------------

router.get('/cloud-status', async (req, res) => {

  try {

    const backupId = req.query?.backup_id;

    const status = await getCloudBackupStatus({ backupId });

    if (!status) {

      return res.status(404).json({

        error: 'No cloud backup status is available for the requested attempt',

        scope: backupId ? 'backup_id' : 'global_latest',

      });

    }

    res.json({

      scope: backupId ? 'backup_id' : 'global_latest',

      cloud: status,

    });

  } catch (e) {

    res.status(400).json({ error: `Cloud status ရယူ၍ မရပါ: ${e.message}` });

  }

});



// ---------------- CLOUD AUTO BACKUP (extracted: lib/backupCloudOrchestrator.js) ----------------

export { createCloudBackup, rescheduleCloudAutoBackup, startCloudAutoBackup, stopCloudAutoBackupTimers };



// ---------------- LIST ----------------

router.get('/', async (req, res) => {

  const rows = await query(

    `SELECT b.*, u.full_name AS creator_name FROM backups b LEFT JOIN users u ON u.id=b.created_by ORDER BY b.created_at DESC LIMIT 200`);

  res.json({ items: rows.rows });

});



// ---------------- DOWNLOAD ----------------

router.get('/:id/download', async (req, res) => {

  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);

  if (!row) return res.status(404).json({ error: 'Backup not found' });

  const filePath = path.join(BACKUP_DIR, row.filename);

  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Backup file missing' });

  res.download(filePath);

});



// ---------------- DELETE ----------------

router.delete('/:id', async (req, res) => {

  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);

  if (!row) return res.status(404).json({ error: 'Backup not found' });

  try { fs.unlinkSync(path.join(BACKUP_DIR, row.filename)); } catch {}

  await q1('DELETE FROM backups WHERE id = $1', [row.id]);

  res.json({ ok: true });

});



// ---------------- RESTORE ----------------

// Full backup (ZIP — ဒေတာ + ပုံ/ဖိုင်) အတွက် ပိုကြီးသော ကန့်သတ်ချက် (1GB)

// 🚨 (2026-10-14) memoryStorage → **diskStorage** — 1 GB အထိရှိသော ZIP ကို RAM ထဲ လုံးဝ တင်တော့သည်

// မဟုတ်ပါ (ယခင် ကုဒ်သည် `req.file.buffer` အဖြစ် တစ်ခုလုံး RAM ထဲ ရောက်သဖြင့် backup restore တစ်ကြိမ်

// လုပ်လျှင်ပင် OOM ဖြစ်နိုင်ခဲ့သည်)။ ဖိုင်သည် `umtk-tmp` ထဲ ရောက်ပြီး route ပြီးချင်း ဖျက်သည်။

// `verifyUploadContent` ကို diskStorage အတွက် ပြင်ထားပြီးသား (buffer မရှိလျှင် readHead(path) သုံးသည်)။

const RESTORE_MAX_BYTES = 1024 * 1024 * 1024; // 1 GB (full backup ZIP)

const upload = multer({

  storage: multer.diskStorage({

    destination: (req, file, cb) => {
      try {
        const stageDir = path.join(RESTORE_STAGING_ROOT, `restore-upload-${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`);
        fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
        cb(null, stageDir);
      } catch (e) {
        cb(e);
      }
    },

    filename: (req, file, cb) => cb(null, `restore-upload-${crypto.randomBytes(12).toString('hex')}.up`),

  }),

  limits: { fileSize: RESTORE_MAX_BYTES },

});



/**

 * 🗂️ temp upload ကို response ပိတ်ချိန်တွင် သေချာ ရှင်းသည်။

 *

 * ဘာကြောင့် လိုအပ်လဲ — diskStorage သည် multer ဖတ်နေစဉ်အတွင်းမှာပင် ဖိုင်ကို disk ပေါ် တကယ် ရေးသည်။

 * route handler ကို **မရောက်ဘဲ** (abort / `verifyUploadContent` က ငြင်း / multer limit) သို့မဟုတ်

 * handler က try မဝင်မီ throw လုပ်လျှင် ၎င်း၏ `finally { safeUnlink() }` မ run နိုင်သဖြင့် ဖိုင် ကျန်နိုင်သည်

 * (ယခင် `memoryStorage` ခေတ်တွင် buffer သာ ဖြစ်၍ disk ပေါ် ဘာမှ မကျန်ခဲ့ပါ)။

 * `safeUnlink()` သည် idempotent (မရှိလျှင် မပေါက်) ဖြစ်သဖြင့် ထပ်ဖျက်လျှင်လည်း အန္တရာယ် မရှိပါ။

 */

function cleanupIncomingRestoreUpload(f) {
  if (!f || !f.path) return;
  safeUnlink(f.path);
  const stageDir = path.dirname(path.resolve(f.path));
  const stagingRoot = path.resolve(RESTORE_STAGING_ROOT);
  const rel = path.relative(stagingRoot, stageDir);
  if (rel && !rel.includes(path.sep) && !rel.startsWith('..') && !path.isAbsolute(rel)
      && path.basename(stageDir).startsWith('restore-upload-')
      && isSafeConfiguredPath(stageDir, stagingRoot)) {
    try { if (fs.existsSync(stageDir) && fs.readdirSync(stageDir).length === 0) fs.rmdirSync(stageDir); } catch {}
  }
}

function sweepUploadTempOnClose(req, res, next) {

  res.once('close', () => {

    if (req.__uploadCleaned) return; // route က ကိုယ်တိုင် ရှင်းပြီးသား

    const files = [req.file, ...(Array.isArray(req.files) ? req.files : [])].filter(Boolean);

    for (const f of files) cleanupIncomingRestoreUpload(f);

  });

  next();

}



// 🔐 M-1 — restore သည် `DELETE FROM users` ဖြင့် FK CASCADE အားဖြင့် user_sessions/device_tokens

// အားလုံးပါ ဖျက်ပစ်သည် (ဤဇယားများသည် backup TABLES ထဲတွင် မပါ — ရည်ရွယ်ချက်ရှိသည်:

// ဟောင်းနေသော backup မှ session များ ပြန်ရှင်လာခြင်း မဖြစ်စေရန်)။

// Restore က login အားလုံးကို မဖြုတ်ချသင့်သောကြောင့် — wipe မတိုင်မီ လက်ရှိ sessions/device tokens

// များကို သိမ်း၍ re-insert ပြီးနောက် ပြန်ထည့်သည် (ထို session ၏ user သည် restore ပြီးနောက်

// ရှိနေမှသာ — backup ထဲ မပါသော user ၏ session ကို ကျော်သည်)

const SESSION_COLS = ['user_id', 'token_jti', 'user_agent', 'ip', 'last_seen'];

const DEVICE_COLS = ['user_id', 'token_hash', 'user_agent', 'ip', 'created_at', 'expires_at'];



async function loadAllowedRestoreColumns(client) {

  // Trusted database metadata only. Table names come from the fixed TABLES list.

  const result = await client.query(

    `SELECT table_name, column_name

     FROM information_schema.columns

     WHERE table_schema = 'public'

       AND table_name = ANY($1::text[])

       AND COALESCE(is_generated, 'NEVER') <> 'ALWAYS'

       AND COALESCE(is_identity, 'NO') <> 'YES'`,

    [TABLES]

  );

  const allowed = new Map(TABLES.map((t) => [t, new Set()]));

  for (const row of result.rows) {

    allowed.get(row.table_name)?.add(row.column_name);

  }

  for (const t of TABLES) {

    if (!allowed.get(t)?.size) {

      throw invalidBackupError('Backup restore is not available for this database');

    }

  }

  return allowed;

}



function validateRestoreBackupData(data, allowedColumns) {

  const allowedTables = new Set(TABLES);

  // Package D: every canonical table is a required restore section.

  for (const tableName of TABLES) {

    if (!Object.prototype.hasOwnProperty.call(data, tableName)) {

      throw invalidBackupError('Invalid backup data');

    }

  }

  for (const tableName of Object.keys(data)) {

    if (!allowedTables.has(tableName)) {

      throw invalidBackupError('Invalid backup data');

    }

    const rows = data[tableName];

    if (!Array.isArray(rows)) {

      throw invalidBackupError('Invalid backup data');

    }

    const allowed = allowedColumns.get(tableName) || new Set();

    for (const row of rows) {

      if (row === null || typeof row !== 'object' || Array.isArray(row)) {

        throw invalidBackupError('Invalid backup data');

      }

      for (const columnName of Object.keys(row)) {

        if (!allowed.has(columnName)) {

          throw invalidBackupError('Invalid backup data');

        }

      }

    }

  }

}



// restore core — upload (ဖိုင်ရွေး) နှင့် by-id (စာရင်းထဲက ဖိုင်တိုက်ရိုက်) နှစ်မျိုးလုံး သုံးသည်

function normalizeRestoreAttempt(value) {

  if (value == null) return { id: null, kind: 'restore', backupId: null };

  if (typeof value === 'string') return { id: value, kind: 'restore', backupId: null };

  if (typeof value === 'object') {

    const id = value.restoreAttemptId || value.attemptId || value.attempt_id || value.id || null;

    return {

      id: (typeof id === 'string' && id) ? id : null,

      kind: value.restoreKind || value.kind || value.restore_kind || 'restore',

      backupId: value.backupId ?? value.backup_id ?? null,

    };

  }

  return { id: null, kind: 'restore', backupId: null };

}



export async function performRestore(backup, restoreAttempt = null) {

  const attempt = normalizeRestoreAttempt(restoreAttempt);

  if (!backup || typeof backup !== 'object' || Array.isArray(backup)

      || !backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)

      || backup.app !== 're-app') {

    throw invalidBackupError('Not a valid backup from this system');

  }

  verifyBackupIntegrity(backup);



  const client = await pool.connect();

  let commitAttempted = false;

  try {

    // Package A: validate every backup table/column against trusted DB metadata

    // before reading sessions or performing any destructive operation.

    const allowedColumns = await loadAllowedRestoreColumns(client);

    validateRestoreBackupData(backup.data, allowedColumns);



    // 🔐 M-1 — wipe မတိုင်မီ လက်ရှိ sessions + remember-device tokens ကို သိမ်းထားသည်

    const keptSessions = (await client.query(

      `SELECT ${SESSION_COLS.map(quoteSqlIdentifier).join(', ')} FROM ${quoteSqlIdentifier('user_sessions')} /* arch:full-scan */`

    )).rows;

    const keptDevices = (await client.query(

      `SELECT ${DEVICE_COLS.map(quoteSqlIdentifier).join(', ')} FROM ${quoteSqlIdentifier('device_tokens')} /* arch:full-scan */`

    )).rows;

    // JSONB/json ကော်လံများ — plain-string တန်ဖိုးများကို JSON အနေနှင့် ပြန်ထည့်ရန်

    // (property_history.old_value/new_value ကဲ့သို့ စာသားတန်ဖိုးများ — "invalid input syntax for type json" မဖြစ်စေရန်)

    const jsonCols = {};

    try {

      const jc = await client.query(

        `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('json','jsonb')`

      );

      for (const r of jc.rows) (jsonCols[r.table_name] = jsonCols[r.table_name] || []).push(r.column_name);

    } catch { /* information_schema ရနိုင်မှသာ — မရပါက JSONB ကော်လံ မပါ (မဖြစ်နိုင်သော်လည်း) */ }

    const toDbValue = (t, c, v) => {

      // JSONB/json ကော်လံမှ ပြန်ရလာသော JS string သည် မူလက JSON string ဖြစ်သည်

      // (JSONB က string တန်ဖိုးများကို unquote လုပ်ပြန်သည်) — ပြန်ထည့်ရန် re-stringify

      if (v === null || v === undefined) return v;

      if (jsonCols[t]?.includes(c) && typeof v === 'string') return JSON.stringify(v);

      return v;

    };

    await client.query('BEGIN');

    // wipe in dependency order — TRUNCATE ... CASCADE မသုံးပါ (CASCADE သည် TABLES ထဲမပါသော FK-table

    // များကိုပါ ဖျက်ပစ်နိုင်သည် — restore ပြီးနောက် ရည်ရွယ်ထားသော ဒေတာများ ပျောက်မသွားစေရန်

    // DELETE FROM (children → parents) အသုံးပြုသည် — backups ကို TABLES ၏ နောက်ဆုံးတွင် ထားသောကြောင့်

    // wipe စဉ် users မဖျက်မီ အရင်ဖျက်ခံရသည် — sequence များကို အောက်တွင် ပြန်ညှိသည်)

    for (const t of [...TABLES].reverse()) {

      await client.query(`DELETE FROM ${quoteSqlIdentifier(t)}`);

    }

    for (const t of TABLES) {

      const rows = backup.data[t] || [];

      for (const row of rows) {

        const cols = Object.keys(row);

        if (!cols.length) continue;

        const vals = cols.map((c) => toDbValue(t, c, row[c]));

        const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');

        await client.query(

          `INSERT INTO ${quoteSqlIdentifier(t)} (${cols.map(quoteSqlIdentifier).join(', ')}) VALUES (${placeholders})`,

          vals

        );

      }

    }

    // Durable restore-attempt marker. Written in the SAME transaction as the

    // restored data. A committed row proves that this specific attempt committed.

    // No committed row after a failed authoritative query is evidence that this

    // attempt did not commit. The marker table is excluded from TABLES so a

    // restore cannot delete or overwrite its own recovery evidence.

    if (attempt.id) {

      await client.query(

        `INSERT INTO "restore_attempt_markers" ("attempt_id", "restore_kind", "backup_id", "outcome")

         VALUES ($1, $2, $3, 'committed')`,

        [attempt.id, attempt.kind, attempt.backupId]

      );

    }

    // sequence များ ပြန်ညှိ — restore ပြီးနောက် အသစ်ထည့်တိုင်း duplicate key (id) မဖြစ်စေရန်

    // ⚠️ ၂ ဆင့် ကာကွယ်ထားသည်:

    //   1) id ကော်လံရှိမှသာ စစ်သည် — settings (key PRIMARY KEY) ကဲ့သို့ id မရှိသော ဇယားမှာ

    //      pg_get_serial_sequence က error ဖြစ်၍ PostgreSQL က transaction တစ်ခုလုံး abort လုပ်သည်

    //      (JS try/catch က transaction ကို ပြန်မကောင်းစေဘဲ COMMIT → ROLLBACK silent-fail ဖြစ်ခဲ့သည်)

    //   2) SAVEPOINT ဖြင့် တစ်ခုချင်း ခွဲထား — မမျှော်လင့်သော error ဖြစ်ပါက ထို table ကိုသာ ကျော်သည်

    for (const t of TABLES) {

      try {

        const hasId = await client.query(

          `SELECT COUNT(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='id'`,

          [t]

        );

        if (!hasId.rows[0]?.n) continue; // id column မရှိသော ဇယား — ကျော်သည်

        const s = await client.query(`SELECT pg_get_serial_sequence($1, 'id') AS seq LIMIT 1`, [t]);

        const seq = s.rows[0]?.seq;

        if (!seq) continue;

        await client.query('SAVEPOINT seq_reset');

        try {

          await client.query(

            `SELECT setval($1, COALESCE((SELECT MAX(id) FROM ${quoteSqlIdentifier(t)}), 1), (SELECT MAX(id) FROM ${quoteSqlIdentifier(t)}) IS NOT NULL) LIMIT 1`,

            [seq]

          );

          await client.query('RELEASE SAVEPOINT seq_reset');

        } catch {

          await client.query('ROLLBACK TO SAVEPOINT seq_reset').catch(() => {});

        }

      } catch { /* မမျှော်လင့်သော error — ထို ဇယားကိုသာ ကျော်သည် */ }

    }

    // 🔐 M-1 — wipe မတိုင်မီ သိမ်းထားသော လက်ရှိ sessions + remember-device tokens ပြန်ထည့်

    // (user သည် restore ပြီးနောက် ရှိနေမှသာ — backup ထဲ မပါသော user ၏ row ကို ကျော်)

    const restoredUserIds = new Set((await client.query('SELECT id FROM users /* arch:full-scan */')).rows.map((r) => r.id));

    for (const s of keptSessions) {

      if (!restoredUserIds.has(s.user_id)) continue;

      await client.query(

        `INSERT INTO ${quoteSqlIdentifier('user_sessions')} (${SESSION_COLS.map(quoteSqlIdentifier).join(', ')})

         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (${quoteSqlIdentifier('token_jti')}) DO NOTHING`,

        [s.user_id, s.token_jti, s.user_agent || '', s.ip || '', s.last_seen]

      );

    }

    for (const d of keptDevices) {

      if (!restoredUserIds.has(d.user_id)) continue;

      await client.query(

        `INSERT INTO ${quoteSqlIdentifier('device_tokens')} (${DEVICE_COLS.map(quoteSqlIdentifier).join(', ')})

         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (${quoteSqlIdentifier('token_hash')}) DO NOTHING`,

        [d.user_id, d.token_hash, d.user_agent || '', d.ip || '', d.created_at, d.expires_at]

      );

    }

    commitAttempted = true;

    await client.query('COMMIT');

  } catch (e) {

    let rollbackError = null;

    try { await client.query('ROLLBACK'); } catch (rbErr) {

      rollbackError = rbErr;

      console.error('[backup restore] rollback failed:', rbErr?.message || rbErr);

    }

    console.error('[backup restore] failed:', e?.message || e);

    const err = new Error('Restore failed');

    err.status = 400;

    err.cause = e;

    err.commitOutcome = (commitAttempted || rollbackError) ? 'unknown' : 'rolled-back';

    if (attempt.id) err.restoreAttemptId = attempt.id;

    if (rollbackError) err.rollbackError = rollbackError;

    throw err;

  } finally {

    client.release();

  }

}



// ---------------- PACKAGE D — RESTORE CONFIRMATION / REPLAY PROTECTION ----------------

const RESTORE_CONFIRMATION_PHRASE = 'RESTORE';

const RESTORE_CONFIRMATION_TTL_MS = 5 * 60 * 1000;

// Process-local Map is no longer authoritative. Confirmations are persisted in
// PostgreSQL (restore_confirmations) so multiple instances share state.
// Process-local timers may be used only as optional cleanup optimizations.

function pruneRestoreConfirmations() {
  // Best-effort conservative cleanup; live references and journals are retained.
  pruneExpiredRestoreConfirmations().catch(() => {});
}



function getConfirmationToken(body) {

  if (!body || typeof body !== 'object') return '';

  return String(body.confirmationToken || body.restoreToken || body.confirm_token || body.token || '').trim();

}



function getConfirmationText(body) {

  if (!body || typeof body !== 'object') return '';

  return String(body.confirmationText ?? body.confirm ?? body.confirmation ?? body.typedConfirmation ?? body.confirmText ?? '').trim();

}



function buildRestoreExecutor(plan) {
  if (!plan) return async () => { throw invalidBackupError('Invalid restore confirmation'); };
  if (plan.restoreKind === 'by-id') {
    return async (lock) => executeByIdRestorePlan(plan, lock);
  }
  return async (lock) => executeUploadRestorePlan(plan, lock);
}

async function issueRestoreConfirmation(record) {
  pruneRestoreConfirmations();
  const tokenResult = await issueRestoreConfirmationDb({
    userId: record.userId,
    restoreKind: record.kind || record.restoreKind || 'upload',
    backupId: record.backupId ?? null,
    stagedPath: record.stagedPath ?? null,
    stagingDir: record.stagingDir,
    replacedDir: record.replacedDir ?? null,
    originalName: record.originalName ?? null,
    stagedFiles: record.stagedFiles ?? [],
    ttlMs: RESTORE_CONFIRMATION_TTL_MS,
  });
  const plan = await getValidRestoreConfirmationDb(tokenResult.confirmationToken, record.userId, {});
  return {
    confirmationToken: tokenResult.confirmationToken,
    expiresAt: tokenResult.expiresAt,
    requiredConfirmation: RESTORE_CONFIRMATION_PHRASE,
    execute: buildRestoreExecutor(plan),
  };
}

async function getValidRestoreConfirmation(token, userId, expected = {}) {
  const plan = await getValidRestoreConfirmationDb(token, userId, expected || {});
  return { ...plan, execute: buildRestoreExecutor(plan) };
}

async function consumeRestoreConfirmation(token, userId, expected = {}) {
  const plan = await consumeRestoreConfirmationDb(token, userId, expected || {});
  return { ...plan, execute: buildRestoreExecutor(plan) };
}



// Run a destructive restore under a cross-process PostgreSQL advisory lock.

// The lock is session-level and database-scoped. It serializes restores only;

// it does NOT guarantee database/filesystem atomicity.

async function runRestoreWithLock(work) {

  const lock = await acquireRestoreLock();

  try {

    return await work(lock);

  } finally {

    await lock.release();

  }

}



function isZipBackupFile(filePath) {

  try {

    const head = readHeadBytes(filePath, 4);

    return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;

  } catch {

    return false;

  }

}



async function validateRestoreBackupObject(backup, client) {

  if (!backup || typeof backup !== 'object' || Array.isArray(backup)

      || !backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)

      || backup.app !== 're-app') {

    throw invalidBackupError('Not a valid backup from this system');

  }

  verifyBackupIntegrity(backup);

  const allowedColumns = await loadAllowedRestoreColumns(client);

  validateRestoreBackupData(backup.data, allowedColumns);

  return allowedColumns;

}



async function readBackupFromUploadPath(filePath) {

  if (isZipBackupFile(filePath)) {

    let ext = null;

    try { ext = await extractFullZipBackup(filePath, ''); } catch { ext = null; }

    if (!ext?.backup) {

      try { ext = await extractFullZipBackup(filePath, await getZipPassword()); } catch { ext = null; }

    }

    if (!ext?.backup) {

      throw invalidBackupError('ZIP ဖွင့်၍မရပါ — backup.json မတွေ့ပါ (သို့) စကားဝှက် မှားနေပါသည်');

    }

    let backup;

    try { backup = JSON.parse(ext.backup); } catch {

      throw invalidBackupError('Invalid backup file');

    }

    return { backup, isZip: true, password: ext.password };

  }

  let backup;

  try {

    backup = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  } catch {

    throw invalidBackupError('Invalid backup file');

  }

  return { backup, isZip: false, password: '' };

}



async function prepareUploadRestore(req) {

  const upPath = req.file.path;

  let stageDir = null;

  let replacedDir = null;

  const stagingRoot = path.resolve(RESTORE_STAGING_ROOT);

  try {

    assertSharedRestoreStorageConfigured();
    assertRestoreRootsSafe();
    const resolvedStage = path.dirname(path.resolve(upPath));
    const stageRel = path.relative(stagingRoot, resolvedStage);
    if (!isSafeConfiguredPath(upPath, stagingRoot)
        || !stageRel || stageRel.includes(path.sep) || stageRel.startsWith('..') || path.isAbsolute(stageRel)
        || !path.basename(resolvedStage).startsWith('restore-upload-')) {
      const err = new Error('Restore upload path is not safe');
      err.status = 400;
      throw err;
    }
    stageDir = resolvedStage;
    const parsed = await readBackupFromUploadPath(upPath);

    const client = await pool.connect();

    try {

      await validateRestoreBackupObject(parsed.backup, client);

    } finally {

      client.release();

    }



    // The per-upload staging directory already exists under the shared

    // RESTORE_STAGING_ROOT. Archive extraction writes under it before any

    // database or live-filesystem change. JSON-only restores use the same

    // journal format even though they have no staged media files.

    let stagedFiles = [];

    if (parsed.isZip) {

      stagedFiles = await stageFullZipUploads(upPath, parsed.password, stageDir, upPath);

    }



    req.__uploadCleaned = true; // Keep the staged upload file until confirmation or expiry.

    const confirmation = await issueRestoreConfirmation({

      userId: req.user.id,

      kind: 'upload',

      stagedPath: upPath,

      stagingDir: stageDir,

      replacedDir: replacedDir,

      originalName: req.file.originalname,

      stagedFiles: stagedFiles,

    });

    return confirmation;

  } catch (e) {

    if (stageDir && isSafeConfiguredPath(stageDir, path.resolve(RESTORE_STAGING_ROOT))) safeRm(stageDir);

    if (replacedDir && isSafeConfiguredPath(replacedDir, path.resolve(RESTORE_REPLACED_ROOT))) safeRm(replacedDir);

    if (upPath && isSafeConfiguredPath(upPath, stagingRoot)) safeUnlink(upPath);

    throw e;

  }

}



async function prepareByIdRestore(req, row) {

  assertRestoreRootsSafe();

  const filename = String(row?.filename || '');

  if (!filename || filename.includes('\0') || filename.includes('/') || filename.includes('\\') || path.isAbsolute(filename) || path.win32.isAbsolute(filename) || path.basename(filename) !== filename) {

    const err = new Error('Backup filename is not safe');

    err.status = 400;

    throw err;

  }

  const filePath = path.join(BACKUP_DIR, filename);

  if (!isSafeConfiguredPath(filePath, path.resolve(BACKUP_DIR))) {

    const err = new Error('Backup file path is not safe');

    err.status = 400;

    throw err;

  }

  if (!fs.existsSync(filePath)) {

    const err = new Error('Backup file missing');

    err.status = 404;

    throw err;

  }

  let backup;

  try {

    backup = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  } catch {

    throw invalidBackupError('Invalid backup file');

  }

  const client = await pool.connect();

  try {

    await validateRestoreBackupObject(backup, client);

  } finally {

    client.release();

  }

  const byIdStageDir = path.join(RESTORE_STAGING_ROOT, `restore-byid-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`);

  fs.mkdirSync(byIdStageDir, { recursive: true, mode: 0o700 });

  return await issueRestoreConfirmation({

    userId: req.user.id,

    kind: 'by-id',

    backupId: row.id,

    stagingDir: byIdStageDir,

    originalName: row.filename,

    stagedFiles: [],

  });

}

async function executeByIdRestorePlan(plan, lock) {
  const rowId = plan.backupId;
  const filename = plan.originalName;
  if (!rowId || !filename) throw invalidBackupError('Invalid restore confirmation');
  validateRestorePlanPaths(plan);
  const filePath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filePath)) {
    const err = new Error('Backup file missing');
    err.status = 404;
    throw err;
  }
  if (lock && !(await lock.probe())) {
    const err = new Error('Restore lock connection is not healthy before restore');
    err.status = 503;
    throw err;
  }
  const fresh = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const restoreAttemptId = crypto.randomUUID();
  const byIdStageDir = plan.stagingDir || path.join(RESTORE_STAGING_ROOT, restoreAttemptId);
  fs.mkdirSync(byIdStageDir, { recursive: true, mode: 0o700 });
    const byIdJournal = {

    status: 'staged',

    databaseOutcome: 'unknown',

    createdAt: new Date().toISOString(),

    restoreAttemptId,

    attemptId: restoreAttemptId,

    restoreKind: 'by-id',

    backupId: rowId,

    promoted: [],

  };
  try { writeRestoreJournal(byIdStageDir, byIdJournal); }
  catch (journalError) { console.error('[backup-restore] by-id restore attempt journal write failed:', { attemptId: restoreAttemptId, backupId: rowId, error: journalError?.message || String(journalError) }); }
  try {
        await performRestore(fresh, { restoreAttemptId, restoreKind: 'by-id', backupId: rowId });

    byIdJournal.databaseOutcome = 'committed';

    byIdJournal.dbCommittedAt = new Date().toISOString();

  } catch (restoreError) {

    if (restoreError?.commitOutcome === 'unknown') {

      byIdJournal.status = 'commit-outcome-unknown';

      byIdJournal.databaseOutcome = 'unknown';

      byIdJournal.restoreAttemptId = restoreAttemptId;
      byIdJournal.attemptId = restoreAttemptId;
      byIdJournal.recovery = {
        dbMayBeRestored: true,
        filesystemPromotionStarted: false,
        action: 'Database commit outcome is unknown. Do not retry automatically. Reconcile using the durable restore attempt marker and inspect preserved artifacts.',
      };
      try { writeRestoreJournal(byIdStageDir, byIdJournal); }
      catch (journalError) { console.error('[backup-restore] by-id unknown-outcome journal write failed:', { attemptId: restoreAttemptId, backupId: rowId, error: journalError?.message || String(journalError) }); }
      const err = new Error('Database restore commit outcome is unknown. Operator verification and durable marker reconciliation are required.');
      err.status = 503;
      err.cause = restoreError;
      err.restoreAttemptId = restoreAttemptId;
      err.commitOutcome = 'unknown';
      throw err;
    }
        byIdJournal.status = 'failed';

    byIdJournal.databaseOutcome = (restoreError?.commitOutcome === 'rolled-back') ? 'rolled-back' : 'unknown';

    byIdJournal.error = restoreError?.message || String(restoreError);
    try { writeRestoreJournal(byIdStageDir, byIdJournal); }
    catch (journalError) { console.error('[backup-restore] by-id failed-outcome journal write failed:', { attemptId: restoreAttemptId, backupId: rowId, error: journalError?.message || String(journalError) }); }
    throw restoreError;
  }
  if (lock && !(await lock.probe())) {
    byIdJournal.status = 'commit-outcome-unknown';
    byIdJournal.recovery = {
      dbMayBeRestored: true,
      filesystemPromotionStarted: false,
      action: 'Database commit outcome is unknown. Do not retry automatically. Reconcile using the durable restore attempt marker and inspect preserved artifacts.',
    };
    try { writeRestoreJournal(byIdStageDir, byIdJournal); }
    catch (journalError) { console.error('[backup-restore] by-id lock-lost journal write failed:', { attemptId: restoreAttemptId, backupId: rowId, error: journalError?.message || String(journalError) }); }
    const err = new Error('Restore lock connection was lost after database restore. The database transaction may already be committed; no filesystem promotion occurs for by-ID restore. Operator verification is required.');
    err.status = 503;
    err.restoreAttemptId = restoreAttemptId;
    err.commitOutcome = 'unknown';
    throw err;
  }
  byIdJournal.status = 'completed';
  byIdJournal.completedAt = new Date().toISOString();
  try { writeRestoreJournal(byIdStageDir, byIdJournal); }
  catch (journalError) { console.error('[backup-restore] by-id completed journal write failed:', { attemptId: restoreAttemptId, backupId: rowId, error: journalError?.message || String(journalError) }); }
  return { restoredFiles: 0, full: false };
}

async function confirmRestoreToken(req, token, confirmationText, expected = {}) {

  const userId = req.user.id;

  if (confirmationText !== RESTORE_CONFIRMATION_PHRASE) {

    throw invalidBackupError('Typed confirmation does not match');

  }

  const record = await consumeRestoreConfirmation(token, userId, expected);

  try {

        const result = await runRestoreWithLock((lock) => record.execute(lock));

    // cleanup staging/replaced dirs if not failed

    const journal = record.stagingDir ? readRestoreJournal(record.stagingDir) : null;

    const keepRecoveryArtifacts = journal && String(journal.status || '').startsWith('failed');

    if (!keepRecoveryArtifacts) {

      if (record.stagingDir) cleanupRestoreArtifacts(record.stagingDir, record.replacedDir);

    }

    return result;

  } catch (e) {

    // Failed or ambiguous restores retain the staging directory (including the

    // uploaded input) for operator reconciliation and recovery inspection.

    throw e;

  }

}





// Restore #1 — ဖိုင်ရွေးတင်ခြင်း (JSON backup သို့မဟုတ် full ZIP backup — ဒေတာ + ပုံ/ဖိုင်ပြန်ထည့်)

// Package D: a restore no longer runs immediately. The first request validates the

// backup and returns a short-lived confirmation token; the destructive restore runs

// only after the administrator sends that token plus the typed word "RESTORE".

router.post('/restore', sweepUploadTempOnClose, upload.single('file'), verifyUploadContent, async (req, res) => {

  const token = getConfirmationToken(req.body || {});

  if (!token && !req.file) return res.status(400).json({ error: 'Backup file is required' });

  if (!token) {

    try {

      const confirmation = await prepareUploadRestore(req);

      return res.status(409).json({

        error: 'Restore confirmation required',

        message: 'Review the backup, then repeat this request with confirmationToken and confirmationText "RESTORE".',

        ...confirmation,

      });

    } catch (e) {

      if (e.message?.includes('Unexpected token') || e instanceof SyntaxError) {

        return res.status(400).json({ error: 'Invalid backup file (must be JSON/ZIP exported from this system)' });

      }

      return res.status(e.status || 400).json({ error: e.message });

    }

  }

  try {

    const result = await confirmRestoreToken(req, token, getConfirmationText(req.body || {}), { restoreKind: 'upload', backupId: null });

    await logActivity(req.user, 'restore_backup', 'backup', null, { file: req.file?.originalname || null, full: result.full, media_files: result.restoredFiles });

    return res.json({ ok: true, message: result.full

      ? `✅ Full backup ပြန်သွင်းပြီးပါပြီ — ဒေတာများ + ဖိုင် ${result.restoredFiles} ခု (ပုံ/ဗီဒီယို/စာရွက်)`

      : 'Backup restored successfully' });

  } catch (e) {
    return res.status(e.status || 400).json({

      error: e.message,

      ...(e.restoreAttemptId ? { restoreAttemptId: e.restoreAttemptId } : {}),

      ...(e.commitOutcome ? { commitOutcome: e.commitOutcome } : {}),

    });

  }

});



router.post('/restore/prepare', sweepUploadTempOnClose, upload.single('file'), verifyUploadContent, async (req, res) => {

  if (!req.file) return res.status(400).json({ error: 'Backup file is required' });

  try {

    const confirmation = await prepareUploadRestore(req);

    return res.status(202).json({ ok: true, message: 'Restore prepared; confirmation required before destructive restore.', ...confirmation });

  } catch (e) {

    if (e.message?.includes('Unexpected token') || e instanceof SyntaxError) {

      return res.status(400).json({ error: 'Invalid backup file (must be JSON/ZIP exported from this system)' });

    }

    return res.status(e.status || 400).json({ error: e.message });

  }

});



router.post('/restore/confirm', async (req, res) => {

  const token = getConfirmationToken(req.body || {});

  if (!token) return res.status(400).json({ error: 'Restore confirmation token is required' });

  try {

    const result = await confirmRestoreToken(req, token, getConfirmationText(req.body || {}), { restoreKind: 'upload', backupId: null });

    await logActivity(req.user, 'restore_backup', 'backup', null, { full: result.full, media_files: result.restoredFiles, confirmed: true });

    return res.json({ ok: true, message: result.full

      ? `✅ Full backup ပြန်သွင်းပြီးပါပြီ — ဒေတာများ + ဖိုင် ${result.restoredFiles} ခု (ပုံ/ဗီဒီယို/စာရွက်)`

      : 'Backup restored successfully' });

  } catch (e) {

    return res.status(e.status || 400).json({ error: e.message });

  }

});



// Restore #2 — စာရင်းထဲက backup ကို ဖိုင်ရွေးစရာမလိုဘဲ တိုက်ရိုက် ပြန်သွင်းခြင်း

// Package D: same two-step confirmation as upload restore.

router.post('/:id/restore', async (req, res) => {

  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);

  if (!row) return res.status(404).json({ error: 'Backup not found' });

  const token = getConfirmationToken(req.body || {});

  if (!token) {

    try {

      const confirmation = await prepareByIdRestore(req, row);

      return res.status(409).json({

        error: 'Restore confirmation required',

        message: 'Review the backup, then repeat this request with confirmationToken and confirmationText "RESTORE".',

        ...confirmation,

      });

    } catch (e) {

      return res.status(e.status || 400).json({ error: e.message });

    }

  }

  try {

    const result =     await confirmRestoreToken(req, token, getConfirmationText(req.body || {}), { restoreKind: 'by-id', backupId: row.id });
    await logActivity(req.user, 'restore_backup', 'backup', row.id, { file: row.filename, confirmed: true });
    return res.json({ ok: true, message: `Backup "${row.filename}" ပြန်လည်သွင်းပြီးပါပြီ` });
  } catch (e) {
    return res.status(e.status || 400).json({
      error: e.message,
      ...(e.restoreAttemptId ? { restoreAttemptId: e.restoreAttemptId } : {}),
      ...(e.commitOutcome ? { commitOutcome: e.commitOutcome } : {}),
    });
  }
});



router.post('/:id/restore/prepare', async (req, res) => {

  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);

  if (!row) return res.status(404).json({ error: 'Backup not found' });

  try {

    const confirmation = await prepareByIdRestore(req, row);

    return res.status(202).json({ ok: true, message: 'Restore prepared; confirmation required before destructive restore.', ...confirmation });

  } catch (e) {

    return res.status(e.status || 400).json({ error: e.message });

  }

});



router.post('/:id/restore/confirm', async (req, res) => {

  const row = await q1('SELECT * FROM backups WHERE id = $1', [parseInt(req.params.id, 10)]);

  if (!row) return res.status(404).json({ error: 'Backup not found' });

  const token = getConfirmationToken(req.body || {});

  if (!token) return res.status(400).json({ error: 'Restore confirmation token is required' });

  try {

        await confirmRestoreToken(req, token, getConfirmationText(req.body || {}), { restoreKind: 'by-id', backupId: row.id });
    await logActivity(req.user, 'restore_backup', 'backup', row.id, { file: row.filename, confirmed: true });
    return res.json({ ok: true, message: `Backup "${row.filename}" ပြန်လည်သွင်းပြီးပါပြီ` });
  } catch (e) {
    return res.status(e.status || 400).json({
      error: e.message,
      ...(e.restoreAttemptId ? { restoreAttemptId: e.restoreAttemptId } : {}),
      ...(e.commitOutcome ? { commitOutcome: e.commitOutcome } : {}),
    });
  }
});



// Package 5 — operator-facing read-only recovery status. Router-level auth/permission

// middleware already protects this route.

function recoveryDatabaseOutcome(finding) {
  const value = finding && typeof finding.databaseOutcome === 'string' ? finding.databaseOutcome : '';
  return ['committed', 'rolled-back', 'unknown'].includes(value) ? value : 'unknown';
}

function recoveryFilesystemOutcome(finding) {
  const value = finding && typeof finding.filesystemOutcome === 'string' ? finding.filesystemOutcome : '';
  const known = [
    'not-started',
    'completed',
    'promotion-failed-media-restored',
    'promotion-failed-media-rollback-incomplete',
    'promotion-failed-media-rollback-unknown',
    'promotion-in-progress-or-interrupted',
    'unknown',
  ];
  return known.includes(value) ? value : 'unknown';
}

function operatorReconciliationRequiredFor(databaseOutcome, filesystemOutcome) {
  return !(
    (databaseOutcome === 'committed' && filesystemOutcome === 'completed')
    || (databaseOutcome === 'rolled-back' && filesystemOutcome === 'not-started')
  );
}

function recoveryGuidance({ databaseOutcome, filesystemOutcome }) {
  if (databaseOutcome === 'committed') {
    if (filesystemOutcome === 'promotion-failed-media-restored') {
      return 'Database restore committed, but media promotion failed and original media files were restored. Do not repeat the database restore automatically. Inspect preserved staging and replaced artifacts and determine whether media promotion needs operator action. Preserve evidence until reconciliation is complete.';
    }
    if (filesystemOutcome === 'promotion-failed-media-rollback-incomplete') {
      return 'Database restore committed, but media promotion failed and filesystem rollback is incomplete. Do not repeat the database restore automatically. Inspect the journal, live upload files, and preserved staging and replaced artifacts before manual recovery. Preserve evidence until reconciliation is complete.';
    }
    if (filesystemOutcome === 'promotion-failed-media-rollback-unknown') {
      return 'Database restore committed, but media promotion failed and the filesystem rollback result is not recorded. Do not repeat the database restore automatically. Inspect preserved staging and replaced artifacts and live upload files before manual recovery. Preserve evidence until reconciliation is complete.';
    }
    if (filesystemOutcome === 'promotion-in-progress-or-interrupted') {
      return 'Database restore committed, but filesystem promotion was interrupted or is in progress. Do not repeat the database restore automatically. Inspect preserved staging and replaced artifacts and live upload files before manual recovery. Preserve evidence until reconciliation is complete.';
    }
    if (filesystemOutcome === 'not-started') {
      return 'Database restore committed, but filesystem promotion did not start. Do not repeat the database restore automatically. Inspect preserved staging and replaced artifacts and promote staged files only after verification. Preserve evidence until reconciliation is complete.';
    }
    if (filesystemOutcome === 'completed') {
      return 'Restore completed. Inspect retained recovery artifacts before cleanup.';
    }
  }
  if (databaseOutcome === 'rolled-back') {
    return 'Database transaction rolled back; filesystem promotion did not start. Inspect preserved artifacts before cleanup or retry.';
  }
  return 'Database commit outcome is unknown. Do not retry automatically. Reconcile using the durable restore attempt marker, then inspect preserved artifacts.';
}

function recoveryResponse(findings) {
  return findings.map((f) => {
    const databaseOutcome = recoveryDatabaseOutcome(f);
    const filesystemOutcome = recoveryFilesystemOutcome(f);
    const originalMediaRestored = typeof f.originalMediaRestored === 'boolean' ? f.originalMediaRestored : null;
    const stagingArtifactsRetained = f.stagingArtifactsRetained === true;
    const replacedArtifactsRetained = f.replacedArtifactsRetained === true;
    const operatorReconciliationRequired = operatorReconciliationRequiredFor(databaseOutcome, filesystemOutcome);
    return {
      recoveryId: f.recoveryId,
      state: f.state,
      createdAt: f.createdAt,
      promotedCount: f.promotedCount,
      rollbackErrorCount: f.rollbackErrorCount,
      lockLost: f.lockLost,
      legacy: f.legacy,
      restoreAttemptId: f.restoreAttemptId || null,
      restoreType: f.restoreType || null,
      backupId: (f.backupId != null) ? f.backupId : null,
      databaseOutcome,
      databaseCommittedAt: typeof f.databaseCommittedAt === 'string' ? f.databaseCommittedAt : null,
      filesystemOutcome,
      originalMediaRestored,
      stagingArtifactsRetained,
      replacedArtifactsRetained,
      reconciliationStatus: operatorReconciliationRequired ? 'pending' : 'not-applicable',
      operatorReconciliationRequired,
      guidance: recoveryGuidance({ databaseOutcome, filesystemOutcome }),
    };
  });
}



function scanResponse(scan) {

  return {

    source: scan.source,

    scannedAt: scan.scannedAt,

    status: scan.status,

    ...(scan.status === 'failed' && scan.error ? { error: scan.error } : {}),

  };

}



router.get('/restore-recovery', (_req, res) => {

  const findings = getLastRestoreRecoveryFindings();

  const scan = getLastRestoreRecoveryScan();

  res.json({

    recoveries: recoveryResponse(findings),

    scan: scanResponse(scan),

  });

});



// Explicit read-only rescan. It never accepts caller-supplied paths or roots.

router.post('/restore-recovery/rescan', (_req, res) => {

  try {

    const findings = inspectRestoreRecovery({ source: 'rescan' });

    const scan = getLastRestoreRecoveryScan();

    if (scan.status !== 'success') {

      return res.status(500).json({

        error: 'Restore recovery rescan failed',

        scan: scanResponse(scan),

      });

    }

    return res.json({

      recoveries: recoveryResponse(findings),

      scan: scanResponse(scan),

    });

  } catch (e) {

    const scan = getLastRestoreRecoveryScan();

    return res.status(500).json({

      error: e?.message || 'Restore recovery rescan failed',

      scan: scanResponse(scan.status === 'not-run' ? { source: 'rescan', scannedAt: new Date().toISOString(), status: 'failed', error: e?.message || e } : scan),

    });

  }

});



// Read-only reconciliation of a single durable restore attempt. Inherited auth + backup.manage from router middleware.

router.get('/restore-attempt/:attemptId', async (req, res) => {

  const attemptId = String(req.params.attemptId || '').trim();

  if (!attemptId) return res.status(400).json({ error: 'Restore attempt ID is required' });

  try {

    const result = await reconcileRestoreCommitOutcome(attemptId);

    // Sanitize marker to safe operational fields only.

    const marker = result.marker ? {

      attemptId: result.marker.attempt_id,

      restoreKind: result.marker.restore_kind,

      backupId: result.marker.backup_id,

      createdAt: result.marker.created_at,

      committedAt: result.marker.committed_at,

      outcome: result.marker.outcome,

    } : null;

    return res.json({

      attemptId: result.attemptId,

      outcome: result.outcome,

      committed: result.committed,

      marker,

      ...(result.reason ? { reason: result.reason } : {}),

      ...(result.error ? { error: result.error } : {}),

    });

  } catch (e) {

    return res.status(500).json({ error: e?.message || 'Restore attempt reconciliation failed' });

  }

});



router.post('/restore-recovery/reconcile', async (req, res) => {

  const attemptId = String((req.body && (req.body.attemptId || req.body.attempt_id || req.body.id)) || '').trim();

  if (!attemptId) return res.status(400).json({ error: 'Restore attempt ID is required' });

  try {

    const result = await reconcileRestoreCommitOutcome(attemptId);

    const marker = result.marker ? {

      attemptId: result.marker.attempt_id,

      restoreKind: result.marker.restore_kind,

      backupId: result.marker.backup_id,

      createdAt: result.marker.created_at,

      committedAt: result.marker.committed_at,

      outcome: result.marker.outcome,

    } : null;

    return res.json({

      attemptId: result.attemptId,

      outcome: result.outcome,

      committed: result.committed,

      marker,

      ...(result.reason ? { reason: result.reason } : {}),

      ...(result.error ? { error: result.error } : {}),

    });

  } catch (e) {

    return res.status(500).json({ error: e?.message || 'Restore attempt reconciliation failed' });

  }

});



// Package A focused-test helpers (filesystem restore staging).

export {

  normalizeZipUploadRel,

  stageFullZipUploads,

  backupExistingUploadFiles,

  promoteStagedUploads,

  rollbackPromotedUploads,

  prepareUploadRestore,

  getValidRestoreConfirmation,
  consumeRestoreConfirmation,

  TABLES,

  inspectRestoreRecovery,

  getLastRestoreRecoveryFindings,

  getLastRestoreRecoveryScan,

  classifyRestoreRecoveryJournal,

  recoveryResponse,

  restoreJournalPath,

  writeRestoreJournal,

  readRestoreJournal,

  isPathWithinConfiguredRoot,

  isSafeConfiguredPath,

  readJsonNoFollow,

  rejectSymlinkFinding,

  safeRecoveryId,

  recordRestoreRecoveryScan,

  queryRestoreAttemptMarker,

  getRestoreAttemptMarker,

  reconcileRestoreCommitOutcome,

  reconcileRestoreAttempt,

  reconcileRestoreRecovery,

};



async function executeUploadRestorePlan(plan, lock) {
  const upPath = plan.stagedPath;
  let stageDir = plan.stagingDir;
  let replacedDir = plan.replacedDir;
  const stagedFiles = Array.isArray(plan.stagedFiles) ? plan.stagedFiles : [];
  validateRestorePlanPaths(plan);
  let ownedLock = false;
  if (!lock) {
    lock = await acquireRestoreLock();
    ownedLock = true;
  }
  try {

        if (!(await lock.probe())) {

          const err = new Error('Restore lock connection is not healthy before restore');

          err.status = 503;

          throw err;

        }



        validateRestorePlanPaths(plan);
        const parsedAgain = await readBackupFromUploadPath(upPath);

        const c2 = await pool.connect();

        try { await validateRestoreBackupObject(parsedAgain.backup, c2); } finally { c2.release(); }



        // Preserve files that will be replaced before promotion.

        replacedDir = path.join(RESTORE_REPLACED_ROOT, `restore-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`);

        fs.mkdirSync(replacedDir, { recursive: true, mode: 0o700 });

        validateRestorePlanPaths({ ...plan, replacedDir });

        const replaced = parsedAgain.isZip ? backupExistingUploadFiles(stagedFiles, replacedDir) : [];

        const restoreAttemptId = crypto.randomUUID();

        const journal = {

          status: 'staged',

          databaseOutcome: 'unknown',

          createdAt: new Date().toISOString(),

          stageDir,

          replacedDir,

          replaced,

          promoted: [],

          restoreAttemptId,

          attemptId: restoreAttemptId,

          ...(parsedAgain.isZip ? {} : { restoreKind: 'upload-json' }),

        };

        try {

          writeRestoreJournal(stageDir, journal);

        } catch (journalError) {

          // No database or live-file change has started. Remove only the fresh

          // recovery artifacts and fail before destructive work begins.

          cleanupRestoreArtifacts(stageDir, replacedDir);

          stageDir = null;

          replacedDir = null;

          const err = new Error('Restore journal could not be created. Restore was not started.');

          err.status = 503;

          err.cause = journalError;

          err.restoreAttemptId = restoreAttemptId;

          throw err;

        }



        // Database restore transaction first. Filesystem promotion happens only

        // after a successful commit.

        if (!(await lock.probe())) {

          const err = new Error('Restore lock connection is not healthy before database restore');

          err.status = 503;

          throw err;

        }

        try {

          await performRestore(parsedAgain.backup, { restoreAttemptId, restoreKind: 'upload', backupId: null });

        } catch (restoreError) {

          const commitOutcome = restoreError?.commitOutcome || 'unknown';

          if (commitOutcome === 'unknown') {

            journal.status = 'commit-outcome-unknown';

            journal.databaseOutcome = 'unknown';

            journal.restoreAttemptId = restoreAttemptId;

            journal.attemptId = restoreAttemptId;

            journal.recovery = {

              dbMayBeRestored: true,

              filesystemPromotionStarted: false,

              action: 'Database commit outcome is unknown. Do not retry automatically. Reconcile using the durable restore attempt marker and inspect preserved artifacts.',

            };

            if (stageDir) {

              try { writeRestoreJournal(stageDir, journal); }

              catch (journalError) { console.error('[backup-restore] upload unknown-outcome journal write failed:', { attemptId: restoreAttemptId, stageDir, error: journalError?.message || String(journalError) }); }

            }

            const err = new Error('Database restore commit outcome is unknown. Operator verification and durable marker reconciliation are required.');

            err.status = 503;

            err.cause = restoreError;

            err.restoreAttemptId = restoreAttemptId;

            err.commitOutcome = 'unknown';

            throw err;

          }

          journal.status = 'failed';

          journal.databaseOutcome = (commitOutcome === 'rolled-back') ? 'rolled-back' : 'unknown';

          journal.error = restoreError?.message || String(restoreError);

          if (stageDir) {

            try { writeRestoreJournal(stageDir, journal); } catch (journalError) { console.error('[backup-restore] restore journal write failed:', { stageDir, error: journalError?.message || String(journalError) }); }

          }

          throw restoreError;

        }



        journal.databaseOutcome = 'committed';

        journal.dbCommittedAt = new Date().toISOString();

        let restoredFiles = 0;

        if (parsedAgain.isZip) {

          // Record a durable database-committed state before any filesystem promotion.

          journal.status = 'db-committed';

          journal.dbCommittedAt = new Date().toISOString();

          if (stageDir) {

            try {

              writeRestoreJournal(stageDir, journal);

            } catch (journalError) {

              journal.journalWriteError = journalError?.message || String(journalError);

              journal.recovery = {

                dbMayBeRestored: true,

                filesystemPromotionStarted: false,

                action: 'Database committed, but journal persistence failed. Inspect DB state and staged/replaced artifacts before any manual recovery.',

              };

              try { writeRestoreJournal(stageDir, journal); } catch (journalError) { console.error('[backup-restore] restore journal write failed:', { stageDir, error: journalError?.message || String(journalError) }); }

              const err = new Error('Database restore committed, but the restore journal could not be persisted. Filesystem promotion did not start. Operator recovery is required.');

              err.status = 503;

              throw err;

            }

          }



          // Critical boundary: DB committed. Do not promote if lock ownership is no longer healthy.

          if (!(await lock.probe())) {

            journal.status = 'failed-lock-lost-after-db-commit';

            journal.error = 'Restore lock connection lost after database commit; filesystem promotion did not start';

            journal.recovery = {

              dbMayBeRestored: true,

              filesystemPromotionStarted: false,

              action: 'Inspect DB state and staged/replaced artifacts before any manual recovery.',

            };

            if (stageDir) writeRestoreJournal(stageDir, journal);

            const err = new Error('Restore lock connection lost after database commit. Database may be restored but filesystem promotion did not start. Operator recovery is required.');

            err.status = 503;

            throw err;

          }



          journal.status = 'promoting';

          if (stageDir) {

            try {

              writeRestoreJournal(stageDir, journal);

            } catch (journalError) {

              journal.journalWriteError = journalError?.message || String(journalError);

              journal.recovery = {

                dbMayBeRestored: true,

                filesystemPromotionStarted: false,

                action: 'Database committed, but promotion journal state could not be persisted. Inspect artifacts before any manual recovery.',

              };

              try { writeRestoreJournal(stageDir, journal); } catch (journalError) { console.error('[backup-restore] restore journal write failed:', { stageDir, error: journalError?.message || String(journalError) }); }

              const err = new Error('Database restore committed, but the promotion journal state could not be persisted. Filesystem promotion did not start. Operator recovery is required.');

              err.status = 503;

              throw err;

            }

          }

          try {

            validateRestorePlanPaths({ ...plan, replacedDir });

            await promoteStagedUploads(stagedFiles, journal, stageDir, () => lock.probe());

            journal.status = 'completed';

            if (stageDir) writeRestoreJournal(stageDir, journal);

          } catch (promoteError) {

            const lockLost = !(lock.isHealthy());

            journal.status = lockLost ? 'failed-lock-lost-during-promotion' : 'failed';

            journal.promotionError = promoteError?.message || String(promoteError);

            if (stageDir) writeRestoreJournal(stageDir, journal);

            const rollbackErrors = await rollbackPromotedUploads(journal, () => lock.probe());

            journal.rollbackErrors = rollbackErrors;

            if (lockLost || rollbackErrors.some((x) => String(x).includes('lock connection lost during rollback'))) {

              journal.status = 'failed-rollback-incomplete-lock-lost';

              journal.recovery = {

                dbMayBeRestored: true,

                filesystemPromotionStarted: true,

                rollbackCompleted: false,

                action: 'Do not retry automatically. Inspect journal, replaced files, and live upload paths before manual recovery.',

              };

            } else {

              journal.status = rollbackErrors.length ? 'failed-rollback-incomplete' : 'failed-rolled-back';

              if (rollbackErrors.length) {

                journal.recovery = {

                  dbMayBeRestored: true,

                  filesystemPromotionStarted: true,

                  rollbackCompleted: false,

                  action: 'Inspect journal and replaced files before manual recovery.',

                };

              }

            }

            if (stageDir) writeRestoreJournal(stageDir, journal);

            // Leave stageDir, replacedDir, and journal for recovery.

            throw promoteError;

          }

          restoredFiles = stagedFiles.length;

        } else {

          // JSON-only restore: DB transaction already committed inside performRestore.

          if (!(await lock.probe())) {

            journal.status = 'commit-outcome-unknown';

            journal.recovery = {

              dbMayBeRestored: true,

              filesystemPromotionStarted: false,

              action: 'Database restore completed, but restore lock health could not be confirmed. Do not retry automatically. Reconcile using the durable restore attempt marker and inspect preserved artifacts.',

            };

            try { writeRestoreJournal(stageDir, journal); }

            catch (journalError) { console.error('[backup-restore] JSON restore lock-lost journal write failed:', { attemptId: restoreAttemptId, stageDir, error: journalError?.message || String(journalError) }); }

            const err = new Error('Restore lock connection was lost after database restore. Operator verification is required.');

            err.status = 503;

            err.restoreAttemptId = restoreAttemptId;

            err.commitOutcome = 'unknown';

            throw err;

          }

          journal.status = 'completed';

          journal.completedAt = new Date().toISOString();

          try {

            writeRestoreJournal(stageDir, journal);

          } catch (journalError) {

            console.error('[backup-restore] JSON restore completed-outcome journal write failed:', { attemptId: restoreAttemptId, stageDir, error: journalError?.message || String(journalError) });

            const err = new Error('Database restore completed, but the restore journal could not record completion. Operator recovery is required.');

            err.status = 503;

            err.restoreAttemptId = restoreAttemptId;

            throw err;

          }

        }



        // Successful restore: remove staging and replaced-file backup artifacts.

        validateRestorePlanPaths({ ...plan, replacedDir });

        if (stageDir) cleanupRestoreArtifacts(stageDir, replacedDir);

        stageDir = null;

        replacedDir = null;

        return { restoredFiles, full: parsedAgain.isZip };

      } finally {

        if (ownedLock) await lock.release();

      }

}

export default router;
