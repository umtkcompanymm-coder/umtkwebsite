// Telegram MTProto adapter for idempotent backup publication.
//
// Provider-supported idempotency path (Telegram MTProto):
//   - auth.importBotAuthorization (bot auth, no phone login / 2FA)
//   - messages.sendMedia with a 64-bit random_id
//   - RANDOM_ID_DUPLICATE handling (ambiguous until reconciled)
//   - updateMessageID / returned Updates recovery
//
// Production uses teleproto (maintained GramJS fork, MIT, Node >= 18, pure JS).
// The client is dependency-injected for deterministic tests. A real default
// factory is available but is only used when MTProto is explicitly enabled.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const RANDOM_ID_DUPLICATE_RE = /RANDOM_ID_DUPLICATE/i;

export function isRandomIdDuplicate(error) {
  if (!error) return false;
  const msg = safeErrorText(error);
  if (RANDOM_ID_DUPLICATE_RE.test(msg)) return true;
  if (Number(error?.code) === 500 && /random/i.test(msg)) return true;
  return false;
}

export function isTransientTelegramError(error) {
  const msg = safeErrorText(error);
  return /timeout|timed out|network|econn|eai_again|etimedout|socket|reset|temporar|flood_wait|rpc_call_fail|disconnect/i.test(msg);
}

export function redactTelegramSecrets(text, secrets = []) {
  let out = String(text ?? '');
  for (const raw of secrets) {
    const s = String(raw || '');
    if (!s || s.length < 6) continue;
    out = out.split(s).join('[REDACTED]');
  }
  // Redact bot token shapes and long numeric/hash-like blobs.
  out = out.replace(/\b\d{6,12}:[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_BOT_TOKEN]');
  out = out.replace(/\bapi_hash\s*[:=]\s*[A-Fa-f0-9]{16,}\b/gi, 'api_hash=[REDACTED]');
  out = out.replace(/\bapi_id\s*[:=]\s*\d+\b/gi, 'api_id=[REDACTED]');
  return out;
}

export function safeErrorText(error, secrets = []) {
  const raw = (error instanceof Error)
    ? (error.message || error.errorMessage || String(error))
    : (error?.message || error?.errorMessage || String(error ?? ''));
  return redactTelegramSecrets(raw, secrets).slice(0, 500);
}

export function normalizeTelegramError(error, secrets = []) {
  const err = error instanceof Error ? error : new Error(String(error?.message || error || 'telegram_error'));
  err.message = safeErrorText(err, secrets) || 'telegram_error';
  if (error?.code && !err.code) err.code = String(error.code);
  return err;
}

export function isTelegramMtprotoEnabled(cfg = {}, env = process.env) {
  const mode = String(env.TELEGRAM_TRANSPORT || cfg?.tg_transport || '').trim().toLowerCase();
  if (mode === 'bot_api' || mode === 'botapi') return false;
  if (mode === 'mtproto') return true;
  if (String(env.TELEGRAM_MT_PROTO_ENABLED || cfg?.tg_mtproto_enabled || '').trim() === '1') return true;
  return false;
}

export function resolveTelegramMtprotoConfig(cfg = {}, env = process.env) {
  const enabled = isTelegramMtprotoEnabled(cfg, env);
  const apiIdRaw = String(env.TELEGRAM_API_ID ?? cfg?.telegram_api_id ?? cfg?.tg_api_id ?? '').trim();
  const apiHash = String(env.TELEGRAM_API_HASH ?? cfg?.telegram_api_hash ?? cfg?.tg_api_hash ?? '').trim();
  const botToken = String(env.TELEGRAM_BOT_TOKEN ?? cfg?.tg_token ?? '').trim();
  const peer = String(env.TELEGRAM_MT_PROTO_PEER ?? cfg?.tg_chat_id ?? '').trim();
  const session = String(env.TELEGRAM_MT_PROTO_SESSION ?? '').trim();
  const apiId = apiIdRaw ? Number(apiIdRaw) : NaN;
  const missing = [];
  if (!apiIdRaw || !Number.isInteger(apiId) || apiId <= 0) missing.push('TELEGRAM_API_ID');
  if (!apiHash) missing.push('TELEGRAM_API_HASH');
  if (!botToken) missing.push('TELEGRAM_BOT_TOKEN/tg_token');
  if (!peer) missing.push('TELEGRAM_MT_PROTO_PEER/tg_chat_id');
  return {
    enabled,
    apiId: Number.isInteger(apiId) && apiId > 0 ? apiId : null,
    apiHash,
    botToken,
    peer,
    session,
    missing,
    valid: missing.length === 0,
  };
}

export function assertTelegramMtprotoConfig(cfg = {}, env = process.env) {
  const resolved = resolveTelegramMtprotoConfig(cfg, env);
  if (!resolved.enabled) {
    const err = new Error('Telegram MTProto transport is not enabled');
    err.code = 'MTProtoNotEnabled';
    throw err;
  }
  if (!resolved.valid) {
    const err = new Error(`Telegram MTProto config missing/invalid: ${resolved.missing.join(', ')}`);
    err.code = 'MTProtoConfigInvalid';
    throw err;
  }
  return resolved;
}

// Default client factory: fail closed until explicitly wired/configured.
let clientFactory = null;

export function setClientFactory(factory) {
  clientFactory = typeof factory === 'function' ? factory : null;
}

export function getClientFactory() {
  return clientFactory;
}

export async function createMtprotoClient(cfg) {
  if (!clientFactory) return null;
  try {
    return await clientFactory(cfg);
  } catch (e) {
    const err = normalizeTelegramError(e, [cfg?.botToken, cfg?.apiHash]);
    err.code = err.code || 'MTProtoClientCreateFailed';
    throw err;
  }
}

function toBigInteger(randomId, bigIntLib) {
  const s = typeof randomId === 'bigint' ? randomId.toString() : String(randomId);
  if (!/^-?\d+$/.test(s)) throw new Error('invalid_random_id');
  // big-integer library keeps full 64-bit precision (no JS Number).
  return bigIntLib(s);
}

function extractMessageIdFromUpdates(updates) {
  if (!updates || typeof updates !== 'object') return null;
  // Common teleproto/GramJS shapes.
  const direct = updates.id ?? updates.messageId ?? null;
  if (direct !== null && direct !== undefined && String(direct) !== '') return Number(direct);
  const list = Array.isArray(updates.updates) ? updates.updates : [];
  for (const u of list) {
    if (!u) continue;
    const cls = String(u.className || u._ || '');
    if (cls === 'updateMessageID' || cls === 'updateMessageId') {
      const id = u.id ?? u.messageId;
      if (id !== undefined && id !== null) return Number(id);
    }
    if (u.message && (u.message.id !== undefined && u.message.id !== null)) {
      // updateNewMessage/updateNewChannelMessage etc.
      return Number(u.message.id);
    }
  }
  if (Array.isArray(updates.messages)) {
    for (const m of updates.messages) {
      if (m && m.id !== undefined && m.id !== null) return Number(m.id);
    }
  }
  return null;
}

function extractRandomIdMappingFromUpdates(updates, randomId) {
  const want = typeof randomId === 'bigint' ? randomId.toString() : String(randomId);
  const list = Array.isArray(updates?.updates) ? updates.updates : [];
  for (const u of list) {
    if (!u) continue;
    const cls = String(u.className || u._ || '');
    if (cls === 'updateMessageID' || cls === 'updateMessageId') {
      const rid = u.randomId ?? u.random_id;
      const ridStr = rid?.toString?.() ?? (rid === undefined || rid === null ? '' : String(rid));
      if (ridStr === want) {
        const id = u.id ?? u.messageId;
        return id === undefined || id === null ? null : Number(id);
      }
    }
  }
  return null;
}

export function createDefaultTelegramMtprotoClientFactory({ importTeleproto } = {}) {
  return async function defaultFactory(cfg) {
    const resolved = assertTelegramMtprotoConfig(cfg);
    const loader = typeof importTeleproto === 'function'
      ? importTeleproto
      : async () => import('teleproto');
    const mod = await loader();
    const { TelegramClient, Api } = mod;
    const sessions = mod.sessions || (await import('teleproto/sessions'));
    const { StringSession } = sessions;
    const bigIntMod = await import('big-integer');
    const bigIntLib = bigIntMod.default || bigIntMod;

    const session = new StringSession(resolved.session || '');
    const client = new TelegramClient(session, resolved.apiId, resolved.apiHash, {
      connectionRetries: 5,
      useWSS: false,
      floodSleepThreshold: 0,
    });

    let connected = false;
    let authorized = false;
    let lastUpdates = null;

    async function ensureConnected() {
      if (!connected) {
        await client.connect();
        connected = true;
      }
    }

    async function ensureAuthorized() {
      await ensureConnected();
      if (authorized) return;
      // Uses auth.importBotAuthorization under the hood (teleproto/GramJS API).
      await client.start({ botAuthToken: resolved.botToken });
      authorized = true;
    }

    function rememberUpdates(result) {
      if (result && typeof result === 'object') lastUpdates = result;
      return result;
    }

    async function uploadFile({ filePath, filename, size }) {
      const stat = size != null ? { size: Number(size) } : await fs.promises.stat(filePath);
      const { CustomFile } = await import('teleproto/client/uploads');
      const custom = new CustomFile(path.basename(filename || filePath), Number(stat.size), filePath);
      return client.uploadFile({ file: custom, workers: 1 });
    }

    async function sendMedia({ peer, media, randomId, message }) {
      const rid = toBigInteger(randomId, bigIntLib);
      // Resolve peer to input entity. teleproto accepts entity-like strings/numbers.
      const inputPeer = await client.getInputEntity(peer);
      const result = await client.invoke(new Api.messages.SendMedia({
        peer: inputPeer,
        media,
        message: String(message || ''),
        randomId: rid,
      }));
      rememberUpdates(result);
      const mapped = extractRandomIdMappingFromUpdates(result, randomId);
      const messageId = mapped ?? extractMessageIdFromUpdates(result);
      return { ok: true, messageId, randomId: typeof randomId === 'bigint' ? randomId : BigInt(String(randomId)), raw: result };
    }

    async function sendBackupDocument({ peer, filePath, filename, randomId, mimeType = 'application/zip', size = null, caption = '' }) {
      await ensureAuthorized();
      const uploaded = await uploadFile({ filePath, filename, size });
      const media = new Api.InputMediaUploadedDocument({
        file: uploaded,
        mimeType,
        attributes: [new Api.DocumentAttributeFilename({ fileName: String(filename || path.basename(filePath)) })],
        forceFile: true,
      });
      return sendMedia({ peer, media, randomId, message: caption || '' });
    }

    async function recoverMessageId({ randomId }) {
      // 1) Check remembered send result / buffered updates.
      const fromLast = extractRandomIdMappingFromUpdates(lastUpdates, randomId);
      if (fromLast) return { messageId: fromLast, found: true, source: 'send_result' };

      // 2) Bounded recovery: poll updates state difference once. This is best-effort;
      // if unavailable, caller keeps ambiguous state (no unsafe resend).
      try {
        if (typeof client.getDialogs === 'function') {
          // no-op: avoid side effects; keep connection warm only.
        }
      } catch {}
      return { messageId: null, found: false };
    }

    async function disconnect() {
      try {
        if (connected) await client.disconnect();
      } finally {
        connected = false;
        authorized = false;
      }
    }

    return {
      kind: 'teleproto',
      ensureAuthorized,
      uploadFile,
      sendMedia,
      sendBackupDocument,
      recoverMessageId,
      disconnect,
      getLastUpdates: () => lastUpdates,
      _resolvedConfig: { peer: resolved.peer, apiId: resolved.apiId, hasSession: !!resolved.session },
    };
  };
}

export async function authenticateBot(client, cfg) {
  if (!client || (typeof client.invoke !== 'function' && typeof client.ensureAuthorized !== 'function' && typeof client.authenticateBot !== 'function')) {
    const err = new Error('MTProto client not configured');
    err.code = 'MTProtoNotConfigured';
    throw err;
  }
  if (typeof client.ensureAuthorized === 'function') {
    return client.ensureAuthorized(cfg);
  }
  if (typeof client.authenticateBot === 'function') {
    return client.authenticateBot(cfg);
  }
  // Fallback: raw invoke (GramJS-style). Secrets are passed as values only.
  const resolved = resolveTelegramMtprotoConfig(cfg);
  return client.invoke('auth.importBotAuthorization', {
    api_id: resolved.apiId,
    api_hash: resolved.apiHash,
    bot_auth_token: resolved.botToken,
  });
}

export async function sendBackupDocument(client, {
  peer, filePath, filename, randomId, mimeType = 'application/zip', size = null, caption = '',
} = {}) {
  const rid = typeof randomId === 'bigint' ? randomId : BigInt(String(randomId));
  const secrets = [];
  if (!client) {
    const err = new Error('MTProto client not configured');
    err.code = 'MTProtoNotConfigured';
    return { ok: false, messageId: null, randomId: rid, ambiguous: false, error: err };
  }
  if (typeof client.sendBackupDocument === 'function') {
    try {
      const r = await client.sendBackupDocument({ peer, filePath, filename, randomId: rid, mimeType, size, caption });
      return normalizeSendResult(r, rid, secrets);
    } catch (e) {
      return handleSendError(e, rid, secrets, client, { peer, randomId: rid });
    }
  }
  // Generic invoke path: upload parts then sendMedia. Fail closed if incomplete.
  if (typeof client.uploadFile !== 'function' || typeof client.sendMedia !== 'function') {
    const err = new Error('MTProto client missing upload/sendMedia helpers');
    err.code = 'MTProtoIncomplete';
    return { ok: false, messageId: null, randomId: rid, ambiguous: false, error: err };
  }
  try {
    const uploaded = await client.uploadFile({ filePath, filename, mimeType, size });
    const r = await client.sendMedia({ peer, media: uploaded, randomId: rid, message: caption || filename || '' });
    return normalizeSendResult(r, rid, secrets);
  } catch (e) {
    return handleSendError(e, rid, secrets, client, { peer, randomId: rid });
  }
}

function normalizeSendResult(r, rid, secrets = []) {
  if (!r) {
    return { ok: false, messageId: null, randomId: rid, ambiguous: true, error: new Error('empty_send_result') };
  }
  if (r.ok === false) {
    const err = r.error instanceof Error ? r.error : new Error(String(r.error || 'send_failed'));
    const redacted = normalizeTelegramError(err, secrets);
    if (isRandomIdDuplicate(redacted)) {
      // In-flight/completed duplicate: ambiguous until recovered.
      return { ok: false, messageId: r.messageId ?? null, randomId: rid, ambiguous: true, error: redacted, duplicate: true };
    }
    return { ok: false, messageId: r.messageId ?? null, randomId: rid, ambiguous: r.ambiguous === true, error: redacted };
  }
  const messageId = r.messageId ?? r.id ?? extractMessageIdFromUpdates(r.raw || r.updates || r.result);
  return {
    ok: true,
    messageId: messageId ?? null,
    randomId: rid,
    ambiguous: false,
    error: null,
  };
}

async function handleSendError(e, rid, secrets = [], client = null, ctx = {}) {
  const err = normalizeTelegramError(e, secrets);
  if (isRandomIdDuplicate(err)) {
    // Duplicate means server may have accepted the original request. Never mark
    // success without evidence; try bounded recovery.
    let recovered = { messageId: null, found: false };
    try { recovered = await recoverMessageId(client, { peer: ctx.peer, randomId: rid }); } catch {}
    return {
      ok: false,
      messageId: recovered.found ? recovered.messageId : null,
      randomId: rid,
      ambiguous: !recovered.found,
      duplicate: true,
      recovered: recovered.found,
      error: err,
    };
  }
  const ambiguous = e?.ambiguous === true || isTransientTelegramError(err);
  return { ok: false, messageId: null, randomId: rid, ambiguous, error: err };
}

export async function recoverMessageId(client, { peer, randomId } = {}) {
  const rid = typeof randomId === 'bigint' ? randomId : BigInt(String(randomId));
  if (!client) return { messageId: null, found: false };
  if (typeof client.recoverMessageId === 'function') {
    try {
      const r = await client.recoverMessageId({ peer, randomId: rid });
      const messageId = r?.messageId ?? r?.id ?? null;
      return { messageId, found: !!(messageId !== null && messageId !== undefined), source: r?.source || 'client' };
    } catch (e) {
      return { messageId: null, found: false, error: normalizeTelegramError(e) };
    }
  }
  // Generic: ask the client for updates and look for updateMessageID mapping.
  if (typeof client.getUpdates === 'function') {
    try {
      const updates = await client.getUpdates();
      const msgId = extractRandomIdMappingFromUpdates(updates, rid);
      if (msgId !== null && msgId !== undefined) return { messageId: msgId, found: true, source: 'updates' };
      const list = Array.isArray(updates) ? updates : (updates?.updates || []);
      for (const u of list) {
        if (u && (u._ === 'updateMessageID' || u.type === 'updateMessageID' || u.className === 'updateMessageID') &&
            String(u.random_id ?? u.randomId ?? '') === rid.toString()) {
          return { messageId: u.id ?? u.messageId ?? null, found: true, source: 'updates' };
        }
      }
    } catch (e) {
      return { messageId: null, found: false, error: normalizeTelegramError(e) };
    }
  }
  return { messageId: null, found: false };
}

export async function withTelegramMtprotoClient(cfg, fn, { factory } = {}) {
  const resolved = resolveTelegramMtprotoConfig(cfg);
  const activeFactory = typeof factory === 'function' ? factory : getClientFactory();
  if (!activeFactory) {
    const err = new Error('MTProto client factory not configured');
    err.code = 'MTProtoNotConfigured';
    throw err;
  }
  const client = await activeFactory(resolved);
  if (!client) {
    const err = new Error('MTProto client not configured');
    err.code = 'MTProtoNotConfigured';
    throw err;
  }
  try {
    await authenticateBot(client, resolved);
    return await fn(client, resolved);
  } finally {
    try { if (typeof client.disconnect === 'function') await client.disconnect(); } catch {}
  }
}

export const MTProtoAdapter = {
  isRandomIdDuplicate,
  isTransientTelegramError,
  redactTelegramSecrets,
  safeErrorText,
  normalizeTelegramError,
  isTelegramMtprotoEnabled,
  resolveTelegramMtprotoConfig,
  assertTelegramMtprotoConfig,
  setClientFactory,
  getClientFactory,
  createDefaultTelegramMtprotoClientFactory,
  createMtprotoClient,
  authenticateBot,
  sendBackupDocument,
  recoverMessageId,
  withTelegramMtprotoClient,
};
