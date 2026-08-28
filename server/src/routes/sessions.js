import { Router } from 'express';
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

// ---- Admin: လူအားလုံး၏ session များ (existing) ----
router.use(requireAuth, requirePerm('users.manage'));

router.get('/', async (req, res) => {
  const rows = await query(
    `SELECT s.id, s.user_id, u.username, u.full_name, s.user_agent, s.ip, s.last_seen, s.created_at
     FROM user_sessions s
     JOIN users u ON u.id = s.user_id
     ORDER BY s.created_at DESC`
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
