// 🧩 admin — ALERTS — list · delete
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
const router = Router();

// ---------------- PROPERTY ALERTS (Website မှ စာရင်းသွင်းသူများ) ----------------
router.get('/alerts', requirePerm('settings.manage'), async (req, res) => {
  const rows = await query(
    `SELECT id, email, phone, township, region, purpose, type, max_price, active, created_at, last_notified_at
     FROM property_alerts ORDER BY id DESC LIMIT 500`);
  res.json({ items: rows.rows });
});


router.delete('/alerts/:id', requirePerm('settings.manage'), async (req, res) => {
  await q1('DELETE FROM property_alerts WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

export default router;
