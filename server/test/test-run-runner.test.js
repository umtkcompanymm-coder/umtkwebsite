import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'umtk-runner-test-'));
}

function runNode(args, opts = {}) {
  return spawn(process.execPath, args, { ...opts });
}

function waitExit(child) {
  return new Promise((resolve) => {
    child.on('close', (code, signal) => resolve({ code, signal }));
    child.on('error', (err) => resolve({ code: 1, signal: null, err }));
  });
}

test('run-tests.mjs acquires lock, holds it until child exits, then releases', async () => {
  const dir = tmpDir();
  const lockPath = path.join(dir, 'runner.lock');
  const marker = path.join(dir, 'child-started.txt');
  const releaseGate = path.join(dir, 'allow-exit.txt');
  const childScript = `
    import fs from 'node:fs';
    fs.writeFileSync(process.env.MARKER, 'started');
    const gate = process.env.GATE;
    const start = Date.now();
    while (!fs.existsSync(gate)) {
      if (Date.now() - start > 10000) process.exit(2);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
    process.exit(0);
  `;
  try {
    const child = runNode(['test/run-tests.mjs', 'full'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        TEST_RUNNER_SKIP_SWEEP: '1',
        TEST_RUN_LOCK_PATH: lockPath,
        TEST_RUNNER_ARGS_JSON: JSON.stringify(['--input-type=module', '-e', childScript]),
        MARKER: marker,
        GATE: releaseGate,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    // wait for child marker
    const start = Date.now();
    while (!fs.existsSync(marker)) {
      if (Date.now() - start > 10000) throw new Error('child did not start');
      await new Promise((r) => setTimeout(r, 50));
    }

    // Lock should exist while child is running (isolated path, never the real default).
    assert.equal(fs.existsSync(lockPath), true);

    fs.writeFileSync(releaseGate, 'go');
    const res = await waitExit(child);
    assert.equal(res.code, 0);
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    try { fs.unlinkSync(lockPath); } catch {}
  }
});
