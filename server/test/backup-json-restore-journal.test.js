import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import { ZipWriter, TextReader } from '@zip.js/zip.js/index-native.js';

process.env.DOTENV_NO_OVERRIDE = '1';

const backupMod = await import('../src/routes/backup.js');
const dbMod = await import('../src/db.js');
const { UPLOAD_DIR } = await import('../src/lib/paths.js');
const {
  prepareUploadRestore,
  getValidRestoreConfirmation,
  restoreJournalPath,
  readRestoreJournal,
  RESTORE_STAGING_ROOT,
  RESTORE_REPLACED_ROOT,
  inspectRestoreRecovery,
  TABLES,
} = backupMod;
const { pool } = dbMod;

let queryHook = null;
let executing = false;

function makeValidBackup() {
  const data = {};
  for (const table of TABLES) data[table] = [];
  return { app: 're-app', version: 1, created_at: new Date().toISOString(), data };
}

function makeFakeClient() {
  return {
    release() {},
    async query(sql, params) {
      const text = String(sql);
      const upper = text.trim().toUpperCase();
      if (queryHook) await queryHook({ sql: text, upper, params, executing });
      if (upper === 'BEGIN' || upper === 'COMMIT' || upper === 'ROLLBACK') return { rows: [] };
      if (text.includes('information_schema.columns') && text.includes('is_generated')) {
        return { rows: TABLES.map((table_name) => ({ table_name, column_name: 'id' })) };
      }
      if (text.includes("FROM information_schema.columns") && text.includes("column_name='id'")) {
        return { rows: [{ n: 1 }] };
      }
      if (text.includes('pg_get_serial_sequence')) return { rows: [{ seq: null }] };
      if (text.includes('SELECT id FROM users')) return { rows: [] };
      if (text.includes("data_type IN ('json','jsonb')")) return { rows: [] };
      if (text.includes('COUNT(*)::int AS n')) return { rows: [{ n: 0 }] };
      return { rows: [] };
    },
  };
}

const fakeRestoreConfirmations = new Map();

function patchPool() {
  const originalConnect = pool.connect.bind(pool);
  const originalQuery = pool.query.bind(pool);
  pool.connect = async () => makeFakeClient();
  pool.query = async (text, params) => {
    const sql = String(text || '');
    if (sql.includes('INSERT INTO restore_confirmations')) {
      const p = params || [];
      const expiresAt = new Date(Date.now() + Number(p[9] || 0)).toISOString();
      fakeRestoreConfirmations.set(p[0], {
        token_hash: p[0],
        user_id: p[1],
        restore_kind: p[2],
        backup_id: p[3],
        staged_path: p[4],
        staging_dir: p[5],
        replaced_dir: p[6],
        original_name: p[7],
        staged_files: p[8] ? JSON.parse(p[8]) : [],
        expires_at: expiresAt,
        consumed_at: null,
      });
      return { rows: [{ expires_at: expiresAt }] };
    }
    if (sql.includes('FROM restore_confirmations')) {
      const p = params || [];
      const row = fakeRestoreConfirmations.get(p[0]);
      if (!row) return { rows: [] };
      const expired = new Date(row.expires_at).getTime() <= Date.now();
      return { rows: [{ ...row, is_expired: expired, is_consumed: !!row.consumed_at }] };
    }
    if (sql.includes('UPDATE restore_confirmations')) {
      const p = params || [];
      const row = fakeRestoreConfirmations.get(p[0]);
      if (!row || row.user_id !== p[1] || row.consumed_at || new Date(row.expires_at).getTime() <= Date.now()) {
        return { rows: [] };
      }
      row.consumed_at = new Date().toISOString();
      fakeRestoreConfirmations.set(p[0], row);
      return { rows: [row] };
    }
    if (sql.includes('DELETE FROM restore_confirmations')) {
      return { rows: [] };
    }
    return { rows: [] };
  };
  return {
    restore() {
      pool.connect = originalConnect;
      pool.query = originalQuery;
      fakeRestoreConfirmations.clear();
    },
  };
}

function snapshotDir(dir) {
  try { return new Set(fs.readdirSync(dir)); }
  catch { return new Set(); }
}

function cleanupNewEntries(dir, before) {
  try {
    for (const name of fs.readdirSync(dir)) {
      if (!before.has(name)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    }
  } catch {}
}

function createContext({ JSON: json = true } = {}) {
  fs.mkdirSync(RESTORE_STAGING_ROOT, { recursive: true });
  const uploadDir = fs.mkdtempSync(path.join(RESTORE_STAGING_ROOT, 'restore-upload-test-'));
  const uploadPath = path.join(uploadDir, json ? 'backup.json' : 'backup.zip');
  if (json) {
    fs.writeFileSync(uploadPath, JSON.stringify(makeValidBackup()));
  }
  const req = {
    file: { path: uploadPath, originalname: path.basename(uploadPath) },
    user: { id: 1 },
  };
  return { uploadDir, uploadPath, req };
}

async function createZipBackup(uploadPath, withUpload = false) {
  const writer = new ZipWriter(Writable.toWeb(fs.createWriteStream(uploadPath)));
  try {
    await writer.add('backup.json', new TextReader(JSON.stringify(makeValidBackup())));
    if (withUpload) await writer.add('uploads/probe.txt', new TextReader('probe'));
  } finally {
    await writer.close();
  }
}

function makeLock(probeHook) {
  let probes = 0;
  return {
    async probe() {
      probes += 1;
      return probeHook ? await probeHook(probes) : true;
    },
    isHealthy() { return true; },
    async release() {},
  };
}

test('JSON-only restore creates a journal before destructive work and cleans it after success', async () => {
  const ctx = createContext();
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  let journalAtBegin = null;
  let journalAtPostCommitProbe = null;
  let destructiveCalls = 0;
  let record = null;
  let journalPath = null;
  queryHook = ({ upper, executing: active }) => {
    if (!active) return;
    if (/^(BEGIN|DELETE|INSERT|UPDATE|COMMIT)$/.test(upper)) destructiveCalls += 1;
    if (upper === 'BEGIN' && !journalAtBegin) {
      journalAtBegin = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
    }
  };
  const patch = patchPool();
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    executing = true;
    const lock = makeLock((n) => {
      if (n === 3) journalAtPostCommitProbe = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
      return true;
    });
    const result = await record.execute(lock);
    assert.deepEqual(result, { restoredFiles: 0, full: false });
    assert.ok(destructiveCalls > 0);
    assert.ok(journalAtBegin, 'journal must exist before the first destructive transaction query');
    assert.equal(journalAtBegin.status, 'staged');
    assert.equal(journalAtBegin.restoreKind, 'upload-json');
    assert.ok(journalAtBegin.restoreAttemptId);
    assert.ok(journalAtPostCommitProbe, 'journal must remain during post-commit verification');
    assert.equal(journalAtPostCommitProbe.status, 'staged');
    assert.equal(fs.existsSync(record.stagingDir), false);
    assert.equal(fs.existsSync(journalPath), false);
    assert.equal(fs.existsSync(ctx.uploadPath), false);
    assert.deepEqual([...snapshotDir(RESTORE_STAGING_ROOT)].filter((n) => !stagingBefore.has(n)), []);
    assert.deepEqual([...snapshotDir(RESTORE_REPLACED_ROOT)].filter((n) => !replacedBefore.has(n)), []);
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});

test('journal creation failure prevents JSON-only destructive restore work', async () => {
  const ctx = createContext();
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  let destructiveCalls = 0;
  queryHook = ({ upper, executing: active }) => {
    if (active && /^(BEGIN|DELETE|INSERT|UPDATE|COMMIT)$/.test(upper)) destructiveCalls += 1;
  };
  const patch = patchPool();
  let record = null;
  let journalPath = null;
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    fs.mkdirSync(journalPath, { recursive: true });
    executing = true;
    await assert.rejects(
      () => record.execute(makeLock()),
      (err) => err?.status === 503 && /journal could not be created/i.test(String(err?.message || '')),
    );
    assert.equal(destructiveCalls, 0);
    assert.equal(fs.existsSync(record.stagingDir), false);
    assert.deepEqual([...snapshotDir(RESTORE_REPLACED_ROOT)].filter((n) => !replacedBefore.has(n)), []);
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    if (journalPath) fs.rmSync(journalPath, { recursive: true, force: true });
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});

test('failed JSON-only restore retains failed journal and recovery artifacts', async () => {
  const ctx = createContext();
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  let record = null;
  let journalPath = null;
  queryHook = ({ upper, executing: active }) => {
    if (active && upper.startsWith('DELETE FROM ')) throw new Error('boom-delete');
  };
  const patch = patchPool();
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    executing = true;
    await assert.rejects(
      () => record.execute(makeLock()),
      (err) => err?.status === 400 && err?.commitOutcome === 'rolled-back',
    );
    assert.equal(fs.existsSync(record.stagingDir), true);
    assert.equal(fs.existsSync(journalPath), true);
    const journal = readRestoreJournal(record.stagingDir);
    assert.equal(journal.status, 'failed');
    assert.equal(journal.databaseOutcome, 'rolled-back');
    assert.equal(journal.dbCommittedAt, undefined);
    assert.equal(journal.restoreKind, 'upload-json');
    assert.ok(journal.restoreAttemptId);
    assert.match(String(journal.error), /Restore failed/);
    const finding = inspectRestoreRecovery({ source: 'test' }).find((f) => f.recoveryId === path.basename(record.stagingDir));
    assert.ok(finding, 'startup recovery must recognize failed JSON restore journal');
    assert.equal(finding.state, 'failed');
    assert.equal(finding.databaseOutcome, 'rolled-back');
    assert.equal(finding.filesystemOutcome, 'not-started');
    assert.equal(finding.restoreType, 'upload-json');
    assert.equal(finding.restoreAttemptId, journal.restoreAttemptId);
    assert.ok([...snapshotDir(RESTORE_REPLACED_ROOT)].some((n) => !replacedBefore.has(n)));
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});

test('JSON-only restore with failed ROLLBACK reports unknown database outcome', async () => {
  const ctx = createContext();
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  let record = null;
  let journalPath = null;
  queryHook = ({ upper, executing: active }) => {
    if (active && upper.startsWith('DELETE FROM ')) throw new Error('boom-delete');
    if (active && upper === 'ROLLBACK') throw new Error('rollback-failed');
  };
  const patch = patchPool();
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    executing = true;
    await assert.rejects(
      () => record.execute(makeLock()),
      (err) => err?.status === 503 && err?.commitOutcome === 'unknown' && typeof err?.restoreAttemptId === 'string',
    );
    assert.equal(fs.existsSync(record.stagingDir), true);
    assert.equal(fs.existsSync(journalPath), true);
    const journal = readRestoreJournal(record.stagingDir);
    assert.equal(journal.status, 'commit-outcome-unknown');
    assert.equal(journal.databaseOutcome, 'unknown');
    assert.equal(journal.dbCommittedAt, undefined);
    const finding = inspectRestoreRecovery({ source: 'test' }).find((f) => f.recoveryId === path.basename(record.stagingDir));
    assert.ok(finding);
    assert.equal(finding.state, 'commit-outcome-unknown');
    assert.equal(finding.databaseOutcome, 'unknown');
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});

test('unknown JSON-only commit outcome retains recovery journal and attempt identifier', async () => {
  const ctx = createContext();
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  let record = null;
  let journalPath = null;
  queryHook = ({ upper, executing: active }) => {
    if (active && upper === 'COMMIT') throw new Error('commit-ack-lost');
  };
  const patch = patchPool();
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    executing = true;
    await assert.rejects(
      () => record.execute(makeLock()),
      (err) => err?.status === 503 && err?.commitOutcome === 'unknown' && typeof err?.restoreAttemptId === 'string',
    );
    assert.equal(fs.existsSync(record.stagingDir), true);
    assert.equal(fs.existsSync(journalPath), true);
    const journal = readRestoreJournal(record.stagingDir);
    assert.equal(journal.status, 'commit-outcome-unknown');
    assert.equal(journal.databaseOutcome, 'unknown');
    assert.equal(journal.dbCommittedAt, undefined);
    assert.equal(journal.recovery?.dbMayBeRestored, true);
    assert.equal(journal.recovery?.filesystemPromotionStarted, false);
    assert.ok(journal.restoreAttemptId);
    const finding = inspectRestoreRecovery({ source: 'test' }).find((f) => f.recoveryId === path.basename(record.stagingDir));
    assert.ok(finding, 'startup recovery must recognize unknown JSON restore outcome');
    assert.equal(finding.state, 'commit-outcome-unknown');
    assert.equal(finding.databaseOutcome, 'unknown');
    assert.equal(finding.filesystemOutcome, 'not-started');
    assert.equal(finding.restoreType, 'upload-json');
    assert.equal(finding.restoreAttemptId, journal.restoreAttemptId);
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});

test('JSON-only restore lock loss after DB commit marks outcome unknown and retains recovery evidence', async () => {
  const ctx = createContext();
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  let record = null;
  let journalPath = null;
  const patch = patchPool();
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    executing = true;
    await assert.rejects(
      () => record.execute(makeLock((n) => n !== 3)),
      (err) => err?.status === 503 && err?.commitOutcome === 'unknown' && typeof err?.restoreAttemptId === 'string',
    );
    assert.equal(fs.existsSync(record.stagingDir), true);
    assert.equal(fs.existsSync(journalPath), true);
    const journal = readRestoreJournal(record.stagingDir);
    assert.equal(journal.status, 'commit-outcome-unknown');
    assert.equal(journal.databaseOutcome, 'committed');
    assert.ok(journal.dbCommittedAt);
    assert.equal(journal.restoreKind, 'upload-json');
    assert.equal(journal.recovery?.dbMayBeRestored, true);
    assert.equal(journal.recovery?.filesystemPromotionStarted, false);
    assert.ok(journal.restoreAttemptId);
    const finding = inspectRestoreRecovery({ source: 'test' }).find((f) => f.recoveryId === path.basename(record.stagingDir));
    assert.ok(finding, 'startup recovery must recognize lock-lost JSON restore');
    assert.equal(finding.state, 'commit-outcome-unknown');
    assert.equal(finding.databaseOutcome, 'committed');
    assert.equal(finding.filesystemOutcome, 'not-started');
    assert.equal(finding.restoreType, 'upload-json');
    assert.equal(finding.restoreAttemptId, journal.restoreAttemptId);
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});

test('ZIP restore keeps its existing staged, db-committed, completed journal lifecycle', async () => {
  const ctx = createContext({ JSON: false });
  await createZipBackup(ctx.uploadPath);
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  let journalAtBegin = null;
  let journalAtPostCommitProbe = null;
  let record = null;
  let journalPath = null;
  queryHook = ({ upper, executing: active }) => {
    if (active && upper === 'BEGIN' && !journalAtBegin) {
      journalAtBegin = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
    }
  };
  const patch = patchPool();
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    executing = true;
    const lock = makeLock((n) => {
      if (n === 3) journalAtPostCommitProbe = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
      return true;
    });
    const result = await record.execute(lock);
    assert.deepEqual(result, { restoredFiles: 0, full: true });
    assert.equal(journalAtBegin?.status, 'staged');
    assert.equal(journalAtBegin?.databaseOutcome, 'unknown');
    assert.equal(journalAtBegin?.restoreKind, undefined);
    assert.equal(journalAtPostCommitProbe?.status, 'db-committed');
    assert.equal(journalAtPostCommitProbe?.databaseOutcome, 'committed');
    assert.ok(journalAtPostCommitProbe?.dbCommittedAt);
    assert.equal(fs.existsSync(record.stagingDir), false);
    assert.equal(fs.existsSync(journalPath), false);
    assert.deepEqual([...snapshotDir(RESTORE_STAGING_ROOT)].filter((n) => !stagingBefore.has(n)), []);
    assert.deepEqual([...snapshotDir(RESTORE_REPLACED_ROOT)].filter((n) => !replacedBefore.has(n)), []);
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});

test('ZIP restore revalidates persisted staged destinations immediately before promotion', async () => {
  const ctx = createContext({ JSON: false });
  await createZipBackup(ctx.uploadPath, true);
  const stagingBefore = snapshotDir(RESTORE_STAGING_ROOT);
  const replacedBefore = snapshotDir(RESTORE_REPLACED_ROOT);
  const outsideTarget = path.resolve(UPLOAD_DIR, '..', `promotion-escape-${process.pid}-${Date.now()}.txt`);
  let record = null;
  let journalPath = null;
  const patch = patchPool();
  try {
    const confirmation = await prepareUploadRestore(ctx.req);
    record = await getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    assert.ok(record.stagedFiles.length > 0, 'ZIP upload must have staged files');
    journalPath = restoreJournalPath(record.stagingDir);
    queryHook = ({ upper, executing: active }) => {
      if (active && upper === 'COMMIT' && record) {
        // Mutate persisted path after the initial check, immediately before promotion.
        record.stagedFiles[0].dest = outsideTarget;
      }
    };
    executing = true;
    await assert.rejects(
      () => record.execute(makeLock()),
      (err) => err?.status === 400,
    );
    assert.equal(fs.existsSync(outsideTarget), false);
    assert.equal(fs.existsSync(journalPath), true);
    assert.equal(fs.existsSync(record.stagingDir), true);
    const journal = readRestoreJournal(record.stagingDir);
    assert.equal(journal.promoted.length, 0);
    assert.equal(journal.databaseOutcome, 'committed');
    assert.ok(journal.dbCommittedAt);
  } finally {
    executing = false;
    queryHook = null;
    patch.restore();
    cleanupNewEntries(RESTORE_STAGING_ROOT, stagingBefore);
    cleanupNewEntries(RESTORE_REPLACED_ROOT, replacedBefore);
    fs.rmSync(ctx.uploadDir, { recursive: true, force: true });
  }
});
