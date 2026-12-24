import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'path';
import crypto from 'crypto';
import {
  RESTORE_STAGING_ROOT,
  RESTORE_REPLACED_ROOT,
  inspectRestoreRecovery,
  getLastRestoreRecoveryFindings,
  getLastRestoreRecoveryScan,
} from '../src/routes/backup.js';

function uid(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

function rm(...paths) {
  for (const p of paths) {
    try { fs.rmSync(p, { recursive: true, force: true }); } catch {}
  }
}

function makeSymlink(target, link, type) {
  try {
    fs.symlinkSync(target, link, type);
    return true;
  } catch (e) {
    if (process.platform === 'win32' && type === 'dir') {
      try {
        fs.symlinkSync(target, link, 'junction');
        return true;
      } catch {}
    }
    if (e && (e.code === 'EPERM' || e.code === 'ENOSYS' || e.code === 'EEXIST')) return false;
    throw e;
  }
}

test('ordinary restore journal and staging directory are still reported', () => {
  const id = uid('ordinary');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'staged',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found, 'valid staging directory should be reported');
    assert.equal(found.state, 'staged-database-not-confirmed');
  } finally {
    rm(stageDir, journalPath);
  }
});

test('symlinked journal file is rejected without reading its target', (t) => {
  const id = uid('symlinkjournal');
  const target = path.join(os.tmpdir(), `${id}.target.json`);
  const link = path.join(RESTORE_STAGING_ROOT, `${id}.json`);
  fs.writeFileSync(target, JSON.stringify({ status: 'completed', createdAt: '2026-01-01T00:00:00.000Z' }));
  if (!makeSymlink(target, link, 'file')) {
    rm(target);
    t.skip('symlink creation is not permitted in this environment');
    return;
  }
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found, 'rejected symlink should be reported');
    assert.equal(found.state, 'rejected-symlink');
  } finally {
    rm(link, target);
  }
});

test('symlinked staging directory is rejected', (t) => {
  const id = uid('symlinkdir');
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-target-'));
  const link = path.join(RESTORE_STAGING_ROOT, id);
  if (!makeSymlink(target, link, 'dir')) {
    rm(target);
    t.skip('symlink creation is not permitted in this environment');
    return;
  }
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found, 'rejected symlink directory should be reported');
    assert.equal(found.state, 'rejected-symlink');
  } finally {
    rm(link, target);
  }
});

test('journal with symlinked replaced directory is rejected', (t) => {
  const id = uid('symlinkreplaced');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'replaced-target-'));
  const badReplaced = path.join(RESTORE_REPLACED_ROOT, uid('badreplaced'));
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  if (!makeSymlink(target, badReplaced, 'dir')) {
    rm(stageDir, journalPath, target);
    t.skip('symlink creation is not permitted in this environment');
    return;
  }
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'staged',
    createdAt: '2026-01-01T00:00:00.000Z',
    stageDir,
    replacedDir: badReplaced,
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found, 'journal with unsafe replaced path should be reported');
    assert.equal(found.state, 'invalid-journal-paths');
  } finally {
    rm(stageDir, journalPath, badReplaced, target);
  }
});

test('journal with symlinked parent component is rejected', (t) => {
  const id = uid('symlinkparent');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'outside-parent-'));
  const parentLink = path.join(RESTORE_STAGING_ROOT, uid('parentlink'));
  const unsafeStageDir = path.join(parentLink, 'child');
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  if (!makeSymlink(outside, parentLink, 'dir')) {
    rm(stageDir, journalPath, outside);
    t.skip('symlink creation is not permitted in this environment');
    return;
  }
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'staged',
    createdAt: '2026-01-01T00:00:00.000Z',
    stageDir: unsafeStageDir,
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found, 'journal with symlinked parent should be reported');
    assert.equal(found.state, 'invalid-journal-paths');
  } finally {
    rm(stageDir, journalPath, parentLink, outside);
  }
});

test('malformed journal does not stop later valid journals from being scanned', () => {
  const badId = uid('badjson');
  const goodId = uid('goodjson');
  const badJournal = path.join(RESTORE_STAGING_ROOT, `${badId}.json`);
  const goodStage = path.join(RESTORE_STAGING_ROOT, goodId);
  const goodJournal = `${goodStage}.json`;
  fs.writeFileSync(badJournal, '{not valid json');
  fs.mkdirSync(goodStage, { recursive: true, mode: 0o700 });
  fs.writeFileSync(goodJournal, JSON.stringify({
    status: 'staged',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery();
    const bad = findings.find((f) => f.recoveryId === badId);
    const good = findings.find((f) => f.recoveryId === goodId);
    assert.ok(bad, 'malformed journal should be reported');
    assert.match(bad.state, /malformed-journal/);
    assert.ok(good, 'valid journal after malformed entry should still be reported');
    assert.equal(good.state, 'staged-database-not-confirmed');
  } finally {
    rm(badJournal, goodStage, goodJournal);
  }
});

test('scan does not modify or delete artifacts', () => {
  const id = uid('readonly');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(stageDir, 'file.txt'), 'keep');
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'promoting',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: ['file.txt'],
  }));
  const before = {
    stageExists: fs.existsSync(stageDir),
    journalExists: fs.existsSync(journalPath),
    content: fs.readFileSync(path.join(stageDir, 'file.txt'), 'utf8'),
  };
  try {
    inspectRestoreRecovery();
    const after = {
      stageExists: fs.existsSync(stageDir),
      journalExists: fs.existsSync(journalPath),
      content: fs.readFileSync(path.join(stageDir, 'file.txt'), 'utf8'),
    };
    assert.deepEqual(after, before);
  } finally {
    rm(stageDir, journalPath);
  }
});

test('repeated scans remain safe and consistent', () => {
  const id = uid('repeat');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'failed',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: [],
  }));
  try {
    const first = inspectRestoreRecovery().find((f) => f.recoveryId === id);
    const second = inspectRestoreRecovery().find((f) => f.recoveryId === id);
    assert.ok(first);
    assert.ok(second);
    assert.deepEqual(second, first);
  } finally {
    rm(stageDir, journalPath);
  }
});

test('explicit rescan reports fresh scan metadata', () => {
  const id = uid('rescanmeta');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'failed',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery({ source: 'rescan' });
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found);
    const scan = getLastRestoreRecoveryScan();
    assert.equal(scan.source, 'rescan');
    assert.equal(scan.status, 'success');
    assert.ok(scan.scannedAt);
  } finally {
    rm(stageDir, journalPath);
  }
});

test('a newly added artifact is visible after an explicit rescan', () => {
  const id = uid('newartifact');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  try {
    const before = getLastRestoreRecoveryFindings().some((f) => f.recoveryId === id);
    assert.equal(before, false);
    fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(journalPath, JSON.stringify({
      status: 'staged',
      createdAt: '2026-01-01T00:00:00.000Z',
      promoted: [],
    }));
    const findings = inspectRestoreRecovery({ source: 'rescan' });
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found, 'new artifact should appear after rescan');
    assert.equal(found.state, 'staged-database-not-confirmed');
  } finally {
    rm(stageDir, journalPath);
  }
});

test('failed rescan does not replace the last successful findings', () => {
  const id = uid('failedrescan');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'failed',
    createdAt: '2026-01-01T00:00:00.000Z',
    stageDir,
    promoted: [],
  }));
  try {
    inspectRestoreRecovery({ source: 'rescan' });
    const successfulCount = getLastRestoreRecoveryFindings().length;
    const originalRelative = path.relative;
    path.relative = () => { throw new Error('forced rescan failure'); };
    try {
      inspectRestoreRecovery({ source: 'rescan' });
    } finally {
      path.relative = originalRelative;
    }
    const scan = getLastRestoreRecoveryScan();
    assert.equal(scan.status, 'failed');
    assert.equal(getLastRestoreRecoveryFindings().length, successfulCount);
  } finally {
    rm(stageDir, journalPath);
  }
});

test('repeated explicit rescans remain safe', () => {
  const id = uid('repeatrescan');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'failed',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: [],
  }));
  try {
    const first = inspectRestoreRecovery({ source: 'rescan' });
    const second = inspectRestoreRecovery({ source: 'rescan' });
    const firstFound = first.find((f) => f.recoveryId === id);
    const secondFound = second.find((f) => f.recoveryId === id);
    assert.ok(firstFound);
    assert.ok(secondFound);
    assert.deepEqual(secondFound, firstFound);
    assert.equal(getLastRestoreRecoveryScan().status, 'success');
  } finally {
    rm(stageDir, journalPath);
  }
});

test('restore-recovery route source preserves router-level auth and permission', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'routes', 'backup.js'), 'utf8');
  assert.match(src, /router\.use\(requireAuth, requirePerm\('backup\.manage'\)\)/);
  assert.match(src, /router\.get\('\/restore-recovery'/);
  assert.match(src, /router\.post\('\/restore-recovery\/rescan'/);
});

test('rescan endpoint source does not accept caller-supplied roots', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src', 'routes', 'backup.js'), 'utf8');
  assert.match(src, /router\.post\('\/restore-recovery\/rescan', \(_req, res\) =>/);
  assert.doesNotMatch(src, /req\.body\?\.(root|path|dir)/);
});

test('startup scan classifies every supported journal state', () => {
  const statuses = [
    ['completed', 'completed-with-retained-artifacts'],
    ['staged', 'staged-database-not-confirmed'],
    ['db-committed', 'database-committed-promotion-not-started'],
    ['promoting', 'promotion-interrupted-or-in-progress'],
    ['failed-lock-lost-after-db-commit', 'database-committed-promotion-not-started-lock-lost'],
    ['failed-lock-lost-during-promotion', 'promotion-interrupted-lock-lost'],
    ['failed-rollback-incomplete-lock-lost', 'rollback-incomplete-lock-lost'],
    ['failed-rollback-incomplete', 'rollback-incomplete'],
    ['failed-rolled-back', 'failed-rolled-back-artifacts-retained'],
    ['failed', 'failed'],
    ['', 'legacy-journal-without-status'],
    ['unknown-state', 'unrecognized-journal-state'],
  ];
  const created = [];
  try {
    for (const [status, expected] of statuses) {
      const id = uid(`state-${status || 'empty'}`);
      const stageDir = path.join(RESTORE_STAGING_ROOT, id);
      const journalPath = `${stageDir}.json`;
      fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(journalPath, JSON.stringify({
        status,
        createdAt: '2026-01-01T00:00:00.000Z',
        stageDir,
        promoted: [],
      }));
      created.push(stageDir, journalPath);
    }
    const findings = inspectRestoreRecovery();
    for (const [status, expected] of statuses) {
      const idPrefix = `state-${status || 'empty'}`;
      const found = findings.find((f) => f.recoveryId.startsWith(idPrefix));
      assert.ok(found, `missing finding for ${status || '<empty>'}`);
      assert.equal(found.state, expected, `wrong state for ${status || '<empty>'}`);
    }
  } finally {
    rm(...created);
  }
});

test('malformed and unreadable entries do not stop valid entries', () => {
  const badId = uid('unreadable');
  const goodId = uid('goodafterunreadable');
  const badPath = path.join(RESTORE_STAGING_ROOT, `${badId}.json`);
  const goodStage = path.join(RESTORE_STAGING_ROOT, goodId);
  const goodJournal = `${goodStage}.json`;
  fs.writeFileSync(badPath, '{not valid json');
  fs.mkdirSync(goodStage, { recursive: true, mode: 0o700 });
  fs.writeFileSync(goodJournal, JSON.stringify({
    status: 'staged',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: [],
  }));
  const originalLstat = fs.lstatSync;
  fs.lstatSync = (p) => {
    if (String(p) === badPath) throw new Error('forced unreadable entry');
    return originalLstat(p);
  };
  try {
    const findings = inspectRestoreRecovery();
    const bad = findings.find((f) => f.recoveryId === `${badId}.json`);
    const good = findings.find((f) => f.recoveryId === goodId);
    assert.ok(bad);
    assert.equal(bad.state, 'unreadable-entry');
    assert.ok(good);
    assert.equal(good.state, 'staged-database-not-confirmed');
  } finally {
    fs.lstatSync = originalLstat;
    rm(badPath, goodStage, goodJournal);
  }
});

test('missing configured staging root is handled safely', () => {
  const originalExists = fs.existsSync;
  fs.existsSync = (p) => {
    if (p === RESTORE_STAGING_ROOT) return false;
    return originalExists(p);
  };
  try {
    const findings = inspectRestoreRecovery();
    assert.deepEqual(findings, []);
    const scan = getLastRestoreRecoveryScan();
    assert.equal(scan.status, 'success');
  } finally {
    fs.existsSync = originalExists;
  }
});

test('crash after database commit is classified as operator recovery', () => {
  const id = uid('dbcommitted');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(stageDir, 'staged.txt'), 'keep');
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'db-committed',
    createdAt: '2026-01-01T00:00:00.000Z',
    dbCommittedAt: '2026-01-01T00:00:01.000Z',
    stageDir,
    promoted: [],
  }));
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found);
    assert.equal(found.state, 'database-committed-promotion-not-started');
    assert.equal(found.databaseOutcome, 'committed');
    assert.equal(found.filesystemOutcome, 'not-started');
    assert.equal(found.originalMediaRestored, null);
    assert.equal(found.stagingArtifactsRetained, true);
    assert.ok(fs.existsSync(stageDir));
    assert.equal(fs.readFileSync(path.join(stageDir, 'staged.txt'), 'utf8'), 'keep');
    assert.ok(fs.existsSync(journalPath));
  } finally {
    rm(stageDir, journalPath);
  }
});

test('legacy journal with missing optional properties is classified safely', () => {
  const id = uid('legacy');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(journalPath, JSON.stringify({ status: '' }));
  const before = fs.readFileSync(journalPath, 'utf8');
  try {
    const findings = inspectRestoreRecovery();
    const found = findings.find((f) => f.recoveryId === id);
    assert.ok(found);
    assert.equal(found.state, 'legacy-journal-without-status');
    assert.equal(found.databaseOutcome, 'unknown');
    assert.equal(found.filesystemOutcome, 'unknown');
    assert.equal(found.legacy, true);
    assert.equal(found.createdAt, null);
    assert.equal(found.promotedCount, 0);
    const after = fs.readFileSync(journalPath, 'utf8');
    assert.equal(after, before);
  } finally {
    rm(stageDir, journalPath);
  }
});

test('repeated startup scans do not modify recovery artifacts', () => {
  const id = uid('repeatreadonly');
  const stageDir = path.join(RESTORE_STAGING_ROOT, id);
  const journalPath = `${stageDir}.json`;
  fs.mkdirSync(stageDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(stageDir, 'file.txt'), 'keep');
  fs.writeFileSync(journalPath, JSON.stringify({
    status: 'promoting',
    createdAt: '2026-01-01T00:00:00.000Z',
    promoted: ['file.txt'],
  }));
  const before = {
    stageExists: fs.existsSync(stageDir),
    journalExists: fs.existsSync(journalPath),
    content: fs.readFileSync(path.join(stageDir, 'file.txt'), 'utf8'),
    journal: fs.readFileSync(journalPath, 'utf8'),
  };
  try {
    inspectRestoreRecovery();
    inspectRestoreRecovery();
    const after = {
      stageExists: fs.existsSync(stageDir),
      journalExists: fs.existsSync(journalPath),
      content: fs.readFileSync(path.join(stageDir, 'file.txt'), 'utf8'),
      journal: fs.readFileSync(journalPath, 'utf8'),
    };
    assert.deepEqual(after, before);
  } finally {
    rm(stageDir, journalPath);
  }
});
