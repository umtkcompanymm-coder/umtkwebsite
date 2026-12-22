import test from 'node:test';
import assert from 'node:assert/strict';

test('stopCloudAutoBackupTimers clears without throwing', async () => {
  const mod = await import('../src/routes/backup.js');
  assert.doesNotThrow(() => mod.stopCloudAutoBackupTimers());
  // call twice (idempotent)
  assert.doesNotThrow(() => mod.stopCloudAutoBackupTimers());
});
