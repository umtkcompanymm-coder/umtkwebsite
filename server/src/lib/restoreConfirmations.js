import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { pool } from '../db.js';
import { isSafeConfiguredPath, restoreJournalPath } from './backupRecovery.js';

// Explicit, separate roots. No validation is skipped when a required root is
// missing or empty: issue/consume fail closed instead.
const ROOTS = {
  stagingRoot: '',
  replacedRoot: '',
  uploadRoot: '',
  backupRoot: '',
};

export const RESTORE_CONFIRMATION_TTL_MS = 5 * 60 * 1000;
// Keep consumed confirmation rows for audit/reconciliation before deleting them.
export const CONSUMED_CONFIRMATION_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
// Conservative grace period after expiry before expired artifacts may be cleaned.
export const EXPIRED_CONFIRMATION_CLEANUP_GRACE_MS = 5 * 60 * 1000;
const CLEANUP_BATCH_SIZE = 100;
// Distinct from cloud status (9137421), cloud reconcile (9137422), and restore lock.
export const RESTORE_CONFIRMATION_CLEANUP_LOCK_KEY = 9137425;

export function configureRestoreConfirmations({ stagingRoot, replacedRoot, uploadRoot, backupRoot } = {}) {
  if (typeof stagingRoot === 'string') ROOTS.stagingRoot = stagingRoot;
  if (typeof replacedRoot === 'string') ROOTS.replacedRoot = replacedRoot;
  if (typeof uploadRoot === 'string') ROOTS.uploadRoot = uploadRoot;
  if (typeof backupRoot === 'string') ROOTS.backupRoot = backupRoot;
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function unsafePathError(message = 'Restore confirmation path is not safe') {
  return httpError(400, message);
}

function rootUnavailableError(label) {
  return httpError(503, `Restore ${label} root is not configured or is unsafe`);
}

function requireConfiguredRoot(root, label) {
  if (typeof root !== 'string' || !root.trim()) throw rootUnavailableError(label);
  const trimmed = root.trim();
  if (!path.isAbsolute(trimmed)) throw rootUnavailableError(label);
  const resolved = path.resolve(trimmed);
  // Reuse the shared helper (root symlink + realpath checks) with a child probe.
  const probe = path.join(resolved, '.restore-root-probe');
  if (!isSafeConfiguredPath(probe, resolved)) throw rootUnavailableError(label);
  return resolved;
}

function requireContainedPath(candidate, root, label, kindLabel) {
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.includes('\0')) {
    throw unsafePathError(`Restore ${label} path is not safe`);
  }
  const safeRoot = requireConfiguredRoot(root, kindLabel);
  if (!isSafeConfiguredPath(candidate, safeRoot)) {
    throw unsafePathError(`Restore ${label} path is not safe`);
  }
  const resolved = path.resolve(candidate);
  const rel = path.relative(safeRoot, resolved);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw unsafePathError(`Restore ${label} path is not safe`);
  }
  return resolved;
}

function validateRelativeUploadPath(rel, label) {
  if (typeof rel !== 'string' || !rel.trim() || rel.includes('\0') || rel.includes('\\')) {
    throw unsafePathError(`Restore ${label} is not safe`);
  }
  if (path.isAbsolute(rel) || path.win32.isAbsolute(rel)) {
    throw unsafePathError(`Restore ${label} is not safe`);
  }
  const segments = rel.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw unsafePathError(`Restore ${label} is not safe`);
  }
}

function validateStagedFiles(stagedFiles, stagingDir, uploadRoot) {
  if (!Array.isArray(stagedFiles)) {
    throw unsafePathError('Restore staged files are invalid');
  }
  for (const file of stagedFiles) {
    if (!file || typeof file !== 'object') throw unsafePathError('Restore staged files are invalid');
    validateRelativeUploadPath(file.rel, 'staged file relative path');
    if (file.size !== undefined && (!Number.isFinite(Number(file.size)) || Number(file.size) < 0)) {
      throw unsafePathError('Restore staged files are invalid');
    }
    const stagePath = requireContainedPath(file.stagePath, ROOTS.stagingRoot, 'staged file', 'staging');
    if (!isSafeConfiguredPath(stagePath, stagingDir)) {
      throw unsafePathError('Restore staged file is outside the staging directory');
    }
    requireContainedPath(file.dest, uploadRoot, 'upload destination', 'upload');
  }
}

/**
 * Validate every persisted/incoming restore plan path against explicit roots.
 * Throws status 400 for unsafe plan data and status 503 for missing/unsafe roots.
 * Used before issue, before consume commits, and again before filesystem work.
 */
export function validateRestorePlanPaths(plan) {
  if (!plan || typeof plan !== 'object') throw unsafePathError('Restore confirmation plan is invalid');
  const kind = plan.restoreKind;

  if (kind === 'by-id') {
    const stagingDir = requireContainedPath(plan.stagingDir, ROOTS.stagingRoot, 'staging directory', 'staging');
    const backupId = Number(plan.backupId);
    if (plan.backupId === null || plan.backupId === undefined || !Number.isInteger(backupId) || backupId <= 0) {
      throw unsafePathError('By-ID restore confirmation is missing a valid backup id');
    }
    if (plan.stagedPath != null || plan.replacedDir != null) {
      throw unsafePathError('By-ID restore confirmation contains unexpected upload state');
    }
    if (Array.isArray(plan.stagedFiles) && plan.stagedFiles.length > 0) {
      throw unsafePathError('By-ID restore confirmation contains unexpected staged files');
    }
    if (plan.stagedFiles != null && !Array.isArray(plan.stagedFiles)) {
      throw unsafePathError('By-ID restore confirmation contains invalid staged files');
    }
    const filename = plan.originalName;
    if (
      typeof filename !== 'string' || !filename.trim() || filename.includes('\0')
      || filename.includes('/') || filename.includes('\\') || path.isAbsolute(filename)
      || path.win32.isAbsolute(filename) || path.basename(filename) !== filename
    ) {
      throw unsafePathError('By-ID backup filename is not safe');
    }
    const backupRoot = requireConfiguredRoot(ROOTS.backupRoot, 'backup');
    requireContainedPath(path.join(backupRoot, filename), backupRoot, 'backup file', 'backup');
    // Keep the resolved staging dir in the validation path; containment is enough.
    void stagingDir;
    return true;
  }

  if (kind !== 'upload') throw unsafePathError('Unsupported restore confirmation kind');
  if (plan.backupId !== null && plan.backupId !== undefined) {
    throw unsafePathError('Upload restore confirmation contains an unexpected backup id');
  }

  const stagingDir = requireContainedPath(plan.stagingDir, ROOTS.stagingRoot, 'staging directory', 'staging');
  // Upload restores create a replaced backup directory during execution; the root
  // must already be configured and safe even when the persisted value is null.
  requireConfiguredRoot(ROOTS.replacedRoot, 'replaced');
  if (plan.replacedDir != null) {
    requireContainedPath(plan.replacedDir, ROOTS.replacedRoot, 'replaced directory', 'replaced');
  }
  if (typeof plan.stagedPath !== 'string' || !plan.stagedPath.trim()) {
    throw unsafePathError('Upload restore confirmation is missing a staged upload path');
  }
  const stagedUpload = requireContainedPath(plan.stagedPath, ROOTS.stagingRoot, 'staged upload', 'staging');
  if (!isSafeConfiguredPath(stagedUpload, stagingDir)) {
    throw unsafePathError('Restore staged upload is outside the staging directory');
  }
  validateStagedFiles(plan.stagedFiles == null ? [] : plan.stagedFiles, stagingDir, ROOTS.uploadRoot);
  return true;
}

/** Validate all configured roots at startup/preparation time. */
export function assertRestoreRootsSafe() {
  requireConfiguredRoot(ROOTS.stagingRoot, 'staging');
  requireConfiguredRoot(ROOTS.replacedRoot, 'replaced');
  requireConfiguredRoot(ROOTS.uploadRoot, 'upload');
  requireConfiguredRoot(ROOTS.backupRoot, 'backup');
}

/**
 * Multi-instance upload restore needs explicitly configured shared roots.
 * A common path string alone is not proof of shared storage, so deployments
 * must opt in with RESTORE_REQUIRE_SHARED_STORAGE=1 and explicit env roots.
 */
export function assertSharedRestoreStorageConfigured(env = process.env) {
  const flag = String(env.RESTORE_REQUIRE_SHARED_STORAGE || '').toLowerCase();
  const multi = String(env.MULTI_INSTANCE || '').toLowerCase();
  const required = ['1', 'true', 'yes'].includes(flag) || ['1', 'true', 'yes'].includes(multi);
  if (!required) return false;
  const missing = [];
  if (!String(env.UPLOAD_DIR || '').trim()) missing.push('UPLOAD_DIR');
  if (!String(env.BACKUP_DIR || '').trim()) missing.push('BACKUP_DIR');
  if (!String(env.RESTORE_STAGING_ROOT || '').trim()) missing.push('RESTORE_STAGING_ROOT');
  if (!String(env.RESTORE_REPLACED_ROOT || '').trim()) missing.push('RESTORE_REPLACED_ROOT');
  if (missing.length > 0) {
    throw httpError(
      503,
      `Multi-instance restore requires shared storage roots to be explicitly configured: ${missing.join(', ')}`
    );
  }
  return true;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function safePath(value) {
  if (value == null) return null;
  return String(value);
}

function normalizeRow(row) {
  if (!row) return null;
  let stagedFiles = row.staged_files;
  if (typeof stagedFiles === 'string') {
    try { stagedFiles = JSON.parse(stagedFiles); } catch { stagedFiles = []; }
  }
  if (!Array.isArray(stagedFiles)) stagedFiles = [];
  return {
    tokenHash: row.token_hash,
    userId: row.user_id,
    restoreKind: row.restore_kind,
    backupId: row.backup_id,
    stagedPath: row.staged_path,
    stagingDir: row.staging_dir,
    replacedDir: row.replaced_dir,
    originalName: row.original_name,
    stagedFiles,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
  };
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function assertExpectedOperation(plan, expected) {
  const exp = expected || {};
  if (hasOwn(exp, 'restoreKind') && exp.restoreKind !== undefined && plan.restoreKind !== exp.restoreKind) {
    throw httpError(400, 'Invalid or expired restore confirmation token');
  }
  if (hasOwn(exp, 'backupId') && plan.backupId !== exp.backupId) {
    throw httpError(400, 'Invalid or expired restore confirmation token');
  }
}

export async function issueRestoreConfirmation({
  userId,
  restoreKind,
  backupId = null,
  stagedPath = null,
  stagingDir,
  replacedDir = null,
  originalName = null,
  stagedFiles = [],
  ttlMs = RESTORE_CONFIRMATION_TTL_MS,
}) {
  if (!stagingDir) {
    throw httpError(400, 'Restore staging directory is required');
  }
  const normalizedPlan = {
    restoreKind,
    backupId,
    stagedPath: safePath(stagedPath),
    stagingDir: String(stagingDir),
    replacedDir: safePath(replacedDir),
    originalName: originalName == null ? null : String(originalName),
    stagedFiles: Array.isArray(stagedFiles) ? stagedFiles : [],
  };
  // Validate before persisting. No confirmation row is written for unsafe paths.
  validateRestorePlanPaths(normalizedPlan);
  const ttl = Number(ttlMs);
  if (!Number.isFinite(ttl) || ttl <= 0) {
    throw httpError(400, 'Restore confirmation TTL is invalid');
  }
  const effectiveTtlMs = Math.min(Math.floor(ttl), 24 * 60 * 60 * 1000);
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const res = await pool.query(
    `INSERT INTO restore_confirmations
      (token_hash, user_id, restore_kind, backup_id, staged_path, staging_dir, replaced_dir, original_name, staged_files, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb, now() + ($10::int * interval '1 millisecond'))
     RETURNING expires_at`,
    [
      tokenHash,
      userId,
      restoreKind,
      backupId,
      normalizedPlan.stagedPath,
      normalizedPlan.stagingDir,
      normalizedPlan.replacedDir,
      normalizedPlan.originalName,
      JSON.stringify(normalizedPlan.stagedFiles),
      effectiveTtlMs,
    ]
  );
  const dbExpiresAt = res?.rows?.[0]?.expires_at;
  if (!dbExpiresAt) {
    throw httpError(503, 'Restore confirmation expiry could not be established');
  }
  return {
    confirmationToken: token,
    token,
    expiresAt: new Date(dbExpiresAt).toISOString(),
    requiredConfirmation: 'RESTORE',
    stagingDir: normalizedPlan.stagingDir,
  };
}

export async function getValidRestoreConfirmation(token, userId, expected = {}) {
  const tokenHash = hashToken(token);
  const res = await pool.query(
    `SELECT *,
            (expires_at <= now()) AS is_expired,
            (consumed_at IS NOT NULL) AS is_consumed
       FROM restore_confirmations
      WHERE token_hash = $1`,
    [tokenHash]
  );
  const row = res.rows[0];
  if (!row) {
    throw httpError(400, 'Invalid or expired restore confirmation token');
  }
  if (row.user_id !== userId) {
    throw httpError(403, 'Restore confirmation token does not belong to this administrator');
  }
  if (row.is_consumed || row.consumed_at || row.is_expired) {
    throw httpError(400, 'Invalid or expired restore confirmation token');
  }
  const plan = normalizeRow(row);
  assertExpectedOperation(plan, expected);
  validateRestorePlanPaths(plan);
  return plan;
}

export async function consumeRestoreConfirmation(token, userId, expected = {}) {
  const tokenHash = hashToken(token);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sel = await client.query(
      `SELECT *,
              (expires_at <= now()) AS is_expired,
              (consumed_at IS NOT NULL) AS is_consumed
         FROM restore_confirmations
        WHERE token_hash = $1
        FOR UPDATE`,
      [tokenHash]
    );
    const row = sel.rows[0];
    if (!row) {
      throw httpError(400, 'Invalid or expired restore confirmation token');
    }
    if (row.user_id !== userId) {
      throw httpError(403, 'Restore confirmation token does not belong to this administrator');
    }
    if (row.is_consumed || row.consumed_at || row.is_expired) {
      throw httpError(400, 'Invalid or expired restore confirmation token');
    }
    const plan = normalizeRow(row);
    // Operation and path checks happen before the one-time consume commits.
    // A failed check rolls back and leaves a valid confirmation unconsumed.
    assertExpectedOperation(plan, expected);
    validateRestorePlanPaths(plan);

    const params = [tokenHash, userId];
    let where = `token_hash=$1 AND user_id=$2 AND consumed_at IS NULL AND expires_at > now()`;
    if (hasOwn(expected || {}, 'restoreKind') && expected.restoreKind !== undefined) {
      params.push(expected.restoreKind);
      where += ` AND restore_kind=$${params.length}`;
    }
    if (hasOwn(expected || {}, 'backupId')) {
      params.push(expected.backupId);
      where += ` AND backup_id IS NOT DISTINCT FROM $${params.length}`;
    }
    const upd = await client.query(
      `UPDATE restore_confirmations
          SET consumed_at = now()
        WHERE ${where}
        RETURNING *`,
      params
    );
    if (!upd.rows || upd.rows.length !== 1) {
      throw httpError(400, 'Invalid or expired restore confirmation token');
    }
    await client.query('COMMIT');
    return normalizeRow(upd.rows[0]);
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    client.release();
  }
}

function lstatIfExists(target) {
  try {
    return fs.lstatSync(target);
  } catch (e) {
    if (e?.code === 'ENOENT') return null;
    throw e;
  }
}

function hasRecoveryJournal(stagingDir) {
  if (!stagingDir) return false;
  try {
    const stat = fs.lstatSync(restoreJournalPath(stagingDir));
    return !!stat;
  } catch (e) {
    // Unknown errors are treated as evidence present (retain for operator).
    return e?.code !== 'ENOENT';
  }
}

function removeFileNoSymlink(target, root, label) {
  const resolved = requireContainedPath(target, root, label, label);
  const stat = lstatIfExists(resolved);
  if (!stat) return;
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw unsafePathError(`Restore ${label} artifact is not a regular file`);
  }
  if (!isSafeConfiguredPath(resolved, path.resolve(root))) {
    throw unsafePathError(`Restore ${label} artifact is not safe`);
  }
  fs.unlinkSync(resolved);
  if (lstatIfExists(resolved)) throw new Error(`Restore ${label} artifact removal incomplete`);
}

function removeTreeNoSymlinks(target, root, label) {
  const resolvedRoot = requireConfiguredRoot(root, label);
  const resolved = requireContainedPath(target, resolvedRoot, label, label);
  const walk = (targetPath) => {
    const stat = lstatIfExists(targetPath);
    if (!stat) return;
    if (stat.isSymbolicLink()) {
      throw unsafePathError(`Restore ${label} contains a symbolic link`);
    }
    if (!isSafeConfiguredPath(targetPath, resolvedRoot)) {
      throw unsafePathError(`Restore ${label} artifact is not safe`);
    }
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(targetPath)) {
        walk(path.join(targetPath, name));
      }
      fs.rmdirSync(targetPath);
      return;
    }
    if (stat.isFile()) {
      fs.unlinkSync(targetPath);
      return;
    }
    throw unsafePathError(`Restore ${label} contains an unsupported file type`);
  };
  walk(resolved);
  if (lstatIfExists(resolved)) throw new Error(`Restore ${label} artifact removal incomplete`);
}

/**
 * Conservative cleanup:
 * - Only expired, unconsumed rows past the grace period are eligible.
 * - Files are deleted before the DB row within one transaction, so a crash
 *   before commit leaves the row for a safe retry.
 * - Live references, recovery journals, symlinks, and replaced directories are
 *   retained for operator handling.
 * - Consumed rows are retained for the audit period; after that they are only
 *   deleted when no staging/replaced/upload artifact or journal remains.
 * - Uses a transaction advisory lock + row locks so concurrent instances do not
 *   clean the same artifacts or live rows.
 */
export async function pruneExpiredRestoreConfirmations({
  expiredGraceMs = EXPIRED_CONFIRMATION_CLEANUP_GRACE_MS,
  consumedRetentionMs = CONSUMED_CONFIRMATION_RETENTION_MS,
  batchSize = CLEANUP_BATCH_SIZE,
} = {}) {
  const grace = Math.max(0, Number.isFinite(Number(expiredGraceMs)) ? Math.floor(Number(expiredGraceMs)) : EXPIRED_CONFIRMATION_CLEANUP_GRACE_MS);
  const retention = Math.max(0, Number.isFinite(Number(consumedRetentionMs)) ? Math.floor(Number(consumedRetentionMs)) : CONSUMED_CONFIRMATION_RETENTION_MS);
  const limit = Math.max(1, Math.min(500, Number.isFinite(Number(batchSize)) ? Math.floor(Number(batchSize)) : CLEANUP_BATCH_SIZE));
  const summary = {
    acquired: false,
    skipped: null,
    deletedExpired: 0,
    deletedConsumed: 0,
    retainedExpired: 0,
    retainedConsumed: 0,
    retainedReasons: [],
  };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lock = await client.query(
      'SELECT pg_try_advisory_xact_lock($1::bigint) AS ok',
      [String(RESTORE_CONFIRMATION_CLEANUP_LOCK_KEY)]
    );
    if (!lock.rows?.[0]?.ok) {
      await client.query('ROLLBACK');
      summary.skipped = 'busy';
      return summary;
    }
    summary.acquired = true;

    const expired = await client.query(
      `SELECT rc.*
         FROM restore_confirmations rc
        WHERE rc.consumed_at IS NULL
          AND rc.expires_at <= now() - ($1::int * interval '1 millisecond')
          AND NOT EXISTS (
            SELECT 1 FROM restore_confirmations o
             WHERE o.token_hash <> rc.token_hash
               AND (
                 o.staging_dir = rc.staging_dir
                 OR (rc.replaced_dir IS NOT NULL AND o.replaced_dir = rc.replaced_dir)
                 OR (rc.staged_path IS NOT NULL AND o.staged_path = rc.staged_path)
               )
          )
        ORDER BY rc.expires_at ASC
        FOR UPDATE OF rc SKIP LOCKED
        LIMIT $2`,
      [grace, limit]
    );

    for (const row of expired.rows || []) {
      const plan = normalizeRow(row);
      try {
        if (hasRecoveryJournal(plan.stagingDir)) {
          summary.retainedExpired += 1;
          summary.retainedReasons.push('recovery-journal');
          continue;
        }
        validateRestorePlanPaths(plan);
        // Re-check live references inside the same transaction.
        const ref = await client.query(
          `SELECT 1 FROM restore_confirmations o
            WHERE o.token_hash <> $1
              AND (
                o.staging_dir = $2
                OR ($3::text IS NOT NULL AND o.replaced_dir = $3)
                OR ($4::text IS NOT NULL AND o.staged_path = $4)
              )
            LIMIT 1`,
          [plan.tokenHash, plan.stagingDir, plan.replacedDir, plan.stagedPath]
        );
        if (ref.rows.length > 0) {
          summary.retainedExpired += 1;
          summary.retainedReasons.push('referenced-by-other-confirmation');
          continue;
        }
        if (plan.replacedDir) {
          const replacedStat = lstatIfExists(path.resolve(plan.replacedDir));
          if (replacedStat) {
            // Replaced directories are recovery evidence; retain for operator.
            summary.retainedExpired += 1;
            summary.retainedReasons.push('replaced-dir-operator');
            continue;
          }
        }
        if (plan.stagedPath) {
          removeFileNoSymlink(plan.stagedPath, plan.stagingDir, 'staged upload');
        }
        if (plan.stagingDir) {
          removeTreeNoSymlinks(plan.stagingDir, ROOTS.stagingRoot, 'staging directory');
        }
        const del = await client.query(
          'DELETE FROM restore_confirmations WHERE token_hash = $1 RETURNING token_hash',
          [plan.tokenHash]
        );
        if (del.rows?.length) summary.deletedExpired += 1;
      } catch (e) {
        summary.retainedExpired += 1;
        summary.retainedReasons.push(e?.status ? `unsafe-or-unconfigured:${e.message}` : `cleanup-error:${e.message}`);
      }
    }

    const consumed = await client.query(
      `SELECT rc.*
         FROM restore_confirmations rc
        WHERE rc.consumed_at IS NOT NULL
          AND rc.consumed_at <= now() - ($1::int * interval '1 millisecond')
        ORDER BY rc.consumed_at ASC
        FOR UPDATE OF rc SKIP LOCKED
        LIMIT $2`,
      [retention, limit]
    );
    for (const row of consumed.rows || []) {
      const plan = normalizeRow(row);
      try {
        if (hasRecoveryJournal(plan.stagingDir)) {
          summary.retainedConsumed += 1;
          summary.retainedReasons.push('recovery-journal');
          continue;
        }
        if (plan.stagingDir && lstatIfExists(path.resolve(plan.stagingDir))) {
          summary.retainedConsumed += 1;
          summary.retainedReasons.push('staging-artifact-present');
          continue;
        }
        if (plan.replacedDir && lstatIfExists(path.resolve(plan.replacedDir))) {
          summary.retainedConsumed += 1;
          summary.retainedReasons.push('replaced-artifact-present');
          continue;
        }
        if (plan.stagedPath && lstatIfExists(path.resolve(plan.stagedPath))) {
          summary.retainedConsumed += 1;
          summary.retainedReasons.push('staged-upload-present');
          continue;
        }
        const del = await client.query(
          'DELETE FROM restore_confirmations WHERE token_hash = $1 RETURNING token_hash',
          [plan.tokenHash]
        );
        if (del.rows?.length) summary.deletedConsumed += 1;
      } catch (e) {
        summary.retainedConsumed += 1;
        summary.retainedReasons.push(`cleanup-error:${e.message}`);
      }
    }
    await client.query('COMMIT');
    return summary;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch {}
    throw e;
  } finally {
    client.release();
  }
}

export { hashToken as hashRestoreConfirmationToken };
