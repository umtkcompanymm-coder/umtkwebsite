// 🧩 admin — ACTIVITY / HISTORY — logs · summaries
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
const router = Router();

// ---------------- ACTIVITY LOGS ----------------
// ---------------- ACTIVITY LOG ----------------
// ?group=user — User တစ်ဦးချင်းစီ အလိုက် စုစည်းသည် (တစ်ဦး = row တစ်ခု; action တစ်ခုချင်း row မ ဟုတ်)
// ?user_id= / ?username= — ထို user ၏ လုပ်ဆောင်ချက်များ (click → Details) ကို ခွဲထုတ်ပြ
router.get('/activity', requirePerm('activity.view'), async (req, res) => {
  const { q, action, entity, group, user_id, username, from, to, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (q) { where.push(`(username ILIKE $${params.length+1} OR action ILIKE $${params.length+1} OR entity_type ILIKE $${params.length+1})`); params.push(`%${q}%`); }
  if (action) { where.push(`action = $${params.length+1}`); params.push(action); }
  if (entity) { where.push(`entity_type = $${params.length+1}`); params.push(entity); }
  if (user_id) { where.push(`user_id = $${params.length+1}`); params.push(parseInt(user_id, 10)); }
  if (username) { where.push(`username = $${params.length+1}`); params.push(String(username)); }
  // 🕐 ရက်စွဲ filter ကို မြန်မာစံတော်ချိန် ဖြင့် — summary နှင့် တစ်ထပ်တည်း (DB session TimeZone ကို မ မှီခိုရ)
  if (from) { where.push(`(created_at AT TIME ZONE 'Asia/Yangon')::date >= $${params.length+1}::date`); params.push(String(from)); }
  if (to) { where.push(`(created_at AT TIME ZONE 'Asia/Yangon')::date <= $${params.length+1}::date`); params.push(String(to)); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  if (group === 'user') {
    // username ဖြင့် စုစည်းသည် — အကောင့် ဖျက်/ပြန်ဖွင့်သဖြင့် user_id ကွဲသော်လည်း နာမည်တူတစ်ဦးတည်း
    const count = await q1(
      `SELECT COUNT(*)::int AS n FROM (SELECT 1 FROM activity_logs WHERE ${where.join(' AND ')} GROUP BY username) t`,
      params
    );
    const rows = await query(
      `SELECT MAX(user_id) AS user_id, username, COUNT(*)::int AS total, MIN(created_at) AS first_at, MAX(created_at) AS last_at
       FROM activity_logs WHERE ${where.join(' AND ')}
       GROUP BY username ORDER BY MAX(created_at) DESC
       LIMIT $${params.length+1} OFFSET $${params.length+2}`,
      [...params, limit, offset]
    );
    // မျက်နှာပြင်တွင် ပြမည့် user များ၏ action အမျိုးအစား အရေအတွက် (breakdown) — တစ်ခါတည်း
    const names = [...new Set(rows.rows.map((r) => r.username).filter(Boolean))];
    const breakdown = {};
    if (names.length) {
      const b = await query(
        `SELECT username, action, COUNT(*)::int AS n FROM activity_logs
         WHERE ${where.join(' AND ')} AND username = ANY($${params.length+1})
         GROUP BY username, action`,
        [...params, names]
      );
      for (const r of b.rows) {
        if (!breakdown[r.username]) breakdown[r.username] = {};
        breakdown[r.username][r.action] = r.n;
      }
    }
    return res.json({
      total: count.n,
      items: rows.rows.map((r) => ({ ...r, breakdown: breakdown[r.username] || {} })),
    });
  }
  const count = await q1(`SELECT COUNT(*)::int AS n FROM activity_logs WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT * FROM activity_logs WHERE ${where.join(' AND ')}
     ORDER BY created_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});


// 🗓️ User တစ်ဦး၏ လုပ်ဆောင်ချက် အကျဉ်းချုပ် — ရက်/လ/နှစ် အလိုက် (Print out အတွက်)
router.get('/activity/summary', requirePerm('activity.view'), async (req, res) => {
  const { user_id, username, granularity = 'day', from, to } = req.query;
  const gran = ['day', 'month', 'year'].includes(granularity) ? granularity : 'day';
  const fmt = gran === 'year' ? 'YYYY' : gran === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
  const where = ['1=1'];
  const params = [];
  if (user_id) { where.push(`user_id = $${params.length+1}`); params.push(parseInt(user_id, 10)); }
  if (username) { where.push(`username = $${params.length+1}`); params.push(String(username)); }
  // 🕐 ရက်/လ/နှစ် ကို မြန်မာစံတော်ချိန် (Asia/Yangon) ဖြင့် တွက်သည် — DB session TimeZone (UTC စသည်)
  // ကို မှီခိုလျှင် ညနေ ၆:၃၀ နောက်ပိုင်း မှတ်တမ်းများ ရက် တစ်ရက် ရွေ့သွားမည်။
  if (from) { where.push(`(created_at AT TIME ZONE 'Asia/Yangon')::date >= $${params.length+1}::date`); params.push(String(from)); }
  if (to) { where.push(`(created_at AT TIME ZONE 'Asia/Yangon')::date <= $${params.length+1}::date`); params.push(String(to)); }
  const rows = await query(
    `SELECT period, SUM(n)::int AS total, jsonb_object_agg(action, n) AS actions FROM (
       SELECT to_char(created_at AT TIME ZONE 'Asia/Yangon', '${fmt}') AS period, action, COUNT(*)::int AS n
       FROM activity_logs WHERE ${where.join(' AND ')}
       GROUP BY 1, action
     ) t GROUP BY period ORDER BY period DESC`,
    params
  );
  let name = username || '';
  if (user_id) {
    const u = await q1('SELECT username FROM users WHERE id = $1', [parseInt(user_id, 10)]);
    name = u?.username || name;
  }
  res.json({ username: name, granularity: gran, rows: rows.rows });
});


// ---------------- PROPERTY CHANGE HISTORY (global) ----------------
// ?group=session — **တစ်ကြိမ် သိမ်းလိုက်သည့် ပြင်ဆင်မှု = row တစ်ခု** (field တစ်ခုချင်း row မ ဟုတ်)
//   rows တွင် `changes` (field · old_value · new_value) အားလုံး ပါလာသဖြင့် click → Details ကို
//   ထပ်ခေါ်စရာ မ လို (ပွဲတိုင်း field များ တစ်ခါတည်း ရောက်လာ)
router.get('/property-history', requirePerm('history.view'), async (req, res) => {
  const { property_id, q, from, to, group, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (property_id) { where.push(`ph.property_id = $${params.length+1}`); params.push(parseInt(property_id, 10)); }
  if (q) { where.push(`(p.code ILIKE $${params.length+1} OR p.title ILIKE $${params.length+1} OR ph.username ILIKE $${params.length+1})`); params.push(`%${q}%`); }
  // 🕐 ရက်စွဲ filter — မြန်မာစံတော်ချိန် (summary နှင့် တစ်ထပ်တည်း)
  if (from) { where.push(`(ph.changed_at AT TIME ZONE 'Asia/Yangon')::date >= $${params.length+1}::date`); params.push(String(from)); }
  if (to) { where.push(`(ph.changed_at AT TIME ZONE 'Asia/Yangon')::date <= $${params.length+1}::date`); params.push(String(to)); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  if (group === 'session') {
    // recordPropertyChanges က multi-row INSERT တစ်ချက်ဖြင့် ထည့်သဖြင့် field များသည်
    // `changed_at` တူညီသည် (transaction time) → (property · changed_at · changed_by) ဖြင့် စုစည်းနိုင်
    const count = await q1(
      `SELECT COUNT(*)::int AS n FROM (
         SELECT 1 FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id
         WHERE ${where.join(' AND ')}
         GROUP BY ph.property_id, ph.changed_at, ph.changed_by, ph.username
       ) t`,
      params
    );
    const rows = await query(
      `SELECT ph.property_id, p.code AS property_code, p.title AS property_title,
              ph.changed_at, ph.changed_by, ph.username,
              COUNT(*)::int AS field_count,
              json_agg(json_build_object('field', ph.field, 'old_value', ph.old_value, 'new_value', ph.new_value) ORDER BY ph.field) AS changes
       FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id
       WHERE ${where.join(' AND ')}
       GROUP BY ph.property_id, p.code, p.title, ph.changed_at, ph.changed_by, ph.username
       ORDER BY ph.changed_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
      [...params, limit, offset]
    );
    return res.json({ total: count.n, items: rows.rows });
  }
  const count = await q1(`SELECT COUNT(*)::int AS n FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT ph.*, p.title AS property_title, p.code AS property_code
     FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id
     WHERE ${where.join(' AND ')} ORDER BY ph.changed_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});


// 🗓️ အိမ်ခြံမြေ ပြောင်းလဲမှု အကျဉ်းချုပ် — ရက်/လ/နှစ် အလိုက် (Print out အတွက်)
router.get('/property-history/summary', requirePerm('history.view'), async (req, res) => {
  const { property_id, q, from, to, granularity = 'day' } = req.query;
  const gran = ['day', 'month', 'year'].includes(granularity) ? granularity : 'day';
  const fmt = gran === 'year' ? 'YYYY' : gran === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
  const where = ['1=1'];
  const params = [];
  if (property_id) { where.push(`ph.property_id = $${params.length+1}`); params.push(parseInt(property_id, 10)); }
  if (q) { where.push(`(p.code ILIKE $${params.length+1} OR p.title ILIKE $${params.length+1} OR ph.username ILIKE $${params.length+1})`); params.push(`%${q}%`); }
  // 🕐 ရက်/လ/နှစ် ကို မြန်မာစံတော်ချိန် (Asia/Yangon) ဖြင့် တွက်သည် (activity summary နှင့် တူ)
  if (from) { where.push(`(ph.changed_at AT TIME ZONE 'Asia/Yangon')::date >= $${params.length+1}::date`); params.push(String(from)); }
  if (to) { where.push(`(ph.changed_at AT TIME ZONE 'Asia/Yangon')::date <= $${params.length+1}::date`); params.push(String(to)); }
  const rows = await query(
    `SELECT period, COUNT(*)::int AS sessions, SUM(fields)::int AS fields FROM (
       SELECT to_char(ph.changed_at AT TIME ZONE 'Asia/Yangon', '${fmt}') AS period, ph.property_id, ph.changed_at, ph.changed_by, COUNT(*)::int AS fields
       FROM property_history ph LEFT JOIN properties p ON p.id = ph.property_id
       WHERE ${where.join(' AND ')}
       GROUP BY 1, ph.property_id, ph.changed_at, ph.changed_by
     ) t GROUP BY period ORDER BY period DESC`,
    params
  );
  res.json({ granularity: gran, rows: rows.rows });
});

export default router;
