import { Router } from 'express';
import { createHash } from 'node:crypto';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';

const router = Router();

// ---- Self-service: "My Devices" (Account Settings) — ကိုယ့် session များသာ၊ users.manage မလို ----
// လက်ရှိ device ကို `current: true` ဖြင့် မှတ်ပြီး raw token_jti ကို client သို့ မပြပါ
router.get('/mine', requireAuth, async (req, res) => {
  const rows = await query(
    `SELECT id, token_jti, user_agent, ip, last_seen, created_at
     FROM user_sessions WHERE user_id = $1
     ORDER BY last_seen DESC, created_at DESC`,
    [req.user.id]
  );
  res.json({ sessions: rows.rows.map(({ token_jti, ...rest }) => ({ ...rest, current: token_jti === req.user.jti })) });
});

// ကိုယ့် session ကို ဖျက်ခြင်း — လက်ရှိ (ဤ browser) session ကို ဤနေရာမှ မဖျက်နိုင် (Logout သုံးရန်)
router.delete('/mine/:id', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM user_sessions WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Session not found' });
  if (row.token_jti === req.user.jti) {
    return res.status(400).json({ error: 'လက်ရှိ စက်ပစ္စည်းကို ဤနေရာမှ ထုတ်၍ မရပါ — Logout ခလုတ်ကို သုံးပါ' });
  }
  await q1('DELETE FROM user_sessions WHERE id = $1', [id]);
  await logActivity(req.user, 'revoke_my_session', 'user', req.user.id, { session_id: id });
  res.json({ ok: true });
});

// ---- My Devices — OTP/2FA "ကိရိယာ မှတ်မည်" tokens (device_tokens) — ၃၀ ရက် မှတ်ထားသော ကိရိယာများ ----
// (user_sessions နှင့် သီးခြား — ဤတို့သည် login OTP ကို ကျော်ခွင့်ပေးသော "remember device" token များ)
// လက်ရှိ ကိရိယာ = ဤ request ရဲ့ cookie နှင့် token_hash ကိုက်ညီသော row — `current: true` ဖြင့် မှတ်သည်
function parseCookies(cookieHeader) {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

router.get('/mine/devices', requireAuth, async (req, res) => {
  const cookieTok = parseCookies(req.headers.cookie || '')['re_device'] || '';
  const curHash = cookieTok ? createHash('sha256').update(String(cookieTok)).digest('hex') : null;
  const rows = await query(
    `SELECT id, token_hash, user_agent, ip, created_at, expires_at
     FROM device_tokens WHERE user_id = $1
     ORDER BY created_at DESC, id DESC`,
    [req.user.id]
  );
  const now = Date.now();
  // client သို့ token_hash မပို့ — လက်ရှိ (ဤ cookie) နှင့် ကိုက်မကိုက်သာ `current` ဖြင့် ပြ
  const list = rows.rows.map((r) => ({
    id: r.id,
    user_agent: r.user_agent,
    ip: r.ip,
    created_at: r.created_at,
    expires_at: r.expires_at,
    current: !!curHash && r.expires_at.getTime() > now && r.token_hash === curHash,
  }));
  res.json({ devices: list });
});

// မှတ်ထားသော ကိရိယာ တစ်ခု ဖျက်ခြင်း — လက်ရှိ ကိရိယာကိုပါ ဖျက်လိုက်လျှင် cookie ကို ပါ ရှင်းပေးသည်
router.delete('/mine/devices/:id', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM device_tokens WHERE id = $1 AND user_id = $2', [id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Device not found' });
  await q1('DELETE FROM device_tokens WHERE id = $1', [id]);
  // လက်ရှိ ကိရိယာ (ဤ browser cookie) ဖြစ်ခဲ့လျှင် — cookie ကိုပါ ဖျက် (နောက်တစ်ခါ OTP ပြန်မေးမည်)
  const cookieTok = parseCookies(req.headers.cookie || '')['re_device'] || '';
  if (cookieTok) {
    const h = createHash('sha256').update(String(cookieTok)).digest('hex');
    if (h === row.token_hash) {
      res.clearCookie('re_device', { path: '/' });
    }
  }
  await logActivity(req.user, 'revoke_my_device', 'user', req.user.id, { device_id: id });
  res.json({ ok: true });
});

// ---- Admin: လူအားလုံး၏ session များ (existing) ----
router.use(requireAuth, requirePerm('users.manage'));

router.get('/', async (req, res) => {
  const rows = await query(
    `SELECT s.id, s.user_id, u.username, u.full_name, s.user_agent, s.ip, s.last_seen, s.created_at
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     ORDER BY s.created_at DESC LIMIT 2000`
  );
  res.json({ sessions: rows.rows });
});

router.delete('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = await q1('SELECT * FROM user_sessions WHERE id = $1', [id]);
  if (!row) return res.status(404).json({ error: 'Session not found' });
  await q1('DELETE FROM user_sessions WHERE id = $1', [id]);
  await logActivity(req.user, 'revoke_session', 'user', row.user_id, { session_id: row.id });
  res.json({ ok: true });
});

export default router;
