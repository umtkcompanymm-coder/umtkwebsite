// 💾 Saved searches — customer က filter state (URL query) ကို သိမ်း · /account တွင် ပြန်ဖွင့်နိုင်
// - GET    /api/saved-searches            → မိမိ၏ စာရင်း (အသစ်ဆုံး ရှေ့)
// - POST   /api/saved-searches            → { name, query } သိမ်း (တစ်ဦးလျှင် 50 ခု အများဆုံး)
// - DELETE /api/saved-searches/:id        → မိမိပိုင် သာ ဖျက်နိုင်
// 🔔 In-app notifications — saved search နှင့် ကိုက်ညီသော စာရင်းအသစ် ပေါ်လျှင်
// - GET    /api/saved-searches/notifications    → မိမိ၏ notifications (unread count ပါ)
// - POST   /api/saved-searches/notifications/read → { ids } ဖတ်ပြီး အမှတ်အသား
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { query, q1 } from '../db.js';

const router = Router();
router.use(requireAuth);

const MAX_PER_USER = 50;

// 🔔 မိမိ၏ notifications — saved-search match · announcements · system
router.get('/notifications', async (req, res) => {
  const r = await query(
    `SELECT id, type, payload, read_at, created_at
     FROM customer_notifications WHERE user_id = $1
     ORDER BY created_at DESC, id DESC LIMIT 30`,
    [req.user.id]
  );
  const unread = await q1(
    'SELECT COUNT(*)::int AS n FROM customer_notifications WHERE user_id = $1 AND read_at IS NULL',
    [req.user.id]
  );
  res.json({ items: r.rows, unread: unread.n });
});

// ဖတ်ပြီး အမှတ်အသား — { ids: [1,2] } (ids မပါလျှင် အားလုံး)
router.post('/notifications/read', async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50) : [];
  if (ids.length) {
    await query(
      `UPDATE customer_notifications SET read_at = now() WHERE user_id = $1 AND id = ANY($2::int[]) AND read_at IS NULL`,
      [req.user.id, ids]
    );
  } else {
    await query(
      `UPDATE customer_notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`,
      [req.user.id]
    );
  }
  res.json({ ok: true });
});

router.get('/', async (req, res) => {
  const r = await query(
    'SELECT id, name, query, created_at FROM customer_saved_searches WHERE user_id = $1 ORDER BY created_at DESC, id DESC',
    [req.user.id]
  );
  res.json({ items: r.rows });
});

router.post('/', async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const q = String(req.body?.query || '').trim().slice(0, 2000);
  if (!name) return res.status(400).json({ error: 'name_required' });
  if (!q) return res.status(400).json({ error: 'query_required' });

  const count = await query(
    'SELECT COUNT(*)::int AS n FROM customer_saved_searches WHERE user_id = $1',
    [req.user.id]
  );
  if (count.rows[0].n >= MAX_PER_USER) {
    return res.status(400).json({ error: 'saved_search_limit' });
  }

  const r = await query(
    'INSERT INTO customer_saved_searches (user_id, name, query) VALUES ($1, $2, $3) RETURNING id, name, query, created_at',
    [req.user.id, name, q]
  );
  res.status(201).json({ item: r.rows[0] });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'bad_id' });
  const r = await query(
    'DELETE FROM customer_saved_searches WHERE id = $1 AND user_id = $2 RETURNING id',
    [id, req.user.id]
  );
  if (r.rowCount === 0) return res.status(404).json({ error: 'not_found' });
  res.json({ ok: true });
});

export default router;