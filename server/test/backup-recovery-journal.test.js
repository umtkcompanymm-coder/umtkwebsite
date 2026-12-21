import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DOTENV_NO_OVERRIDE = '1';

const {
  configureRestoreRecovery,
  writeRestoreJournal,
  readRestoreJournal,
  restoreJournalPath,
  inspectRestoreRecovery,
} = await import('../src/lib/backupRecovery.js');

const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-journal-staging-'));
const replacedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-journal-replaced-'));
configureRestoreRecovery({ stagingRoot, replacedRoot });

after(() => {
  fs.rmSync(stagingRoot, { recursive: true, force: true });
  fs.rmSync(replacedRoot, { recursive: true, force: true });
});

function uid(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function tmpFilesFor(stageDir) {
  const journalName = path.basename(restoreJournalPath(stageDir));
  return fs.readdirSync(stagingRoot).filter((name) => name.startsWith(`${journalName}.`) && name.endsWith('.tmp'));
}

function removeTmpFilesFor(stageDir) {
  for (const name of tmpFilesFor(stageDir)) {
    try { fs.rmSync(path.join(stagingRoot, name), { force: true }); } catch {}
  }
}

function makeSymlink(target, link, type) {
  try {
    fs.symlinkSync(target, link, type);
    return true;
  } catch (e) {
    if (process.platform === 'win32' && type === 'dir') {
      try { fs.symlinkSync(target, link, 'junction'); return true; } catch {}
    }
    if (e && (e.code === 'EPERM' || e.code === 'ENOSYS' || e.code === 'EEXIST')) return false;
    throw e;
  }
}

test('journal write persists atomically, fsyncs, and reads back compatible JSON', () => {
  const stageDir = path.join(stagingRoot, uid('durable'));
  const first = { status: 'staged', restoreAttemptId: 'attempt-1', stageDir, promoted: [] };
  const journalPath = writeRestoreJournal(stageDir, first);
  assert.equal(journalPath, restoreJournalPath(stageDir));
  assert.deepEqual(readRestoreJournal(stageDir), first);
  assert.deepEqual(tmpFilesFor(stageDir), []);

  const second = { ...first, status: 'completed', completedAt: '2026-12-18T00:00:00.000Z' };
  writeRestoreJournal(stageDir, second);
  assert.deepEqual(readRestoreJournal(stageDir), second);
  assert.deepEqual(tmpFilesFor(stageDir), []);
});

test('startup recovery ignores incomplete temporary journal files', () => {
  const stageDir = path.join(stagingRoot, uid('incomplete-tmp'));
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  const journalPath = writeRestoreJournal(stageDir, { status: 'staged', stageDir, promoted: [] });
  const strayTmp = `${journalPath}.orphan-${process.pid}.tmp`;
  fs.writeFileSync(strayTmp, '{incomplete');
  try {
    const findings = inspectRestoreRecovery({ source: 'rescan' });
    const found = findings.find((f) => f.recoveryId === path.basename(stageDir));
    assert.ok(found);
    assert.equal(found.state, 'staged-database-not-confirmed');
    assert.equal(findings.some((f) => String(f.recoveryId).includes('.tmp')), false);
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.rmSync(journalPath, { force: true });
    fs.rmSync(strayTmp, { force: true });
  }
});

test('journal write rejects paths outside the configured recovery root', () => {
  const outside = path.join(os.tmpdir(), uid('journal-outside'));
  assert.throws(() => writeRestoreJournal(outside, { status: 'staged' }), /outside|configured/i);
  assert.equal(fs.existsSync(`${outside}.json`), false);

  const traversal = path.join(stagingRoot, 'nested', '..', '..', uid('traversal'));
  assert.throws(() => writeRestoreJournal(traversal, { status: 'staged' }), /outside|configured/i);
  assert.equal(fs.existsSync(`${path.resolve(traversal)}.json`), false);

  assert.throws(() => writeRestoreJournal(stagingRoot, { status: 'staged' }), /outside|configured/i);
  assert.equal(fs.existsSync(`${stagingRoot}.json`), false);
});

test('journal write rejects symlinked parent directory escapes', (t) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-journal-symlink-target-'));
  const link = path.join(stagingRoot, uid('symlink-parent'));
  if (!makeSymlink(outside, link, 'dir')) {
    fs.rmSync(outside, { recursive: true, force: true });
    t.skip('symlink creation is not permitted in this environment');
    return;
  }
  try {
    const stageDir = path.join(link, 'stage');
    assert.throws(() => writeRestoreJournal(stageDir, { status: 'staged' }), /outside|configured/i);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally {
    fs.rmSync(link, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('journal write rejects a destination symlink when file symlinks are supported', (t) => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-journal-file-target-'));
  const target = path.join(outside, 'target.json');
  fs.writeFileSync(target, '{}');
  const journalStage = path.join(stagingRoot, uid('symlink-file'));
  const journalPath = restoreJournalPath(journalStage);
  if (!makeSymlink(target, journalPath, 'file')) {
    fs.rmSync(outside, { recursive: true, force: true });
    t.skip('file symlink creation is not permitted in this environment');
    return;
  }
  try {
    const before = fs.readFileSync(target, 'utf8');
    assert.throws(() => writeRestoreJournal(journalStage, { status: 'staged' }), /outside|configured/i);
    assert.equal(fs.readFileSync(target, 'utf8'), before);
  } finally {
    fs.rmSync(journalPath, { force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('journal temp file uses exclusive creation and collision failure is safe', () => {
  const stageDir = path.join(stagingRoot, uid('exclusive'));
  const originalOpen = fs.openSync;
  const collision = new Error('simulated temporary-file collision');
  collision.code = 'EEXIST';
  let seenFlags = null;
  fs.openSync = function patchedOpen(file, flags, mode) {
    if (String(file).endsWith('.tmp')) {
      seenFlags = flags;
      throw collision;
    }
    return originalOpen.call(fs, file, flags, mode);
  };
  try {
    assert.throws(() => writeRestoreJournal(stageDir, { status: 'staged' }), (err) => err === collision);
    assert.ok(Number.isInteger(seenFlags));
    assert.ok((seenFlags & fs.constants.O_CREAT) !== 0);
    assert.ok((seenFlags & fs.constants.O_EXCL) !== 0);
    assert.ok((seenFlags & fs.constants.O_WRONLY) !== 0);
    if (fs.constants.O_NOFOLLOW) assert.ok((seenFlags & fs.constants.O_NOFOLLOW) !== 0);
    assert.equal(fs.existsSync(restoreJournalPath(stageDir)), false);
    assert.deepEqual(tmpFilesFor(stageDir), []);
  } finally {
    fs.openSync = originalOpen;
  }
});

test('journal write failure and temp fsync failure clean up temporary files', () => {
  const writeError = new Error('simulated temp write failure');
  const writeStage = path.join(stagingRoot, uid('write-fail'));
  const originalWrite = fs.writeFileSync;
  fs.writeFileSync = function patchedWrite(target, ...args) {
    if (typeof target === 'number') throw writeError;
    return originalWrite.call(fs, target, ...args);
  };
  try {
    assert.throws(() => writeRestoreJournal(writeStage, { status: 'staged' }), (err) => err === writeError);
  } finally {
    fs.writeFileSync = originalWrite;
  }
  assert.equal(fs.existsSync(restoreJournalPath(writeStage)), false);
  assert.deepEqual(tmpFilesFor(writeStage), []);

  const fsyncError = new Error('simulated temp fsync failure');
  const fsyncStage = path.join(stagingRoot, uid('fsync-fail'));
  const originalFsync = fs.fsyncSync;
  fs.fsyncSync = function patchedFsync() { throw fsyncError; };
  try {
    assert.throws(() => writeRestoreJournal(fsyncStage, { status: 'staged' }), (err) => err === fsyncError);
  } finally {
    fs.fsyncSync = originalFsync;
  }
  assert.equal(fs.existsSync(restoreJournalPath(fsyncStage)), false);
  assert.deepEqual(tmpFilesFor(fsyncStage), []);
});

test('journal rename failure cleans up and preserves the original error when cleanup fails', () => {
  const stageDir = path.join(stagingRoot, uid('rename-fail'));
  const renameError = new Error('simulated rename failure');
  const cleanupError = new Error('simulated cleanup failure');
  const originalRename = fs.renameSync;
  const originalUnlink = fs.unlinkSync;
  const journalPrefix = `${path.basename(restoreJournalPath(stageDir))}.`;
  fs.renameSync = function patchedRename(from, to) {
    if (String(from).includes(journalPrefix) && String(from).endsWith('.tmp')) throw renameError;
    return originalRename.call(fs, from, to);
  };
  fs.unlinkSync = function patchedUnlink(file) {
    if (String(file).includes(journalPrefix) && String(file).endsWith('.tmp')) throw cleanupError;
    return originalUnlink.call(fs, file);
  };
  try {
    assert.throws(
      () => writeRestoreJournal(stageDir, { status: 'staged' }),
      (err) => err === renameError && err.cleanupError === cleanupError,
    );
  } finally {
    fs.renameSync = originalRename;
    fs.unlinkSync = originalUnlink;
    removeTmpFilesFor(stageDir);
  }
  assert.equal(fs.existsSync(restoreJournalPath(stageDir)), false);
  assert.deepEqual(tmpFilesFor(stageDir), []);
});

test('directory fsync skips explicit unsupported platform errors but fails other I/O errors', () => {
  const stageDir = path.join(stagingRoot, uid('dir-fsync-unsupported'));
  const originalOpen = fs.openSync;
  const unsupported = new Error('directory fsync unsupported');
  unsupported.code = 'EINVAL';
  fs.openSync = function patchedOpen(file, flags, mode) {
    if (String(file) === path.resolve(stagingRoot) && !String(file).endsWith('.tmp')) throw unsupported;
    return originalOpen.call(fs, file, flags, mode);
  };
  try {
    const journalPath = writeRestoreJournal(stageDir, { status: 'completed' });
    assert.equal(fs.existsSync(journalPath), true);
    fs.rmSync(journalPath, { force: true });
  } finally {
    fs.openSync = originalOpen;
  }

  const ioStage = path.join(stagingRoot, uid('dir-fsync-io'));
  const ioError = new Error('simulated directory fsync I/O error');
  ioError.code = 'EIO';
  fs.openSync = function patchedOpenIo(file, flags, mode) {
    if (String(file) === path.resolve(stagingRoot) && !String(file).endsWith('.tmp')) throw ioError;
    return originalOpen.call(fs, file, flags, mode);
  };
  try {
    assert.throws(() => writeRestoreJournal(ioStage, { status: 'completed' }), (err) => err === ioError);
    assert.equal(fs.existsSync(restoreJournalPath(ioStage)), true);
  } finally {
    fs.openSync = originalOpen;
    fs.rmSync(restoreJournalPath(ioStage), { force: true });
  }
});
