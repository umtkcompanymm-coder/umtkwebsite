// 👤 Customer account endpoints (Track C1) — public website ဝယ်သူ/ငှားသူ အကောင့်
// - GET /api/customer/inquiries → မိမိ ပို့ခဲ့သော မေးမြန်းချက်များ (property အချက်အလက် + အခြေအနေ ပါ)
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { query } from '../db.js';

const router = Router();

router.get('/inquiries', requireAuth, async (req, res) => {
  const r = await query(
    `SELECT i.id, i.property_id, i.name, i.message, i.status, i.created_at,
            p.title AS property_title,
            (SELECT filename FROM property_media m WHERE m.property_id = i.property_id AND m.kind = 'photo' ORDER BY m.id LIMIT 1) AS property_photo
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     WHERE i.user_id = $1
     ORDER BY i.created_at DESC
     LIMIT 100`,
    [req.user.id]
  );
  res.json({ items: r.rows });
});

export default router;