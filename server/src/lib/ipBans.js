// ============================================================
//  IP Ban — ဆူပါ အက်ဒမင် က ပိတ်ထားသော IP/CIDR များကို စစ်ဆေးသည်
//
//  · ဒေတာ — ip_bans ဇယား (migration 035) · expires_at NULL = အမြဲ
//  · cache — 20 စက္ကန့် (DB ကို request တိုင်း မခေါ်ရ) · ပြောင်းတိုင်း clearIpBanCache()
//    `REDIS_URL` ရှိလျှင် Redis (instance အားလုံး တူညီသော ban list ကို မြင် —
//    A တွင် ban လုပ်လျှင် B က ချက်ချင်း ပိတ်သည်) · မရှိလျှင် process-memory
//  · middleware — index.js တွင် routes အားလုံးအပေါ် တပ်ထားသည်။
//    `/api/health` နှင့် `/api/security/*` (superadmin-only — ban ဖြုတ်ရန် recovery လမ်း) ကို ကျော်သည်။
//  · မိမိ IP ကို မိမိ ပိတ်မိခြင်း (lockout) ကို route က ငြင်းပယ်သည်။
// ============================================================
import { query, q1 } from '../db.js';
import { logSecurityEvent } from './audit.js';
import { createSharedCache } from './sharedCache.js';

const CACHE_TTL_MS = 20 * 1000;
const ipBanCache = createSharedCache({ ns: 'ipbans', ttlMs: CACHE_TTL_MS, maxEntries: 4 });
const BANS_KEY = 'active';

function ipv4ToInt(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = (n << 8) | v;
  }
  return n >>> 0;
}

// `::ffff:1.2.3.4` (dual-stack) → `1.2.3.4` · `[::1]` → `::1` · lowercase
export function normalizeIp(raw) {
  if (!raw) return '';
  let ip = String(raw).trim();
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  }
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  return ip.toLowerCase();
}

function isValidIpv4(ip) {
  return ipv4ToInt(ip) !== null;
}

function isValidIpv6(ip) {
  // ရိုးရှင်း စစ်ဆေးမှု — IPv6 အပြည့်အစုံ validator မလို (exact match အတွက်သာ)
  return ip.includes(':') && /^[0-9a-f:]+$/i.test(ip) && ip.split(':').length >= 3;
}

// IP သို့မဟုတ် IPv4 CIDR (`203.0.113.0/24`) ကို စစ်ပြီး normalize လုပ်သည် — မမှန်လျှင် null
export function parseIpRule(raw) {
  const v = String(raw || '').trim();
  if (!v) return null;
  const [baseRaw, bitsRaw] = v.split('/');
  const base = normalizeIp(baseRaw);
  if (bitsRaw === undefined) {
    return isValidIpv4(base) || isValidIpv6(base) ? base : null;
  }
  if (!isValidIpv4(base)) return null;
  if (!/^\d{1,2}$/.test(bitsRaw)) return null;
  const bits = Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  return `${base}/${bits}`;
}

export function isIpBannedRule(rule, ip) {
  const nip = normalizeIp(ip);
  if (!nip || !rule) return false;
  const [base, bitsRaw] = String(rule).split('/');
  if (bitsRaw === undefined) return base === nip;
  const bits = Number(bitsRaw);
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const ipN = ipv4ToInt(nip);
  const baseN = ipv4ToInt(base);
  if (ipN === null || baseN === null) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (ipN & mask) === (baseN & mask);
}

function isExpired(row) {
  return row.expires_at ? new Date(row.expires_at).getTime() <= Date.now() : false;
}

async function loadActiveBans(force = false) {
  if (!force) {
    try {
      const cached = await ipBanCache.get(BANS_KEY);
      if (Array.isArray(cached)) return cached;
    } catch { /* cache ဖတ်မ ရ ⇒ DB ဆက် */ }
  }
  try {
    const r = await query(
      `SELECT id, ip, note, created_by, created_by_name, created_at, expires_at
       FROM ip_bans
       ORDER BY created_at DESC`
    );
    const rows = r.rows.filter((row) => !isExpired(row));
    Promise.resolve(ipBanCache.set(BANS_KEY, rows)).catch(() => {});
    return rows;
  } catch (e) {
    // DB မရနိုင်လျှင် — cache တွင် ရှိသေးသည့် အတိုင်း ဆက်သည် (fail-open — ban မရှိဟု မ ယူဆ)
    console.error('[ipBans] load failed:', e.message);
    const stale = await ipBanCache.get(BANS_KEY).catch(() => null);
    return Array.isArray(stale) ? stale : [];
  }
}

/** ban list ကို ချက်ချင်း သက်တမ်းကုန် — instance အားလုံး (Redis) အတွက် */
export async function clearIpBanCache() {
  await ipBanCache.del(BANS_KEY);
}

export async function listIpBans() {
  const r = await query(
    `SELECT id, ip, note, created_by, created_by_name, created_at, expires_at
     FROM ip_bans
     ORDER BY created_at DESC`
  );
  const now = Date.now();
  return r.rows.map((row) => ({
    ...row,
    active: !row.expires_at || new Date(row.expires_at).getTime() > now,
  }));
}

export async function addIpBan({ ip, note = '', hours = null, user } = {}) {
  const rule = parseIpRule(ip);
  if (!rule) throw new Error('IP လိပ်စာ မမှန်ပါ — ဥပမာ 203.0.113.9 သို့မဟုတ် 203.0.113.0/24');
  const expiresAt = hours ? new Date(Date.now() + hours * 3600 * 1000) : null;
  const row = await q1(
    `INSERT INTO ip_bans (ip, note, created_by, created_by_name, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (ip) DO UPDATE
       SET note = EXCLUDED.note,
           created_by = EXCLUDED.created_by,
           created_by_name = EXCLUDED.created_by_name,
           created_at = now(),
           expires_at = EXCLUDED.expires_at
     RETURNING id, ip, note, created_by, created_by_name, created_at, expires_at`,
    [rule, String(note || '').slice(0, 300), user?.id ?? null, user?.username ?? '', expiresAt]
  );
  await clearIpBanCache();
  return row;
}

export async function removeIpBan(id) {
  const row = await q1('DELETE FROM ip_bans WHERE id = $1 RETURNING id, ip', [Number(id)]);
  await clearIpBanCache();
  return row;
}

// တူညီသော IP အတွက် security log ကို ၁ မိနစ်လျှင် တစ်ကြိမ်သာ ရေးသည် (DB spam ကာကွယ်)
const lastLogged = new Map();
function logBlockedOnce(req, ip, banId) {
  const key = `${ip}`;
  const prev = lastLogged.get(key) || 0;
  if (Date.now() - prev < 60 * 1000) return;
  if (lastLogged.size > 5000) lastLogged.clear();
  lastLogged.set(key, Date.now());
  logSecurityEvent(req, 'ip_ban_blocked', { ip, ban_id: banId });
}

// Express middleware — ban ဖြစ်နေသော IP ကို 403
export async function ipBanGuard(req, res, next) {
  try {
    // recovery လမ်း — health check နှင့် superadmin-only security routes (ban ဖြုတ်ရန်)
    if (req.path === '/api/health' || req.path.startsWith('/api/security')) return next();
    const ip = normalizeIp(req.ip || req.socket?.remoteAddress || '');
    if (!ip) return next();
    const rows = await loadActiveBans();
    const hit = rows.find((row) => isIpBannedRule(row.ip, ip));
    if (!hit) return next();
    logBlockedOnce(req, ip, hit.id);
    return res.status(403).json({
      error: 'ဤ IP လိပ်စာမှ ဝင်ရောက်ခွင့် ပိတ်ထားပါသည် — ဆူပါ အက်ဒမင်ထံ ဆက်သွယ်ပါ',
      code: 'ip_banned',
    });
  } catch (e) {
    // ban စစ်ဆေးမှု error ကြောင့် site တစ်ခုလုံး မရပ်စေရ — log ပြီး ဆက်သွားသည်
    console.error('[ipBans] guard error:', e.message);
    return next();
  }
}
