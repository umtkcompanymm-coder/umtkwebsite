import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DOTENV_NO_OVERRIDE = '1';

const store = await import('../src/lib/restoreConfirmations.js');

function makeRoots() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-restore-confirm-paths-'));
  const roots = {
    base,
    uploadRoot: path.join(base, 'uploads'),
    stagingRoot: path.join(base, 'staging'),
    replacedRoot: path.join(base, 'replaced'),
    backupRoot: path.join(base, 'backups'),
  };
  for (const key of ['uploadRoot', 'stagingRoot', 'replacedRoot', 'backupRoot']) {
    fs.mkdirSync(roots[key], { recursive: true, mode: 0o700 });
  }
  store.configureRestoreConfirmations(roots);
  return roots;
}

function uploadPlan(roots, overrides = {}) {
  const stagingDir = fs.mkdtempSync(path.join(roots.stagingRoot, 'stage-'));
  const stagedPath = path.join(stagingDir, 'upload.zip');
  fs.writeFileSync(stagedPath, 'zip');
  const stagePath = path.join(stagingDir, 'file.txt');
  fs.writeFileSync(stagePath, 'data');
  const dest = path.join(roots.uploadRoot, 'file.txt');
  return {
    restoreKind: 'upload',
    backupId: null,
    stagedPath,
    stagingDir,
    replacedDir: null,
    originalName: 'upload.zip',
    stagedFiles: [{ rel: 'file.txt', stagePath, dest, size: 4 }],
    ...overrides,
  };
}

test('traversal in stagedPath is rejected', () => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  plan.stagedPath = path.join(plan.stagingDir, '..', 'outside.zip');
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 400);
});

test('staged upload outside its staging directory is rejected and not deleted', () => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  const outsideStaging = path.join(roots.uploadRoot, 'live-upload.zip');
  fs.writeFileSync(outsideStaging, 'live');
  plan.stagedPath = outsideStaging;
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 400);
  assert.equal(fs.existsSync(outsideStaging), true);
});

test('symlinked stagedPath is rejected', (t) => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  const outside = path.join(roots.base, 'outside.zip');
  fs.writeFileSync(outside, 'zip');
  const link = path.join(plan.stagingDir, 'link.zip');
  try {
    fs.symlinkSync(outside, link, 'file');
  } catch (e) {
    t.skip(`symlink not supported on this platform: ${e.code || e.message}`);
    return;
  }
  plan.stagedPath = link;
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 400);
});

test('traversal in stagedFiles.stagePath is rejected', () => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  plan.stagedFiles[0].stagePath = path.join(plan.stagingDir, '..', 'escape.txt');
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 400);
});

test('traversal in stagedFiles.dest is rejected', () => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  plan.stagedFiles[0].dest = path.join(roots.uploadRoot, '..', 'escape.txt');
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 400);
  plan.stagedFiles[0].dest = path.join(roots.uploadRoot, 'file.txt');
  plan.stagedFiles[0].rel = '../escape.txt';
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 400);
});

test('wrong replacedDir root is rejected', () => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  plan.replacedDir = path.join(roots.stagingRoot, 'wrong-root');
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 400);
  plan.replacedDir = path.join(roots.replacedRoot, 'ok-replaced');
  assert.equal(store.validateRestorePlanPaths(plan), true);
});

test('empty or unconfigured required roots fail closed', () => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  store.configureRestoreConfirmations({ uploadRoot: '' });
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 503);
  store.configureRestoreConfirmations({ uploadRoot: roots.uploadRoot, stagingRoot: '' });
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 503);
  store.configureRestoreConfirmations({ stagingRoot: roots.stagingRoot, replacedRoot: '' });
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 503);
  store.configureRestoreConfirmations({ replacedRoot: roots.replacedRoot, backupRoot: '' });
  assert.throws(() => store.validateRestorePlanPaths({
    restoreKind: 'by-id', backupId: 1, stagingDir: plan.stagingDir, stagedFiles: [], originalName: 'backup.json',
  }), (e) => e.status === 503);
  store.configureRestoreConfirmations(roots);
});

test('unsafe paths are rejected before token persistence/consumption', async () => {
  const roots = makeRoots();
  const plan = uploadPlan(roots);
  plan.stagedPath = path.join(plan.stagingDir, '..', 'outside.zip');
  await assert.rejects(
    () => store.issueRestoreConfirmation({ userId: 1, ...plan }),
    (e) => e.status === 400
  );
});

test('by-ID backup filename and backup id are validated', () => {
  const roots = makeRoots();
  const stagingDir = fs.mkdtempSync(path.join(roots.stagingRoot, 'byid-'));
  fs.writeFileSync(path.join(roots.backupRoot, 'backup.json'), '{}');
  const valid = { restoreKind: 'by-id', backupId: 3, stagingDir, stagedPath: null, replacedDir: null, stagedFiles: [], originalName: 'backup.json' };
  assert.equal(store.validateRestorePlanPaths(valid), true);
  assert.throws(() => store.validateRestorePlanPaths({ ...valid, originalName: '../backup.json' }), (e) => e.status === 400);
  assert.throws(() => store.validateRestorePlanPaths({ ...valid, backupId: null }), (e) => e.status === 400);
  assert.throws(() => store.validateRestorePlanPaths({ ...valid, stagedPath: path.join(roots.uploadRoot, 'x.zip') }), (e) => e.status === 400);
});

test('symlinked configured root is rejected', (t) => {
  const roots = makeRoots();
  const linkRoot = path.join(roots.base, 'staging-link');
  try {
    fs.symlinkSync(roots.stagingRoot, linkRoot, 'dir');
  } catch (e) {
    t.skip(`symlink not supported on this platform: ${e.code || e.message}`);
    return;
  }
  store.configureRestoreConfirmations({ stagingRoot: linkRoot });
  const plan = uploadPlan(roots);
  assert.throws(() => store.validateRestorePlanPaths(plan), (e) => e.status === 503);
  store.configureRestoreConfirmations(roots);
});

test('shared storage requirement fails closed unless explicitly configured', () => {
  assert.equal(store.assertSharedRestoreStorageConfigured({}), false);
  assert.throws(
    () => store.assertSharedRestoreStorageConfigured({ MULTI_INSTANCE: '1', UPLOAD_DIR: '/uploads' }),
    (e) => e.status === 503 && /RESTORE_STAGING_ROOT/.test(e.message)
  );
  assert.throws(
    () => store.assertSharedRestoreStorageConfigured({ RESTORE_REQUIRE_SHARED_STORAGE: '1' }),
    (e) => e.status === 503 && /UPLOAD_DIR/.test(e.message)
  );
  assert.equal(store.assertSharedRestoreStorageConfigured({
    RESTORE_REQUIRE_SHARED_STORAGE: '1',
    UPLOAD_DIR: '/shared/uploads',
    BACKUP_DIR: '/shared/backups',
    RESTORE_STAGING_ROOT: '/shared/restore-staging',
    RESTORE_REPLACED_ROOT: '/shared/restore-replaced',
  }), true);
});
