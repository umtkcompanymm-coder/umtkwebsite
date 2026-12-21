// ============================================================
// 🔒 Backup restore cross-process lock (MA-02 Package B)
// ------------------------------------------------------------
//  PostgreSQL session-level advisory lock on a dedicated standalone
//  `pg.Client`. The lock is database-scoped and survives only as long
//  as the holding session stays alive. A process crash or connection
//  loss releases the lock automatically.
//
//  This lock SERIALIZES restore operations. It does NOT provide
//  database/filesystem atomicity.
// ============================================================
import { createStandaloneClient } from '../db.js';

// Stable 64-bit advisory lock key for backup restore.
// Documented and fixed so operators can identify holders in pg_locks.
// Passed as a decimal string to avoid JavaScript number precision issues.
export const RESTORE_ADVISORY_LOCK_KEY = '7261849302174852';

/**
 * Acquire the restore advisory lock.
 *
 * Throws:
 *  - Error status 409 if another session already holds the lock.
 *  - Error status 503 if the lock connection cannot be established or queried.
 *
 * @returns {Promise<{ client, key, probe(): Promise<boolean>, release(): Promise<void> }>}
 */
export async function acquireRestoreLock() {
  const client = createStandaloneClient();
  let connectionHealthy = true;
  let lockAcquired = false;

  const markUnhealthy = () => { connectionHealthy = false; };
  client.on('error', markUnhealthy);
  client.on('end', markUnhealthy);

  try {
    await client.connect();
  } catch (e) {
    try { client.end().catch(() => {}); } catch {}
    const err = new Error('Restore lock database connection could not be established');
    err.status = 503;
    err.cause = e;
    throw err;
  }

  let tryResult;
  try {
    tryResult = await client.query('SELECT pg_try_advisory_lock($1::bigint) AS got', [RESTORE_ADVISORY_LOCK_KEY]);
  } catch (e) {
    connectionHealthy = false;
    try { await client.end(); } catch {}
    const err = new Error('Restore lock could not be acquired');
    err.status = 503;
    err.cause = e;
    throw err;
  }

  if (!tryResult?.rows?.[0]?.got) {
    connectionHealthy = false;
    try { await client.end(); } catch {}
    const err = new Error('A restore operation is already in progress');
    err.status = 409;
    throw err;
  }

  lockAcquired = true;

  const probe = async () => {
    if (!connectionHealthy) return false;
    try {
      await client.query('SELECT 1');
      return true;
    } catch (e) {
      connectionHealthy = false;
      return false;
    }
  };

  const release = async () => {
    if (lockAcquired && connectionHealthy) {
      try {
        await client.query('SELECT pg_advisory_unlock($1::bigint)', [RESTORE_ADVISORY_LOCK_KEY]);
      } catch (e) {
        // Best-effort unlock; connection may already be dead.
      }
    }
    lockAcquired = false;
    connectionHealthy = false;
    try { await client.end(); } catch (e) {
      // Best-effort close; ignore broken-client disposal errors.
    }
  };

  return {
    client,
    key: RESTORE_ADVISORY_LOCK_KEY,
    isHealthy: () => connectionHealthy,
    probe,
    release,
  };
}

export default { acquireRestoreLock, RESTORE_ADVISORY_LOCK_KEY };
