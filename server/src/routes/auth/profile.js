// ⚙️ routes/auth/profile.js — auth.js မှ ခွဲထုတ် (2026-12-02)
import { Router } from 'express';
import { UPLOAD_DIR, clearCsrfCookie, clearSessionCookie, fs, getEffectivePermissions, getSecret, getTokenFromReq, imageToDbPayload, jwt, logActivity, path, q1, requireAuth, safeUser, upload, verifyUploadContent, verifyUploadSize } from './shared.js';

const router = Router();

router.post('/logout', requireAuth, async (req, res) => {
  // လက်ရှိ session ကို ဖျက်သည် (token ၏ jti — requireAuth က req.user.jti ထည့်ပေးသည်)
  try {
    await q1('DELETE FROM user_sessions WHERE user_id = $1 AND token_jti = $2', [req.user.id, req.user.jti || '']);
  } catch {}
  clearSessionCookie(res, req);
  clearCsrfCookie(res, req);
  res.json({ ok: true });
});

router.get('/csrf', (req, res) => res.json({ ok: true }));

router.get('/me', async (req, res) => {
  const token = getTokenFromReq(req);
  if (!token) return res.json({ user: null });
  let payload;
  try { payload = jwt.verify(token, getSecret()); } catch { return res.json({ user: null }); }
  const user = await q1('SELECT * FROM users WHERE id = $1', [payload.id]);
  if (!user || !user.active) return res.json({ user: null });
  const permissions = await getEffectivePermissions(user.id);
  res.json({ user: { ...(await safeUser(user)), permissions } });
});

router.put('/profile', requireAuth, async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  for (const f of ['full_name', 'email', 'phone']) {
    if (b[f] !== undefined) { params.push(String(b[f]).trim()); sets.push(`${f} = $${params.length}`); }
  }
  if (!sets.length) return res.status(400).json({ error: 'ပြင်ဆင်ရန် အချက်အလက် မရှိပါ' });
  params.push(req.user.id);
  const row = await q1(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  await logActivity(req.user, 'update_profile', 'user', req.user.id, { fields: ['full_name', 'email', 'phone'].filter((f) => b[f] !== undefined) });
  res.json({ user: await safeUser(row) });
});

router.post('/avatar', requireAuth, upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'ပုံဖိုင် လိုအပ်ပါသည်' });
  if (!String(req.file.mimetype || '').startsWith('image/')) {
    return res.status(400).json({ error: 'ပုံဖိုင် (JPG/PNG) သာ တင်နိုင်ပါသည်' });
  }
  const avatar = `/uploads/photo/${req.file.filename}`;
  // ပုံကို DB ထဲတွင်လည်း base64 သိမ်းသည်
  const { data, mime } = imageToDbPayload(req.file);
  // အဟောင်း ပရိုဖိုင်ပုံ ဖိုင် ဖျက် (best-effort) — orphan မကျန်စေရန် (အသစ်ဖြင့် အစားထိုးသည့်အခါ)
  const old = (await q1('SELECT avatar FROM users WHERE id = $1', [req.user.id]))?.avatar;
  await q1('UPDATE users SET avatar = $1, avatar_data = $2, avatar_mime = $3 WHERE id = $4', [avatar, data, mime, req.user.id]);
  if (old && old !== avatar) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(old);
    if (m) { try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိတော့လျှင် ဒုက္ခမရှိ */ } }
  }
  await logActivity(req.user, 'update_avatar', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

router.delete('/avatar', requireAuth, async (req, res) => {
  const user = await q1('SELECT avatar FROM users WHERE id = $1', [req.user.id]);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.avatar) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(user.avatar);
    if (m) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိတော့လျှင် ဒုက္ခမရှိ */ }
    }
  }
  await q1(`UPDATE users SET avatar = NULL, avatar_data = '', avatar_mime = '' WHERE id = $1`, [req.user.id]);
  await logActivity(req.user, 'remove_avatar', 'user', req.user.id);
  const row = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  res.json({ user: await safeUser(row) });
});

export default router;
