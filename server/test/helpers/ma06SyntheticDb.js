// ============================================================
// MA-06 Phase 6E — synthetic database isolation guard
// ------------------------------------------------------------
// Refuses any database target that is not a newly created, dedicated,
// loopback PostgreSQL instance. Never falls back to DATABASE_URL.
// ============================================================

export const SYNTHETIC_DB_HOSTS = ['127.0.0.1', 'localhost'];
export const SYNTHETIC_DB_NAME_RE = /^ma06_synthetic_[a-z0-9_]{1,40}$/;
export const SYNTHETIC_DB_USER_RE = /^ma06_synth_[a-z0-9_]{1,40}$/;
export const SYNTHETIC_DB_PORT_ENV = 'MA06_SYNTHETIC_DB_PORT';
export const SYNTHETIC_DB_URL_ENV = 'MA06_SYNTHETIC_DB_URL';
export const SYNTHETIC_CONTAINER_MODE_ENV = 'MA06_SYNTHETIC_CONTAINER_MODE';

// GitHub Actions service containers publish 55439:5432. Inside the container
// PostgreSQL accepts the connection on its own port 5432 and its bridge IP.
// This relaxed identity check is allowed ONLY when the workflow explicitly sets
// MA06_SYNTHETIC_CONTAINER_MODE=1; URL loopback/user/db/port guards stay strict.
const PRIVATE_CONTAINER_IPV4_RE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/;
function isLoopbackAddress(addr) {
  return addr === '127.0.0.1' || addr === 'localhost' || addr === '::1';
}
function isPrivateContainerAddress(addr) {
  return PRIVATE_CONTAINER_IPV4_RE.test(addr);
}

function fail(message) {
  const err = new Error(`[ma06-synthetic-db] ${message}`);
  err.code = 'MA06_SYNTHETIC_DB_REJECTED';
  throw err;
}

/**
 * Validate a synthetic database URL before any connection attempt.
 * @param {string} rawUrl
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ url: string, host: string, port: number, database: string, user: string }}
 */
export function assertSyntheticDbUrl(rawUrl, env = process.env) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    fail('synthetic database URL is required (never fall back to DATABASE_URL)');
  }
  if (env && env.DATABASE_URL && rawUrl === env.DATABASE_URL) {
    fail('refusing to reuse the existing DATABASE_URL');
  }
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    fail('synthetic database URL is not a valid URL');
  }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') {
    fail(`unsupported protocol ${u.protocol} (postgres/postgresql only)`);
  }
  if (!SYNTHETIC_DB_HOSTS.includes(u.hostname)) {
    fail(`host ${JSON.stringify(u.hostname)} is not loopback (127.0.0.1/localhost only)`);
  }
  const port = Number(u.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    fail('synthetic database URL must include an explicit port');
  }
  if (port === 5432) {
    fail('refusing default PostgreSQL port 5432 — use a dedicated synthetic instance');
  }
  const expectedPort = Number(env && env[SYNTHETIC_DB_PORT_ENV]);
  if (!Number.isInteger(expectedPort) || expectedPort <= 0 || expectedPort !== port) {
    fail(`port ${port} does not match ${SYNTHETIC_DB_PORT_ENV}=${env && env[SYNTHETIC_DB_PORT_ENV]}`);
  }
  const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!SYNTHETIC_DB_NAME_RE.test(database)) {
    fail(`database name ${JSON.stringify(database)} does not match /^ma06_synthetic_/`);
  }
  if (/prod|live|staging|realestate/i.test(database)) {
    fail(`database name ${JSON.stringify(database)} looks production-like`);
  }
  const user = decodeURIComponent(u.username);
  if (!SYNTHETIC_DB_USER_RE.test(user) || user === 'postgres') {
    fail(`user ${JSON.stringify(user)} must be a dedicated synthetic user (ma06_synth_*)`);
  }
  if (!u.password) {
    fail('dedicated synthetic credentials are required');
  }
  return { url: rawUrl, host: u.hostname, port, database, user };
}

/**
 * Prove the connected target is the intended isolated synthetic database.
 * Local clusters must report the exact target port and loopback address.
 * In explicit CI container mode, the host-published port may map to PostgreSQL
 * container port 5432 and the server may report a private container bridge IP.
 * @param {{ query: (text: string) => Promise<{ rows: Array<Record<string, any>> }> }} client
 * @param {{ host: string, port: number, database: string, user: string }} target
 * @param {Record<string, string | undefined>} [env]
 */
export async function assertVerifiedSyntheticTarget(client, target, env = process.env) {
  const { rows } = await client.query(
    `SELECT current_database() AS database,
            current_user AS username,
            inet_server_addr()::text AS server_addr,
            inet_server_port() AS server_port,
            current_setting('data_directory') AS data_directory`,
  );
  const row = rows[0] || {};
  const containerMode = Boolean(env && String(env[SYNTHETIC_CONTAINER_MODE_ENV] || '') === '1');
  // Windows PostgreSQL reports inet_server_addr() as '127.0.0.1/32'.
  const addrRaw = String(row.server_addr || '').replace(/\/\d+$/, '');
  const addr = addrRaw === '::1' ? 'localhost' : addrRaw;
  const expectedHost = target.host === 'localhost' ? '127.0.0.1' : target.host;
  if (row.database !== target.database) {
    fail(`connected database ${JSON.stringify(row.database)} != expected ${JSON.stringify(target.database)}`);
  }
  if (row.username !== target.user) {
    fail(`connected user ${JSON.stringify(row.username)} != expected ${JSON.stringify(target.user)}`);
  }
  const serverPort = Number(row.server_port);
  const exactPort = serverPort === target.port;
  const mappedContainerPort = containerMode && target.port !== 5432 && serverPort === 5432;
  if (!exactPort && !mappedContainerPort) {
    fail(`connected port ${row.server_port} != expected ${target.port}`);
  }
  const loopbackAddress = isLoopbackAddress(addr) && (addr === expectedHost || addr === target.host || addr === '127.0.0.1' || addr === 'localhost');
  const containerAddress = containerMode && mappedContainerPort && isPrivateContainerAddress(addr);
  if (!loopbackAddress && !containerAddress) {
    fail(`connected server address ${JSON.stringify(row.server_addr)} is not the expected isolated target`);
  }
  return row;
}
