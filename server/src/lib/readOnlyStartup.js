// ============================================================
//  MA-06 Phase 6E — read-only startup mode parser
// ------------------------------------------------------------
//  MA06_READ_ONLY_STARTUP is an explicit, deterministic switch:
//    · absent / "" / "0" -> normal startup (default; behavior unchanged)
//    · "1"               -> read-only startup (side effects suppressed)
//    · any other value   -> invalid; boot refuses to start (fail-fast)
//  There is no truthy-string handling ("true", "yes", "on" are INVALID).
//
//  SECURITY IMPLICATIONS
//  Read-only startup isolates boot side effects only. It must NOT disable:
//  authentication, authorization, CSRF protection, Helmet headers, CORS
//  whitelist, rate limiting, TRUST_PROXY parsing, required configuration
//  validation, or strong JWT/encryption key validation. Those controls stay
//  active in both modes.
//  Read-only mode only suppresses: AUTO_SETUP/schema writes, Telegram webhook
//  registration, PDF/Chrome warm-up, Redis rate-limit warm-up, background job
//  registration, encryption key auto-generation, and upload directory
//  creation. Database reads and the read-only restore recovery inspection
//  remain enabled.
//
//  This module has no hidden global mutable state. Every function reads the
//  supplied env object (default: process.env) on each call.
// ============================================================

export const READ_ONLY_STARTUP_ENV = 'MA06_READ_ONLY_STARTUP';

const ENABLED_VALUE = '1';
const DISABLED_VALUE = '0';

/**
 * Parse MA06_READ_ONLY_STARTUP without ambiguity.
 * @param {Record<string, string | undefined>} [env]
 * @returns {{ raw: string|null, value: string, mode: 'normal'|'readonly'|'invalid', enabled: boolean, valid: boolean, reason: string }}
 */
export function parseReadOnlyStartup(env = process.env) {
  const raw = env ? env[READ_ONLY_STARTUP_ENV] : undefined;
  if (raw === undefined || raw === null) {
    return Object.freeze({
      raw: null,
      value: '',
      mode: 'normal',
      enabled: false,
      valid: true,
      reason: 'absent',
    });
  }
  const value = String(raw).trim();
  if (value === '') {
    return Object.freeze({
      raw: String(raw),
      value,
      mode: 'normal',
      enabled: false,
      valid: true,
      reason: 'empty',
    });
  }
  if (value === ENABLED_VALUE) {
    return Object.freeze({
      raw: String(raw),
      value,
      mode: 'readonly',
      enabled: true,
      valid: true,
      reason: 'enabled',
    });
  }
  if (value === DISABLED_VALUE) {
    return Object.freeze({
      raw: String(raw),
      value,
      mode: 'normal',
      enabled: false,
      valid: true,
      reason: 'disabled',
    });
  }
  return Object.freeze({
    raw: String(raw),
    value,
    mode: 'invalid',
    enabled: false,
    valid: false,
    reason: `invalid value — ${READ_ONLY_STARTUP_ENV} accepts only "1" or "0"`,
  });
}

/**
 * True only when MA06_READ_ONLY_STARTUP is exactly "1" (after trim).
 * Invalid values return false here; boot code must call
 * assertReadOnlyStartupConfig() so invalid values fail fast.
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function isReadOnlyStartup(env = process.env) {
  return parseReadOnlyStartup(env).enabled;
}

/**
 * Import-time gate for filesystem side effects. Unlike isReadOnlyStartup(),
 * invalid values throw immediately so a bad flag cannot create directories
 * before index.js calls assertReadOnlyStartupConfig().
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function readOnlySideEffectGate(env = process.env) {
  return assertReadOnlyStartupConfig(env);
}

/**
 * Validate the flag at boot and return the read-only boolean.
 * Throws on invalid values so ambiguous configuration cannot silently
 * run a non-read-only boot.
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function assertReadOnlyStartupConfig(env = process.env) {
  const parsed = parseReadOnlyStartup(env);
  if (!parsed.valid) {
    const err = new Error(
      `[startup] invalid ${READ_ONLY_STARTUP_ENV}=${JSON.stringify(parsed.value)} — ` +
      `use "1" (read-only) or "0"/unset (normal). Refusing to start with an ambiguous value.`
    );
    err.code = 'INVALID_MA06_READ_ONLY_STARTUP';
    throw err;
  }
  return parsed.enabled;
}

export default isReadOnlyStartup;
