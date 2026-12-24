import crypto from 'crypto';

import fs from 'fs';

import path from 'path';

import { pool } from '../db.js';

let RESTORE_STAGING_ROOT = '';

let RESTORE_REPLACED_ROOT = '';

export function configureRestoreRecovery({ stagingRoot, replacedRoot } = {}) {

  if (typeof stagingRoot === 'string' && stagingRoot) RESTORE_STAGING_ROOT = stagingRoot;

  if (typeof replacedRoot === 'string' && replacedRoot) RESTORE_REPLACED_ROOT = replacedRoot;

}

export function restoreJournalPath(stageDir) {

  return `${stageDir}.json`;

}



function validateRestoreJournalTarget(stageDir) {

  if (typeof RESTORE_STAGING_ROOT !== 'string' || !RESTORE_STAGING_ROOT.trim()) {

    throw new Error('Restore staging root is not configured');

  }

  if (typeof stageDir !== 'string' || !stageDir.trim() || stageDir.includes('\0')) {

    throw new Error('Invalid restore journal staging path');

  }

  const root = path.resolve(RESTORE_STAGING_ROOT);

  const journalPath = path.resolve(restoreJournalPath(stageDir));

  if (!isSafeConfiguredPath(stageDir, root) || !isSafeConfiguredPath(journalPath, root)) {

    throw new Error('Restore journal path is outside the configured staging root');

  }

  const relative = path.relative(root, journalPath);

  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {

    throw new Error('Restore journal path is outside the configured staging root');

  }

  const parent = path.dirname(journalPath);

  if (!isSafeConfiguredPath(parent, root)) {

    throw new Error('Restore journal parent is outside the configured staging root');

  }

  let parentStat;

  try { parentStat = fs.lstatSync(parent); }

  catch { throw new Error('Restore journal parent directory is unavailable'); }

  if (!parentStat.isDirectory() || parentStat.isSymbolicLink()) {

    throw new Error('Restore journal parent directory is unavailable');

  }

  return journalPath;

}

function fsyncRestoreJournalDirectory(dirPath) {

  let fd = -1;

  try {

    fd = fs.openSync(dirPath, fs.constants.O_RDONLY);

    fs.fsyncSync(fd);

  } catch (e) {

    const code = e?.code;

    const unsupported = process.platform === 'win32'

      ? ['EPERM', 'EACCES', 'EISDIR', 'EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'EBADF', 'ENOSYS']

      : ['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'];

    if (typeof code === 'string' && unsupported.includes(code)) return;

    throw e;

  } finally {

    if (fd >= 0) { try { fs.closeSync(fd); } catch {} }

  }

}



export function writeRestoreJournal(stageDir, data) {

  const p = validateRestoreJournalTarget(stageDir);

  const dir = path.dirname(p);

  const payload = JSON.stringify(data, null, 2);

  const tmp = `${p}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL

    | (fs.constants.O_NOFOLLOW || 0);

  let fd = -1;

  let tmpCreated = false;

  try {

    fd = fs.openSync(tmp, flags, 0o600);

    tmpCreated = true;

    fs.writeFileSync(fd, payload, 'utf8');

    fs.fsyncSync(fd);

    fs.closeSync(fd);

    fd = -1;

    fs.renameSync(tmp, p);

    tmpCreated = false;

    fsyncRestoreJournalDirectory(dir);

    return p;

  } catch (e) {

    let cleanupError = null;

    if (fd >= 0) {

      try { fs.closeSync(fd); } catch (closeErr) { cleanupError = closeErr; }

    }

    if (tmpCreated) {

      try { fs.unlinkSync(tmp); } catch (unlinkErr) { cleanupError = cleanupError || unlinkErr; }

    }

    if (cleanupError && e && typeof e === 'object') {

      try { e.cleanupError = cleanupError; } catch {}

    }

    throw e;

  }

}



export function readRestoreJournal(stageDir) {

  try {

    if (!isPathWithinConfiguredRoot(stageDir, RESTORE_STAGING_ROOT)) return null;

    const journalPath = restoreJournalPath(stageDir);

    if (!isPathWithinConfiguredRoot(journalPath, RESTORE_STAGING_ROOT)) return null;

    return readJsonNoFollow(journalPath);

  } catch {

    return null;

  }

}
let lastRestoreRecoveryFindings = [];

let lastRestoreRecoveryScan = { source: 'startup', scannedAt: null, status: 'not-run', error: null };



export function isPathWithinConfiguredRoot(candidate, root) {

  // Compatibility wrapper. The actual validation also rejects symlinked path

  // components and requires the resolved location to stay inside the root.

  return isSafeConfiguredPath(candidate, root);

}



export function isSafeConfiguredPath(candidate, root) {

  if (typeof candidate !== 'string' || !candidate.trim()) return true;

  let resolvedRoot;

  let resolvedCandidate;

  try {

    resolvedRoot = path.resolve(root);

    resolvedCandidate = path.resolve(candidate);

  } catch {

    return false;

  }

  const relative = path.relative(resolvedRoot, resolvedCandidate);

  if (relative === '' ) return true;

  if (relative.startsWith('..') || path.isAbsolute(relative)) return false;



  // The configured root itself must not be a symlink.

  try {

    const rootStat = fs.lstatSync(resolvedRoot);

    if (rootStat.isSymbolicLink()) return false;

  } catch {

    // A missing root cannot safely contain a candidate.

    return false;

  }



  // Every existing component between the root and the candidate must be a real

  // directory or file, never a symlink. Missing components are allowed because

  // journals may reference artifacts that have not been created yet.

  const parts = relative.split(path.sep).filter(Boolean);

  let current = resolvedRoot;

  for (const part of parts) {

    current = path.join(current, part);

    let stat = null;

    try { stat = fs.lstatSync(current); } catch { break; }

    if (!stat || stat.isSymbolicLink()) return false;

  }



  // If the candidate exists, resolve it without following links. realpathSync

  // is only used after the no-symlink walk above, so it should agree with the

  // lexical result. Any disagreement means the path is not safe.

  try {

    const rootReal = fs.realpathSync(resolvedRoot);

    const candidateReal = fs.realpathSync(resolvedCandidate);

    const realRelative = path.relative(rootReal, candidateReal);

    if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) return false;

  } catch {

    // Missing final path: the existing-component checks above are sufficient.

  }

  return true;

}



export function readJsonNoFollow(filePath) {

  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);

  let fd = -1;

  try {

    fd = fs.openSync(filePath, flags);

    const stat = fs.fstatSync(fd);

    if (!stat.isFile() || stat.isSymbolicLink()) return null;

    const text = fs.readFileSync(fd, 'utf8');

    return JSON.parse(text);

  } catch {

    return null;

  } finally {

    if (fd >= 0) {

      try { fs.closeSync(fd); } catch {}

    }

  }

}



const KNOWN_DATABASE_OUTCOMES = new Set(['committed', 'rolled-back', 'unknown']);
// Legacy statuses that can only exist after the database transaction committed.
// Failed/rolled-back filesystem states are not in this list: without explicit
// transaction metadata they must remain 'unknown', not guessed as committed or
// rolled back.
const LEGACY_POST_COMMIT_STATUSES = new Set([
  'completed',
  'db-committed',
  'promoting',
  'failed-lock-lost-after-db-commit',
]);

function normalizeDatabaseOutcome(value) {
  return (typeof value === 'string' && KNOWN_DATABASE_OUTCOMES.has(value)) ? value : null;
}

function validCommittedAt(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

function recoveryArtifactsRetained(dirName, journal) {
  let stagingArtifactsRetained = false;
  let replacedArtifactsRetained = false;
  try {
    if (typeof dirName === 'string' && dirName) {
      const stageDir = path.join(RESTORE_STAGING_ROOT, dirName);
      const journalPath = `${stageDir}.json`;
      if (isPathWithinConfiguredRoot(stageDir, RESTORE_STAGING_ROOT)) {
        try { fs.lstatSync(stageDir); stagingArtifactsRetained = true; } catch {}
        if (!stagingArtifactsRetained) {
          try { fs.lstatSync(journalPath); stagingArtifactsRetained = true; } catch {}
        }
      }
    }
  } catch {}
  try {
    if (journal && typeof journal.replacedDir === 'string' && journal.replacedDir.trim()
        && isPathWithinConfiguredRoot(journal.replacedDir, RESTORE_REPLACED_ROOT)) {
      fs.lstatSync(journal.replacedDir);
      replacedArtifactsRetained = true;
    }
  } catch {}
  return { stagingArtifactsRetained, replacedArtifactsRetained };
}

export function rejectSymlinkFinding(recoveryId) {
  const artifacts = recoveryArtifactsRetained(recoveryId, null);
  return { recoveryId, state: 'rejected-symlink', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: true, restoreAttemptId: null, restoreType: null, backupId: null, databaseOutcome: 'unknown', databaseCommittedAt: null, filesystemOutcome: 'unknown', originalMediaRestored: null, ...artifacts };
}

export function safeRecoveryId(value) {
  const base = path.basename(String(value || ''));
  return base.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'unknown';
}

export function classifyRestoreRecoveryJournal(dirName, journal, parseError) {
  const recoveryId = safeRecoveryId(dirName);
  const journalObject = (journal && typeof journal === 'object' && !Array.isArray(journal)) ? journal : null;
  const artifacts = recoveryArtifactsRetained(dirName, journalObject);
  const emptyMetadata = { databaseOutcome: 'unknown', databaseCommittedAt: null, filesystemOutcome: 'unknown', originalMediaRestored: null, ...artifacts };
  if (parseError) {
    return { recoveryId, state: 'malformed-journal', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: true, restoreAttemptId: null, restoreType: null, backupId: null, ...emptyMetadata };
  }
  if (!journal || typeof journal !== 'object' || Array.isArray(journal)) {
    return { recoveryId, state: 'malformed-journal', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: true, restoreAttemptId: null, restoreType: null, backupId: null, ...emptyMetadata };
  }
  if (!isPathWithinConfiguredRoot(journal.stageDir, RESTORE_STAGING_ROOT)
      || !isPathWithinConfiguredRoot(journal.replacedDir, RESTORE_REPLACED_ROOT)) {
    return { recoveryId, state: 'invalid-journal-paths', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: true, restoreAttemptId: null, restoreType: null, backupId: null, ...emptyMetadata };
  }
  const status = String(journal.status || '');
  const promotedCount = Array.isArray(journal.promoted) ? journal.promoted.length : 0;
  const rollbackErrorCount = Array.isArray(journal.rollbackErrors) ? journal.rollbackErrors.length : 0;
  const lockLost = status.includes('lock-lost');
  const createdAt = (typeof journal.createdAt === 'string') ? journal.createdAt : null;
  const legacy = status === '';
  const restoreAttemptId = (typeof journal.restoreAttemptId === 'string' && journal.restoreAttemptId) ? journal.restoreAttemptId : null;
  let state = 'unrecognized-journal-state';
  if (status === 'completed') state = 'completed-with-retained-artifacts';
  else if (status === 'staged') state = 'staged-database-not-confirmed';
  else if (status === 'db-committed') state = 'database-committed-promotion-not-started';
  else if (status === 'commit-outcome-unknown') state = 'commit-outcome-unknown';
  else if (status === 'promoting') state = 'promotion-interrupted-or-in-progress';
  else if (status === 'failed-lock-lost-after-db-commit') state = 'database-committed-promotion-not-started-lock-lost';
  else if (status === 'failed-lock-lost-during-promotion') state = 'promotion-interrupted-lock-lost';
  else if (status === 'failed-rollback-incomplete-lock-lost') state = 'rollback-incomplete-lock-lost';
  else if (status === 'failed-rollback-incomplete') state = 'rollback-incomplete';
  else if (status === 'failed-rolled-back') state = 'failed-rolled-back-artifacts-retained';
  else if (status === 'failed') state = 'failed';
  else if (status === '') state = 'legacy-journal-without-status';
  const restoreType = (typeof journal.restoreKind === 'string' && journal.restoreKind) ? journal.restoreKind : ((typeof journal.restoreType === 'string' && journal.restoreType) ? journal.restoreType : null);
  const backupId = (journal.backupId != null) ? journal.backupId : null;

  // Authoritative database outcome: explicit journal outcome first, then a
  // recorded commit timestamp. Legacy failed states without this evidence stay
  // unknown; filesystem rollback does not prove database rollback.
  const databaseCommittedAt = validCommittedAt(journal.dbCommittedAt);
  let databaseOutcome = normalizeDatabaseOutcome(journal.databaseOutcome);
  if (!databaseOutcome) {
    if (databaseCommittedAt) databaseOutcome = 'committed';
    else if (LEGACY_POST_COMMIT_STATUSES.has(status)) databaseOutcome = 'committed';
    else databaseOutcome = 'unknown';
  }

  let filesystemOutcome = 'unknown';
  let originalMediaRestored = null;
  if (state === 'completed-with-retained-artifacts') {
    filesystemOutcome = 'completed';
  } else if (state === 'database-committed-promotion-not-started'
      || state === 'database-committed-promotion-not-started-lock-lost'
      || state === 'staged-database-not-confirmed'
      || state === 'commit-outcome-unknown') {
    filesystemOutcome = 'not-started';
  } else if (state === 'promotion-interrupted-or-in-progress'
      || state === 'promotion-interrupted-lock-lost') {
    filesystemOutcome = 'promotion-in-progress-or-interrupted';
  } else if (state === 'rollback-incomplete-lock-lost' || state === 'rollback-incomplete') {
    filesystemOutcome = 'promotion-failed-media-rollback-incomplete';
    originalMediaRestored = false;
  } else if (state === 'failed-rolled-back-artifacts-retained') {
    filesystemOutcome = 'promotion-failed-media-restored';
    originalMediaRestored = true;
  } else if (state === 'failed') {
    if (databaseOutcome === 'committed') filesystemOutcome = 'promotion-failed-media-rollback-unknown';
    else if (databaseOutcome === 'rolled-back') filesystemOutcome = 'not-started';
    else filesystemOutcome = 'unknown';
  }

  return { recoveryId, state, createdAt, promotedCount, rollbackErrorCount, lockLost, legacy, restoreAttemptId, restoreType, backupId, databaseOutcome, databaseCommittedAt, filesystemOutcome, originalMediaRestored, ...artifacts };
}



export function recordRestoreRecoveryScan(findings, source, scannedAt, status, error = null) {

  if (status === 'success') {

    lastRestoreRecoveryFindings = Array.isArray(findings) ? findings.slice() : [];

  }

  lastRestoreRecoveryScan = {

    source,

    scannedAt,

    status,

    error: error == null ? null : String(error),

  };

}



export function getLastRestoreRecoveryScan() {

  return { ...lastRestoreRecoveryScan };

}



export function inspectRestoreRecovery(options = {}) {

  const source = options?.source === 'rescan' ? 'rescan' : 'startup';

  const scannedAt = new Date().toISOString();

  const findings = [];

  try {

    if (!fs.existsSync(RESTORE_STAGING_ROOT)) {

      recordRestoreRecoveryScan(findings, source, scannedAt, 'success');

      console.log('[backup-restore] recovery inspection: no restore staging directory present');

      return findings;

    }

    try {

      const rootStat = fs.lstatSync(RESTORE_STAGING_ROOT);

      if (rootStat.isSymbolicLink()) {

        findings.push(rejectSymlinkFinding('restore-staging'));

        recordRestoreRecoveryScan(findings, source, scannedAt, 'success');

        console.warn('[backup-restore] unresolved restore recovery state:', JSON.stringify({ recoveryId: 'restore-staging', state: 'rejected-symlink' }));

        return findings;

      }

    } catch {

      recordRestoreRecoveryScan(findings, source, scannedAt, 'success');

      return findings;

    }

    let entries = [];

    try { entries = fs.readdirSync(RESTORE_STAGING_ROOT, { withFileTypes: true }); }

    catch (e) { console.warn('[backup-restore] recovery inspection could not read staging directory:', e?.message || e); recordRestoreRecoveryScan(findings, source, scannedAt, 'success'); return findings; }



    const dirNames = [];

    const journalNames = [];

    for (const entry of entries) {

      const fullPath = path.join(RESTORE_STAGING_ROOT, entry.name);

      let stat = null;

      try { stat = fs.lstatSync(fullPath); } catch {

        findings.push({ recoveryId: safeRecoveryId(entry.name), state: 'unreadable-entry', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: true, restoreAttemptId: null, restoreType: null, backupId: null, databaseOutcome: 'unknown', databaseCommittedAt: null, filesystemOutcome: 'unknown', originalMediaRestored: null, stagingArtifactsRetained: true, replacedArtifactsRetained: false });

        continue;

      }

      if (stat.isSymbolicLink()) {

        findings.push(rejectSymlinkFinding(safeRecoveryId(entry.name.endsWith('.json') ? entry.name.slice(0, -5) : entry.name)));

        continue;

      }

      if (stat.isDirectory()) {

        dirNames.push(entry.name);

      } else if (stat.isFile() && entry.name.endsWith('.json')) {

        journalNames.push(entry.name);

      }

    }



    for (const dirName of dirNames) {

      const stageDir = path.join(RESTORE_STAGING_ROOT, dirName);

      const journalPath = `${stageDir}.json`;

      let journal = null;

      let parseError = false;

      let journalExists = false;

      let journalStat = null;

      try { journalStat = fs.lstatSync(journalPath); } catch { journalStat = null; }

      if (journalStat) {

        if (journalStat.isSymbolicLink()) {

          findings.push(rejectSymlinkFinding(safeRecoveryId(dirName)));

          continue;

        }

        journalExists = true;

        journal = readJsonNoFollow(journalPath);

        if (journal === null) parseError = true;

      }

      if (!journalExists) {

        findings.push({ recoveryId: safeRecoveryId(dirName), state: 'orphaned-staging-directory', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: true, restoreAttemptId: null, restoreType: null, backupId: null, databaseOutcome: 'unknown', databaseCommittedAt: null, filesystemOutcome: 'unknown', originalMediaRestored: null, stagingArtifactsRetained: true, replacedArtifactsRetained: false });

        continue;

      }

      findings.push(classifyRestoreRecoveryJournal(dirName, journal, parseError));

    }



    for (const journalName of journalNames) {

      const base = journalName.slice(0, -5);

      const stageDir = path.join(RESTORE_STAGING_ROOT, base);

      if (fs.existsSync(stageDir)) continue; // already handled with its directory

      const journalPath = path.join(RESTORE_STAGING_ROOT, journalName);

      let journalStat = null;

      try { journalStat = fs.lstatSync(journalPath); } catch { journalStat = null; }

      if (journalStat && journalStat.isSymbolicLink()) {

        findings.push(rejectSymlinkFinding(safeRecoveryId(base)));

        continue;

      }

      let journal = null;

      let parseError = false;

      if (journalStat) {

        journal = readJsonNoFollow(journalPath);

        if (journal === null) parseError = true;

      } else {

        parseError = true;

      }

      const finding = parseError

        ? { recoveryId: safeRecoveryId(base), state: 'malformed-journal', createdAt: null, promotedCount: 0, rollbackErrorCount: 0, lockLost: false, legacy: true, databaseOutcome: 'unknown', databaseCommittedAt: null, filesystemOutcome: 'unknown', originalMediaRestored: null, stagingArtifactsRetained: true, replacedArtifactsRetained: false }

        : classifyRestoreRecoveryJournal(base, journal, false);

      findings.push({ ...finding, state: finding.state === 'orphaned-staging-directory' ? finding.state : (finding.state === 'completed-with-retained-artifacts' ? finding.state : `orphaned-journal-${finding.state}`) });

    }

  } catch (e) {

    console.warn('[backup-restore] recovery inspection failed:', e?.message || e);

    lastRestoreRecoveryScan = { source, scannedAt, status: 'failed', error: e?.message || e };

    return findings;

  }



  recordRestoreRecoveryScan(findings, source, scannedAt, 'success');

  if (findings.length === 0) {

    console.log('[backup-restore] recovery inspection: no unresolved restore state detected');

  } else {

    for (const f of findings) {

      console.warn('[backup-restore] unresolved restore recovery state:', JSON.stringify({

        recoveryId: f.recoveryId,

        state: f.state,

        createdAt: f.createdAt,

        promotedCount: f.promotedCount,

        rollbackErrorCount: f.rollbackErrorCount,

        lockLost: f.lockLost,

      }));

    }

  }

  return findings;

}



export function getLastRestoreRecoveryFindings() {

  return lastRestoreRecoveryFindings.slice();

}



// ---------------- Durable marker reconciliation ----------------

// A fresh PostgreSQL connection is used after the original transaction client

// is no longer usable. These helpers never treat a failed query as proof that

// a marker is absent.

export async function queryRestoreAttemptMarker(attemptId) {

  const id = (typeof attemptId === 'string') ? attemptId : (attemptId?.restoreAttemptId || attemptId?.attemptId || attemptId?.attempt_id || attemptId?.id || null);

  if (!id) return null;

  const res = await pool.query(

    'SELECT attempt_id, restore_kind, backup_id, created_at, committed_at, outcome FROM restore_attempt_markers WHERE attempt_id = $1',

    [id]

  );

  return res.rows[0] || null;

}



export const getRestoreAttemptMarker = queryRestoreAttemptMarker;



export async function reconcileRestoreCommitOutcome(input) {

  const id = (typeof input === 'string')

    ? input

    : (input?.restoreAttemptId || input?.attemptId || input?.attempt_id || input?.id || null);

  if (!id) {

    return { attemptId: null, outcome: 'unknown', committed: null, marker: null, reason: 'missing-attempt-id' };

  }

  try {

    const marker = await queryRestoreAttemptMarker(id);

    if (marker) {

      return { attemptId: id, outcome: 'committed', committed: true, marker };

    }

    return { attemptId: id, outcome: 'not-committed', committed: false, marker: null };

  } catch (e) {

    return { attemptId: id, outcome: 'unknown', committed: null, marker: null, error: e?.message || String(e) };

  }

}



export const reconcileRestoreAttempt = reconcileRestoreCommitOutcome;



export async function reconcileRestoreRecovery(findings = null) {

  const list = Array.isArray(findings) ? findings : getLastRestoreRecoveryFindings();

  const results = [];

  for (const finding of list) {

    if (!finding || finding.state !== 'commit-outcome-unknown') {

      results.push({ recoveryId: finding?.recoveryId || null, state: finding?.state || null, outcome: 'not-applicable' });

      continue;

    }

    const stageDir = path.join(RESTORE_STAGING_ROOT, String(finding.recoveryId || ''));

    const journal = readRestoreJournal(stageDir);

    const attemptId = journal?.restoreAttemptId || journal?.attemptId || finding.restoreAttemptId || null;

    const reconciliation = await reconcileRestoreCommitOutcome(attemptId);

    results.push({ recoveryId: finding.recoveryId, state: finding.state, ...reconciliation });

  }

  return results;

}
