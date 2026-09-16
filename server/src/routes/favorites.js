// ============================================================
//  Customer favorites — public website (Track C1)
//  Login ဝင်ထားသော user (role='customer' အပါအဝင်) ၏ စိတ်ကြိုက်
//  အိမ်ခြံမြေစာရင်းကို server တွင် သိမ်းသည် — localStorage မဟုတ်
//  (device အားလုံးတွင် အတူတူ ပေါ်ရန် · login ပြီးတိုင်း ရှိနေရန်)
// ============================================================
import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

// user ၏ သိမ်းထားသော property ids — နောက်ဆုံး သိမ်းထားသော အစဉ်လိုက်
async function favoriteIds(userId) {
  const res = await query(
    'SELECT property_id FROM customer_favorites WHERE user_id = $1 ORDER BY created_at DESC, property_id DESC',
    [userId]
  );
  return res.rows.map((r) => r.property_id);
}

// မိမိ စာရင်း — GET /api/favorites
router.get('/', async (req, res) => {
  res.json({ ids: await favoriteIds(req.user.id) });
});

// ထည့်သည် (idempotent) — POST /api/favorites { property_id }
router.post('/', async (req, res) => {
  const pid = Number(req.body?.property_id);
  if (!Number.isInteger(pid) || pid <= 0) return res.status(400).json({ error: 'property_id မမှန်ပါ' });
  const exists = await q1('SELECT id FROM properties WHERE id = $1', [pid]);
  if (!exists) return res.status(404).json({ error: 'အိမ်ခြံမြေ မတွေ့ပါ' });
  await q1(
    'INSERT INTO customer_favorites (user_id, property_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
    [req.user.id, pid]
  );
  res.json({ ok: true, ids: await favoriteIds(req.user.id) });
});

// တစ်ခု ဖျက် — DELETE /api/favorites/:propertyId
router.delete('/:propertyId', async (req, res) => {
  const pid = Number(req.params.propertyId);
  if (!Number.isInteger(pid) || pid <= 0) return res.status(400).json({ error: 'property_id မမှန်ပါ' });
  await q1('DELETE FROM customer_favorites WHERE user_id = $1 AND property_id = $2', [req.user.id, pid]);
  res.json({ ok: true, ids: await favoriteIds(req.user.id) });
});

// အားလုံး ရှင်း — DELETE /api/favorites
router.delete('/', async (req, res) => {
  await q1('DELETE FROM customer_favorites WHERE user_id = $1', [req.user.id]);
  res.json({ ok: true, ids: [] });
});

// LocalStorage (anonymous) စာရင်း ပေါင်း — POST /api/favorites/merge { ids }
// Login ဝင်လိုက်သော user ၏ device ပေါ်က သိမ်းထားစာရင်းကို server နှင့် ပေါင်း
// (property မရှိတော့သော ids များကို လျစ်လျူရှုသည်) — server ၏ နောက်ဆုံး စာရင်း ပြန်
router.post('/merge', async (req, res) => {
  const ids = Array.isArray(req.body?.ids)
    ? [...new Set(req.body.ids.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))]
    : [];
  if (ids.length) {
    // ရှိနေသော property များသာ ထည့် (stale ids မထည့်)
    const exist = await query('SELECT id FROM properties WHERE id = ANY($1::int[])', [ids]);
    if (exist.rows.length) {
      await q1(
        `INSERT INTO customer_favorites (user_id, property_id)
         SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING`,
        [req.user.id, exist.rows.map((r) => r.id)]
      );
    }
  }
  res.json({ ids: await favoriteIds(req.user.id) });
});

export default router;