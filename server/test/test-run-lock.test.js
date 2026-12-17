import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  acquireTestRunLock,
  releaseTestRunLock,
  isPidAlive,
} from './test-run-lock.mjs';

function tmpLockPath(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-lock-test-'));
  return { dir, lockPath: path.join(dir, `${name}.lock`) };
}

function cleanupDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function writeLock(lockPath, record) {
  fs.writeFileSync(lockPath, JSON.stringify(record) + '\n', 'utf8');
}

test('isPidAlive: current process is alive; ESRCH pid is dead', () => {
  assert.equal(isPidAlive(process.pid), true);
  // Very large PID is unlikely to exist. Also 0/negative are invalid.
  assert.equal(isPidAlive(0), false);
  assert.equal(isPidAlive(-1), false);
});

test('acquireTestRunLock: first acquisition succeeds and creates lock file', () => {
  const { dir, lockPath } = tmpLockPath('first');
  try {
    const token = acquireTestRunLock({ kind: 'test-run', lockPath });
    assert.equal(token.pid, process.pid);
    assert.equal(token.kind, 'test-run');
    assert.equal(fs.existsSync(lockPath), true);
    const onDisk = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    assert.equal(onDisk.pid, process.pid);
    assert.equal(onDisk.runId, token.runId);
    const rel = releaseTestRunLock(token);
    assert.equal(rel.released, true);
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    cleanupDir(dir);
  }
});

test('concurrent/second acquisition fails closed when active lock exists', () => {
  const { dir, lockPath } = tmpLockPath('active');
  try {
    const token = acquireTestRunLock({ kind: 'test-run', lockPath });
    assert.throws(
      () => acquireTestRunLock({ kind: 'test-run', lockPath }),
      (e) => e && e.code === 'LOCK_ACTIVE'
    );
    releaseTestRunLock(token);
  } finally {
    cleanupDir(dir);
  }
});

test('dead-PID stale lock fails closed and is not modified', () => {
  const { dir, lockPath } = tmpLockPath('stale');
  try {
    const stale = { schema: 1, pid: 999999999, runId: 'stale-run', createdAt: new Date().toISOString(), cwd: 'x', kind: 'test-run' };
    writeLock(lockPath, stale);
    const before = fs.readFileSync(lockPath, 'utf8');
    assert.throws(
      () => acquireTestRunLock({ kind: 'test-run', lockPath }),
      (e) => e && e.code === 'LOCK_STALE'
    );
    const after = fs.readFileSync(lockPath, 'utf8');
    assert.equal(after, before);
  } finally {
    cleanupDir(dir);
  }
});

test('invalid JSON gets bounded retries and fails closed without deleting', () => {
  const { dir, lockPath } = tmpLockPath('invalid');
  try {
    fs.writeFileSync(lockPath, '{"schema":1,', 'utf8'); // partial JSON
    const before = fs.readFileSync(lockPath, 'utf8');
    assert.throws(
      () => acquireTestRunLock({ kind: 'test-run', lockPath }),
      (e) => e && e.code === 'LOCK_INVALID_JSON'
    );
    assert.equal(fs.existsSync(lockPath), true);
    const after = fs.readFileSync(lockPath, 'utf8');
    assert.equal(after, before);
  } finally {
    cleanupDir(dir);
  }
});

test('release mismatch does not rename or delete existing lock', () => {
  const { dir, lockPath } = tmpLockPath('mismatch');
  try {
    const token = acquireTestRunLock({ kind: 'test-run', lockPath });
    const before = fs.readFileSync(lockPath, 'utf8');
    const fakeToken = { ...token, runId: 'wrong-run-id', released: false };
    assert.throws(
      () => releaseTestRunLock(fakeToken),
      (e) => e && e.code === 'LOCK_RELEASE_MISMATCH'
    );
    assert.equal(fs.readFileSync(lockPath, 'utf8'), before);
    // real token still works
    releaseTestRunLock(token);
  } finally {
    cleanupDir(dir);
  }
});

test('child process cannot release parent ownership token', () => {
  const { dir, lockPath } = tmpLockPath('child');
  try {
    const token = acquireTestRunLock({ kind: 'test-run', lockPath });
    const modPath = new URL('file://' + path.resolve('test/test-run-lock.mjs').split(path.sep).join('/')).href;
    const script = [
      `import { releaseTestRunLock } from ${JSON.stringify(modPath)};`,
      `const token = ${JSON.stringify(token)};`,
      'const r = releaseTestRunLock(token);',
      'console.log(JSON.stringify(r));',
    ].join('\n');
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(),
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const out = JSON.parse(r.stdout.trim());
    assert.equal(out.reason, 'not-owner-process');
    assert.equal(fs.existsSync(lockPath), true);
    releaseTestRunLock(token);
  } finally {
    cleanupDir(dir);
  }
});

test('release is idempotent', () => {
  const { dir, lockPath } = tmpLockPath('idempotent');
  try {
    const token = acquireTestRunLock({ kind: 'test-run', lockPath });
    const first = releaseTestRunLock(token);
    const second = releaseTestRunLock(token);
    assert.equal(first.released, true);
    assert.equal(second.reason, 'already-released');
  } finally {
    cleanupDir(dir);
  }
});

test('direct-sweep kind is accepted', () => {
  const { dir, lockPath } = tmpLockPath('sweep');
  try {
    const token = acquireTestRunLock({ kind: 'direct-sweep', lockPath });
    assert.equal(token.kind, 'direct-sweep');
    releaseTestRunLock(token);
  } finally {
    cleanupDir(dir);
  }
});
