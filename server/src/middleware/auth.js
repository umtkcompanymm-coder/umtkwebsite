import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { q1 } from '../db.js';
import { parseCookies, SESSION_COOKIE, clearSessionCookie } from '../lib/cookies.js';

// JWT_SECRET အားနည်း/မပါလျှင် server က စတင်မည်မဟုတ် (fail-fast) —
// public-known fallback secret ဖြင့် token အတု ထုတ်ခံရခြင်း ကာကွယ်ရန်
const WEAK_SECRETS = new Set(['dev-secret-change-me', 're-app-local-secret-change-me', 'change-me', 'secret', '']);

export function requireStrongSecret() {
  const s = process.env.JWT_SECRET || '';
  if (WEAK_SECRETS.has(s) || s.length < 32) {
    console.error(
      '❌ JWT_SECRET ကို အားကောင်းသော random value (အနည်းဆုံး 32 လုံး) သတ်မှတ်ရန် လိုအပ်သည် —\n' +
      '   server/.env တွင် ဥပမာ:  JWT_SECRET=' + crypto.randomBytes(32).toString('hex') + '\n' +
      '   (server/.env ထဲမှာ စစ်ပါ)'
    );
    process.exit(1);
  }
}

// SECRET ကို module-load ချိန်တွင် ဖတ်မထားဘဲ လိုအပ်မှသာ env မှ ဖတ်သည် —
// (ESM import hoisting ကြောင့် dotenv.config() မလုပ်ရသေးချိန် SECRET='' ဖြစ်နေသည့် order မှားမှု ရှောင်)
export function getSecret() {
  return process.env.JWT_SECRET || '';
}

// 🔒 Idle (လှုပ်ရှားမှုမရှိ) timeout — browser session ၏ နောက်ဆုံး လှုပ်ရှားချိန်
// (user_sessions.last_seen) မှ ဤကြာချိန် ကျော်လွန် လှုပ်ရှားမှုမရှိလျှင် session ကို ဖျက်၍
// login ပြန်ဝင်ခိုင်းသည် (sliding — ၇ ရက် absolute JWT expiry နှင့် သီးခြား)။
// env SESSION_IDLE_MS (ms) ဖြင့် ပြောင်းနိုင် — default ၁၂ နာရီ (12 × 60 × 60 × 1000)
export function idleLimitMs() {
  const ms = Number(process.env.SESSION_IDLE_MS);
  return Number.isFinite(ms) && ms > 0 ? ms : 12 * 60 * 60 * 1000;
}

// last_seen ကို ဤကြားကာလ (default ၅ မိနစ်) တွင် တစ်ကြိမ်သာ DB သို့ ရေးသည် —
// authed request တိုင်း DB write မလုပ်ဘဲ idle ရေတွက်ချိန် မှန်ကန်စေရန်
// (တက်ကြွလှုပ်ရှားမှု တစ်ခုစီက ချိန်စ ပြန်စသည်) — env SESSION_TOUCH_MS ဖြင့် ပြောင်းနိုင်
export function touchIntervalMs() {
  const ms = Number(process.env.SESSION_TOUCH_MS);
  return Number.isFinite(ms) && ms > 0 ? ms : 5 * 60 * 1000;
}

// process တွင်း throttle — jti → နောက်ဆုံး DB ရေးချိန် (server restart ဖြစ်လျှင် ပြန်စသည် —
// ထိုအခါ last_seen သည် touch interval (≤ ၅ မိနစ်) နောက်ကျနိုင်သော်လည်း idle ၁၂ နာရီနှင့် မထိခိုက်)
const lastTouchAt = new Map();
function touchSession(jti) {
  const tMs = touchIntervalMs();
  const now = Date.now();
  // Map အရွယ် မကြီးအောင် — ကြီးလာမှ ချိန်စကျော်နေသော (မကြာမီ ပြန်ရေးရမည့်) entries ရှင်း
  if (lastTouchAt.size >= 1000) {
    for (const [k, t] of lastTouchAt) if (now - t >= tMs) lastTouchAt.delete(k);
  }
  const last = lastTouchAt.get(jti) || 0;
  if (now - last < tMs) return false; // မကြာသေးဘူး ရေးပြီးပြီ — ကျော်
  lastTouchAt.set(jti, now);
  return true;
}

export function signToken(user) {
  return jwt.sign(
    // jti — session row (user_sessions.token_jti) နှင့် ကိုက်ညီစေရန် token တစ်ခုစီတွင် ထူးခြားသော id
    // ("My Devices" — ဤ token က ဘယ် session လဲ ခွဲခြားနိုင်ရန် · logout မှာလည်း မှန်ကန်စွာ ဖျက်နိုင်ရန်)
    { id: user.id, username: user.username, role: user.role, full_name: user.full_name, jti: crypto.randomBytes(16).toString('hex') },
    getSecret(),
    { expiresIn: '7d' }
  );
}

// 🔐 M-1 — စကားဝှက် ပြောင်း/reset ပြီးနောက် session နှင့် "remember-device" token အားလုံးကို ရုပ်သိမ်း
// (ခိုးယူထားသော session cookie ၇ ရက်အထိ အလုပ်လုပ်နေခြင်းကို ချက်ချင်း ဖြတ်ရန် —
//  requireAuth က session row မရှိသော token ကို 401 ပြန်သောကြောင့် ဤ row ဖျက်ခြင်းက တကယ် revoke ဖြစ်သည်)
// · keepJti ထည့်လျှင် ထို session ကို ချန်ထားသည် (change-password — လက်ရှိ browser ဆက်သုံးနိုင်)
// · device_tokens — OTP/2FA "ကိရိယာ မှတ်မည်" (၃၀ ရက်) tokens များပါ ဖျက်သည် (ပြန်ဝင်လျှင် OTP ပြန်လို)
export async function revokeUserSessions(userId, { keepJti = null } = {}) {
  const p = [userId];
  let where = 'user_id = $1';
  if (keepJti) { where += ' AND token_jti <> $2'; p.push(keepJti); }
  await q1(`DELETE FROM user_sessions WHERE ${where}`, p);
  await q1('DELETE FROM device_tokens WHERE user_id = $1', [userId]);
}

// token ရယူခြင်း — httpOnly session cookie (re_session) မှ ဦးစွာ၊ မရလျှင်
// Authorization: Bearer မှ (script/API client/test များအတွက် ဆက်ထောက်ပံ့သည်)
export function getTokenFromReq(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  return parseCookies(req.headers.cookie || '')[SESSION_COOKIE] || null;
}

// requireAuth — token အတည်ပြုရုံသာမက DB မှ user ကို ပြန်စစ်သည် —
// (1) ပိတ်ထားသော (deactivated) အကောင့်က token သက်တမ်းကုန်သည်အထိ မသုံးနိုင်စေရန်
// (2) role/active ပြောင်းလဲမှုများကို ချက်ချင်း သက်ရောက်စေရန် (stale token ဖြင့် ခွင့်မပြုတော့)
export async function requireAuth(req, res, next) {
  const token = getTokenFromReq(req);
  if (!token) {
    // မမှန်ကန်သော session — cookie ကို ရှင်းပေးသည် (client ဘက်တွင် ပြန်လည်ဖွင့်ရန်)
    clearSessionCookie(res, req);
    return res.status(401).json({ error: 'Authentication required' });
  }
  let payload;
  try {
    payload = jwt.verify(token, getSecret());
  } catch {
    // သက်တမ်းကုန်/မမှန်သော session — cookie ကို ရှင်းပြီး login ပြန်ခိုင်းသည်
    clearSessionCookie(res, req);
    return res.status(401).json({ error: 'Session expired, please login again' });
  }
  try {
    const jti = payload.jti || '';
    // user + session (last_seen) ကို တစ်ခါတည်း ဖတ်သည် — session row (browser login)
    // မရှိသော Bearer/API client များတွင် sess_last_seen = NULL → idle စစ်မလို
    const row = await q1(
      `SELECT u.id, u.username, u.role, u.full_name, u.active, s.last_seen AS sess_last_seen,
              (s.token_jti IS NOT NULL) AS sess_exists
       FROM users u
       LEFT JOIN user_sessions s ON s.user_id = u.id AND s.token_jti = $2
       WHERE u.id = $1`,
      [payload.id, jti]
    );
    if (!row || !row.active) {
      return res.status(401).json({ error: 'အကောင့် ပိတ်ထားပါသည် — စနစ်စီမံခန့်ခွဲသူကို ဆက်သွယ်ပါ' });
    }
    // 🔐 M-1 / logout / My-Devices revoke — token ၏ jti နှင့် ကိုက်ညီသော session row မရှိလျှင်
    // revoked session ဖြစ်သည် → 401 (password ပြောင်း/reset ချိန်တွင် ဤ row များကို ဖျက်၍
    // ခိုးယူထားသော cookie ချက်ချင်း သေသည် — မဟုတ်ရင် ၇ ရက်အထိ ဆက်အလုပ်လုပ်နေမည်)
    if (!row.sess_exists) {
      clearSessionCookie(res, req);
      return res.status(401).json({ error: 'Session expired, please login again', code: 'SESSION_REVOKED' });
    }
    // 🔒 Idle timeout — နောက်ဆုံး လှုပ်ရှားချိန်မှ idleLimitMs() ကျော်လွန် လှုပ်ရှားမှုမရှိလျှင်
    // session row ဖျက် + cookie ရှင်း + 401 (client က reauth → login ပြန်ပြသည်)
    if (row.sess_last_seen) {
      const idleMs = Date.now() - new Date(row.sess_last_seen).getTime();
      if (idleMs > idleLimitMs()) {
        await q1('DELETE FROM user_sessions WHERE token_jti = $1 AND user_id = $2', [jti, row.id]);
        lastTouchAt.delete(jti);
        clearSessionCookie(res, req);
        return res.status(401).json({ error: 'အချိန်ကြာမြင့်စွာ လှုပ်ရှားမှု မရှိသောကြောင့် ပြန်လည်ဝင်ရောက်ပါ', code: 'SESSION_IDLE' });
      }
      // Active နေသမျှ — last_seen ကို throttled ဖြင့် နောက်ဆုံးလှုပ်ရှားချိန် အဖြစ် ရေးသည်
      if (touchSession(jti)) {
        await q1('UPDATE user_sessions SET last_seen = now() WHERE token_jti = $1 AND user_id = $2', [jti, row.id]);
      }
    }
    // DB မှ လတ်တလော role/name ကို သုံး — token ထဲက ဟောင်းနေသော role ကို မယုံတော့
    // jti — လက်ရှိ session (user_sessions) ကို ခွဲခြားရန် ("My Devices" / logout)
    req.user = { id: row.id, username: row.username, role: row.role, full_name: row.full_name, jti };
    next();
  } catch (e) {
    return res.status(500).json({ error: 'Server error during authentication' });
  }
}

// optionalUser — session cookie ရှိလျှင် req.user ဖြည့်ပေးသည် · မရှိ/မမှန်လျှင် 401 မပေးဘဲ
// ရှေ့ဆက်သည် (public route များတွင် ဝင်ထားသော user ကို သိရန် — e.g. inquiry history ချိတ်ရန်)
export async function optionalUser(req, res, next) {
  try {
    const token = getTokenFromReq(req);
    if (!token) return next();
    const payload = jwt.verify(token, getSecret());
    const jti = payload.jti || '';
    const row = await q1(
      `SELECT id, username, role, full_name FROM users WHERE id = $1 AND active = true`,
      [payload.id]
    );
    if (row) req.user = { id: row.id, username: row.username, role: row.role, full_name: row.full_name, jti };
  } catch { /* invalid/expired token — anonymous ကဲ့သို့ သာ ဆက်လုပ်သည် */ }
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (roles.includes(req.user.role)) return next();
    return res.status(403).json({ error: 'Permission denied' });
  };
}

// 🏪 Agent/Company Portal — role='agent' ရှိမှသာ ဝင်နိုင်သည် (staff/admin → 403)
export function requireAgent(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.role === 'agent') return next();
  return res.status(403).json({ error: 'Agent အကောင့်ဖြင့်သာ ဝင်နိုင်ပါသည်' });
}
