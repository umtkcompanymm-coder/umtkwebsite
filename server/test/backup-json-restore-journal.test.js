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

function patchPool() {
  const originalConnect = pool.connect.bind(pool);
  const originalQuery = pool.query.bind(pool);
  pool.connect = async () => makeFakeClient();
  pool.query = async () => ({ rows: [] });
  return {
    restore() {
      pool.connect = originalConnect;
      pool.query = originalQuery;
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
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-restore-upload-'));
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

async function createZipBackup(uploadPath) {
  const writer = new ZipWriter(Writable.toWeb(fs.createWriteStream(uploadPath)));
  try {
    await writer.add('backup.json', new TextReader(JSON.stringify(makeValidBackup())));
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
    record = getValidRestoreConfirmation(confirmation.confirmationToken, 1);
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
    record = getValidRestoreConfirmation(confirmation.confirmationToken, 1);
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
    record = getValidRestoreConfirmation(confirmation.confirmationToken, 1);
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
    assert.equal(journal.restoreKind, 'upload-json');
    assert.ok(journal.restoreAttemptId);
    assert.match(String(journal.error), /Restore failed/);
    const finding = inspectRestoreRecovery({ source: 'test' }).find((f) => f.recoveryId === path.basename(record.stagingDir));
    assert.ok(finding, 'startup recovery must recognize failed JSON restore journal');
    assert.equal(finding.state, 'failed');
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
    record = getValidRestoreConfirmation(confirmation.confirmationToken, 1);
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
    assert.equal(journal.recovery?.dbMayBeRestored, true);
    assert.equal(journal.recovery?.filesystemPromotionStarted, false);
    assert.ok(journal.restoreAttemptId);
    const finding = inspectRestoreRecovery({ source: 'test' }).find((f) => f.recoveryId === path.basename(record.stagingDir));
    assert.ok(finding, 'startup recovery must recognize unknown JSON restore outcome');
    assert.equal(finding.state, 'commit-outcome-unknown');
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
    record = getValidRestoreConfirmation(confirmation.confirmationToken, 1);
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
    assert.equal(journal.restoreKind, 'upload-json');
    assert.equal(journal.recovery?.dbMayBeRestored, true);
    assert.equal(journal.recovery?.filesystemPromotionStarted, false);
    assert.ok(journal.restoreAttemptId);
    const finding = inspectRestoreRecovery({ source: 'test' }).find((f) => f.recoveryId === path.basename(record.stagingDir));
    assert.ok(finding, 'startup recovery must recognize lock-lost JSON restore');
    assert.equal(finding.state, 'commit-outcome-unknown');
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
    record = getValidRestoreConfirmation(confirmation.confirmationToken, 1);
    journalPath = restoreJournalPath(record.stagingDir);
    executing = true;
    const lock = makeLock((n) => {
      if (n === 3) journalAtPostCommitProbe = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
      return true;
    });
    const result = await record.execute(lock);
    assert.deepEqual(result, { restoredFiles: 0, full: true });
    assert.equal(journalAtBegin?.status, 'staged');
    assert.equal(journalAtBegin?.restoreKind, undefined);
    assert.equal(journalAtPostCommitProbe?.status, 'db-committed');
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
