import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DOTENV_NO_OVERRIDE = '1';

const { resetDataHandler, resolveSafeBackupPath } = await import('../src/lib/backupReset.js');
const { pool } = await import('../src/db.js');

let backupRows = [];

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

function patchPool() {
  const originalConnect = pool.connect.bind(pool);
  const originalQuery = pool.query.bind(pool);
  pool.connect = async () => ({
    release() {},
    async query(sql) {
      const text = String(sql);
      if (text.includes('SELECT filename FROM backups')) {
        return { rows: backupRows.map((filename) => ({ filename })) };
      }
      return { rows: [] };
    },
  });
  pool.query = async () => ({ rows: [] });
  return {
    restore() {
      pool.connect = originalConnect;
      pool.query = originalQuery;
    },
  };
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

test('reset backup path helper accepts a real file inside the backup root', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-reset-valid-'));
  try {
    const file = path.join(root, 'valid.json');
    fs.writeFileSync(file, '{}');
    assert.equal(resolveSafeBackupPath(root, 'valid.json'), file);
    assert.equal(resolveSafeBackupPath(root, 'missing.json'), path.join(root, 'missing.json'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reset deletes a valid backup file inside the configured root', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-reset-handler-'));
  const patch = patchPool();
  try {
    const file = path.join(root, 'keep-reset.json');
    fs.writeFileSync(file, '{}');
    backupRows = ['keep-reset.json'];
    const req = { body: { scopes: ['logs'] }, user: { id: 1 } };
    const res = makeRes();
    await resetDataHandler(req, res, { backupDir: root });
    assert.equal(res.statusCode, 200);
    assert.equal(fs.existsSync(file), false);
  } finally {
    backupRows = [];
    patch.restore();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('reset rejects sibling prefix paths, traversal, and absolute paths outside the root', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-reset-parent-'));
  const root = path.join(parent, 'backups');
  const sibling = path.join(parent, 'backups-sibling');
  fs.mkdirSync(root);
  fs.mkdirSync(sibling);
  const safeInside = path.join(root, 'valid.json');
  fs.mkdirSync(path.join(root, 'sub'));
  fs.writeFileSync(safeInside, '{}');
  const siblingVictim = path.join(sibling, 'victim.txt');
  const outsideVictim = path.join(parent, 'outside.txt');
  fs.writeFileSync(siblingVictim, 'keep-sibling');
  fs.writeFileSync(outsideVictim, 'keep-outside');
  backupRows = [
    '../backups-sibling/victim.txt',
    '../outside.txt',
    outsideVictim,
    'sub/../valid.json',
  ];
  const patch = patchPool();
  try {
    assert.equal(resolveSafeBackupPath(root, '../backups-sibling/victim.txt'), null);
    assert.equal(resolveSafeBackupPath(root, '../outside.txt'), null);
    assert.equal(resolveSafeBackupPath(root, outsideVictim), null);
    assert.equal(resolveSafeBackupPath(root, 'sub/../valid.json'), null);
    const req = { body: { scopes: ['logs'] }, user: { id: 1 } };
    const res = makeRes();
    await resetDataHandler(req, res, { backupDir: root });
    assert.equal(res.statusCode, 200);
    assert.equal(fs.existsSync(siblingVictim), true);
    assert.equal(fs.existsSync(outsideVictim), true);
    assert.equal(fs.existsSync(safeInside), true);
  } finally {
    backupRows = [];
    patch.restore();
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('reset rejects a symlinked backup root that points elsewhere', async (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-reset-symlink-root-'));
  const realRoot = path.join(parent, 'real-backups');
  const linkedRoot = path.join(parent, 'backups');
  fs.mkdirSync(realRoot);
  const victim = path.join(realRoot, 'victim.json');
  fs.writeFileSync(victim, 'keep-root-symlink');
  if (!makeSymlink(realRoot, linkedRoot, 'dir')) {
    fs.rmSync(parent, { recursive: true, force: true });
    t.skip('symlink creation is not permitted in this environment');
    return;
  }
  backupRows = ['victim.json'];
  const patch = patchPool();
  try {
    assert.equal(resolveSafeBackupPath(linkedRoot, 'victim.json'), null);
    const req = { body: { scopes: ['logs'] }, user: { id: 1 } };
    const res = makeRes();
    await resetDataHandler(req, res, { backupDir: linkedRoot });
    assert.equal(res.statusCode, 200);
    assert.equal(fs.existsSync(victim), true);
  } finally {
    backupRows = [];
    patch.restore();
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('reset rejects a symlinked directory inside the backup root that escapes the root', async (t) => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-reset-symlink-'));
  const root = path.join(parent, 'backups');
  const outside = path.join(parent, 'outside');
  fs.mkdirSync(root);
  fs.mkdirSync(outside);
  const victim = path.join(outside, 'victim.txt');
  fs.writeFileSync(victim, 'keep-symlink');
  const link = path.join(root, 'linkdir');
  if (!makeSymlink(outside, link, 'dir')) {
    fs.rmSync(parent, { recursive: true, force: true });
    t.skip('symlink creation is not permitted in this environment');
    return;
  }
  backupRows = ['linkdir/victim.txt'];
  const patch = patchPool();
  try {
    assert.equal(resolveSafeBackupPath(root, 'linkdir/victim.txt'), null);
    const req = { body: { scopes: ['logs'] }, user: { id: 1 } };
    const res = makeRes();
    await resetDataHandler(req, res, { backupDir: root });
    assert.equal(res.statusCode, 200);
    assert.equal(fs.existsSync(victim), true);
  } finally {
    backupRows = [];
    patch.restore();
    fs.rmSync(parent, { recursive: true, force: true });
  }
});
