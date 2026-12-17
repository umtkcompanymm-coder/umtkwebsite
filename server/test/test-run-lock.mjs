import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const TEST_RUN_LOCK_PATH = path.join(os.tmpdir(), 'umtk-re-test-run.lock');

// Test-only override: an explicitly provided absolute path replaces the production default.
// Normal runs leave this unset, so they always use TEST_RUN_LOCK_PATH.
export function resolveTestRunLockPath(env = process.env) {
  const raw = env && env.TEST_RUN_LOCK_PATH;
  if (raw === undefined || raw === null || raw === '') return TEST_RUN_LOCK_PATH;
  const trimmed = String(raw).trim();
  if (!trimmed) {
    throw new Error('TEST_RUN_LOCK_PATH must not be empty or whitespace-only');
  }
  if (!path.isAbsolute(trimmed)) {
    throw new Error('TEST_RUN_LOCK_PATH must be an absolute path');
  }
  return trimmed;
}
const LOCK_SCHEMA = 1;
const INVALID_JSON_RETRIES = 3;
const INVALID_JSON_DELAYS_MS = [50, 100, 200];

function sleepSync(ms) {
  if (!ms) return;
  // Sync sleep for short bounded retries (no async in lock paths).
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function safeUnlink(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch (e) {
    if (e && e.code === 'ENOENT') return;
    throw e;
  }
}

function safeReadJson(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return { raw, data: JSON.parse(raw) };
}

function isLockRecord(value) {
  return Boolean(
    value
      && typeof value === 'object'
      && value.schema === LOCK_SCHEMA
      && typeof value.pid === 'number'
      && Number.isInteger(value.pid)
      && value.pid > 0
      && typeof value.runId === 'string'
      && value.runId.length > 0
      && (value.kind === 'test-run' || value.kind === 'direct-sweep')
  );
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM means the process exists but we cannot signal it.
    if (e && e.code === 'EPERM') return true;
    // ESRCH means no such process.
    if (e && e.code === 'ESRCH') return false;
    // Unknown error: fail closed (treat as alive).
    return true;
  }
}

function readLockRecordWithRetries(lockPath) {
  let lastError = null;
  for (let i = 0; i < INVALID_JSON_RETRIES; i += 1) {
    try {
      const { data } = safeReadJson(lockPath);
      if (!isLockRecord(data)) {
        const err = new Error(`Invalid test-run lock record at ${lockPath}`);
        err.code = 'LOCK_INVALID_RECORD';
        throw err;
      }
      return data;
    } catch (e) {
      lastError = e;
      const isParseOrInvalid = e instanceof SyntaxError || (e && e.code === 'LOCK_INVALID_RECORD');
      if (!isParseOrInvalid) throw e;
      if (i < INVALID_JSON_RETRIES - 1) sleepSync(INVALID_JSON_DELAYS_MS[i] || 0);
    }
  }
  const err = new Error(
    `Invalid or partial test-run lock file: ${lockPath}. `
    + 'The lock was not changed automatically. '
    + 'Confirm no active test run is using this machine, then remove the lock file manually.'
  );
  err.code = 'LOCK_INVALID_JSON';
  err.cause = lastError;
  throw err;
}

function publishLockAtomically(lockPath, payload) {
  const tmpPath = `${lockPath}.tmp.${process.pid}.${payload.runId}`;
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, `${JSON.stringify(payload)}\n`, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }

  try {
    fs.linkSync(tmpPath, lockPath);
    safeUnlink(tmpPath);
    return;
  } catch (e) {
    if (e && e.code === 'EEXIST') {
      safeUnlink(tmpPath);
      const err = new Error('Lock already exists');
      err.code = 'EEXIST';
      throw err;
    }

    // Hard-link unsupported on this filesystem: use a safe fallback.
    const linkUnsupported = e && ['EXDEV', 'ENOSYS', 'EPERM', 'EACCES', 'ENOTSUP'].includes(e.code);
    if (linkUnsupported) {
      if (process.platform === 'win32') {
        try {
          // Windows rename fails when destination exists.
          fs.renameSync(tmpPath, lockPath);
          return;
        } catch (renameErr) {
          safeUnlink(tmpPath);
          if (renameErr && (renameErr.code === 'EEXIST' || renameErr.code === 'EPERM')) {
            try {
              if (fs.existsSync(lockPath)) {
                const err = new Error('Lock already exists');
                err.code = 'EEXIST';
                throw err;
              }
            } catch (existsErr) {
              if (existsErr && existsErr.code === 'EEXIST') throw existsErr;
            }
          }
          throw renameErr;
        }
      }
      safeUnlink(tmpPath);
      const err = new Error(`Atomic lock publish is not supported on this platform/filesystem: ${e.code}`);
      err.code = 'LOCK_PUBLISH_UNSUPPORTED';
      err.cause = e;
      throw err;
    }

    safeUnlink(tmpPath);
    throw e;
  }
}

function makeActiveRunError(lock, lockPath) {
  const err = new Error(
    `Another test run is active (pid ${lock.pid}, kind ${lock.kind}, started ${lock.createdAt}). `
    + `Stop that run before starting a new one. Lock: ${lockPath}`
  );
  err.code = 'LOCK_ACTIVE';
  err.lock = lock;
  return err;
}

function makeStaleLockError(lock, lockPath) {
  const err = new Error(
    `Stale test-run lock detected (pid ${lock.pid}, kind ${lock.kind}, started ${lock.createdAt}). `
    + 'The lock was not changed automatically. '
    + 'Confirm no active test run is using this machine, then remove the lock file manually: '
    + lockPath
  );
  err.code = 'LOCK_STALE';
  err.lock = lock;
  return err;
}

const activeTokens = new Set();
let cleanupRegistered = false;

function cleanupOwnedLocksSync() {
  for (const token of Array.from(activeTokens)) {
    try {
      releaseTestRunLock(token);
    } catch {
      // Best effort during process-exit cleanup.
    }
  }
}

function registerCleanupHandlers() {
  if (cleanupRegistered) return;
  cleanupRegistered = true;
  process.once('exit', cleanupOwnedLocksSync);
}

export function acquireTestRunLock({
  kind,
  lockPath = TEST_RUN_LOCK_PATH,
  runId = crypto.randomUUID(),
  now = new Date(),
} = {}) {
  if (kind !== 'test-run' && kind !== 'direct-sweep') {
    throw new Error(`Invalid test-run lock kind: ${kind}`);
  }

  const token = {
    schema: LOCK_SCHEMA,
    pid: process.pid,
    runId,
    createdAt: now.toISOString(),
    cwd: process.cwd(),
    kind,
    lockPath,
    released: false,
  };

  try {
    publishLockAtomically(lockPath, {
      schema: LOCK_SCHEMA,
      pid: token.pid,
      runId: token.runId,
      createdAt: token.createdAt,
      cwd: token.cwd,
      kind: token.kind,
    });
  } catch (e) {
    if (e && e.code === 'EEXIST') {
      const existing = readLockRecordWithRetries(lockPath);
      if (isPidAlive(existing.pid)) throw makeActiveRunError(existing, lockPath);
      throw makeStaleLockError(existing, lockPath);
    }
    throw e;
  }

  activeTokens.add(token);
  registerCleanupHandlers();
  return token;
}

export function releaseTestRunLock(token) {
  if (!token || token.released) return { released: false, reason: 'already-released' };
  if (token.pid !== process.pid) return { released: false, reason: 'not-owner-process' };

  const lockPath = token.lockPath || TEST_RUN_LOCK_PATH;
  let raw;
  try {
    raw = fs.readFileSync(lockPath, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      token.released = true;
      activeTokens.delete(token);
      return { released: false, reason: 'missing' };
    }
    throw e;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const err = new Error(`Refusing to release invalid test-run lock file: ${lockPath}`);
    err.code = 'LOCK_RELEASE_INVALID_JSON';
    err.cause = e;
    throw err;
  }

  const sameOwner = isLockRecord(parsed)
    && parsed.schema === token.schema
    && parsed.pid === token.pid
    && parsed.runId === token.runId
    && parsed.kind === token.kind;

  if (!sameOwner) {
    const err = new Error(
      `Refusing to release test-run lock owned by another run (expected pid ${token.pid}, runId ${token.runId}). `
      + `Lock: ${lockPath}`
    );
    err.code = 'LOCK_RELEASE_MISMATCH';
    throw err;
  }

  const claimPath = `${lockPath}.release.${token.pid}.${token.runId}.${Date.now()}`;
  try {
    fs.renameSync(lockPath, claimPath);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      token.released = true;
      activeTokens.delete(token);
      return { released: false, reason: 'missing' };
    }
    throw e;
  }

  let claimed;
  try {
    claimed = JSON.parse(fs.readFileSync(claimPath, 'utf8'));
  } catch (e) {
    const err = new Error(`Refusing to delete unreadable claimed test-run lock: ${claimPath}`);
    err.code = 'LOCK_RELEASE_CLAIM_INVALID_JSON';
    err.cause = e;
    throw err;
  }

  const claimMatches = isLockRecord(claimed)
    && claimed.schema === token.schema
    && claimed.pid === token.pid
    && claimed.runId === token.runId
    && claimed.kind === token.kind;

  if (!claimMatches) {
    const err = new Error(
      `Refusing to delete claimed test-run lock because ownership does not match. Claimed file preserved: ${claimPath}`
    );
    err.code = 'LOCK_RELEASE_CLAIM_MISMATCH';
    throw err;
  }

  try {
    fs.unlinkSync(claimPath);
  } catch (e) {
    if (e && e.code !== 'ENOENT') throw e;
  }

  token.released = true;
  activeTokens.delete(token);
  return { released: true };
}
