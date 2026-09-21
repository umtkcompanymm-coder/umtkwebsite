// ============================================================
//  📣 Customer broadcasts — Admin မှ ဝယ်သူ/ငှားသူ များထံ ကြေညာချက် ပို့ခြင်း
//
//  လက်ခံသူ (audience) ၃ မျိုး —
//    · all          — ဝယ်သူ/ငှားသူ အကောင့် အားလုံး (users.role = 'customer' · active)
//    · saved_search — ရှာဖွေမှု သိမ်းထားသူများ (အကြောင်းကြားချက် လိုချင်သူများသာ)
//    · ids          — Admin ရွေးထားသည့် အကောင့် id များ
//
//  ပို့ပုံ — customer_broadcasts တွင် တစ်ကြောင်း မှတ်ပြီး၊ ထို id ကို payload.broadcast_id
//  အဖြစ် ထည့်၍ customer_notifications (type='announcement') သို့ **တစ်ခါတည်း** ဖြန့်သည်
//  (INSERT … SELECT — လက်ခံသူ တစ်ဦးချင်း loop မလိုသဖြင့် ထောင်ပေါင်းများသော အကောင့်များလည် မြန်သည်)
//
//  လုံခြုံရေး — route က requirePerm('announcements.manage') ဖြင့် ကာထားသည်။
//  ဤဖိုင်ထဲတွင် audience → SQL ပြောင်းသည့် အပိုင်းကို **pure** ထားသည် —
//  test/broadcast-audience.test.js က DB မလိုဘဲ စစ်နိုင်ရန်။
// ============================================================
import { query } from '../db.js';

export const AUDIENCES = ['all', 'saved_search', 'ids'];

// လက်ခံသူ အများဆုံး — တစ်ကြိမ် ပို့လျှင် (စိတ်ကြိုက် ရွေးချယ်မှုတွင်) ဤအရေအတွက်ထက် မကျော်ရ
export const MAX_PICKED = 2000;

// ခေါင်းစဉ်/စာသား/လင့် ကို သန့်ရှင်းစေသည် (အလွတ် ခေါင်းစဉ် → error)
export function normalizeBroadcast({ title, body, link }) {
  const t = String(title ?? '').trim().slice(0, 160);
  if (!t) return { error: 'title_required' };
  return {
    title: t,
    body: String(body ?? '').trim().slice(0, 4000),
    link: sanitizeLink(link),
  };
}

// လင့် — အတွင်းလမ်းကြောင်း (/) သို့မဟုတ် http(s):// သာ ခွင့်ပြု (javascript: စသည် တားမည်)
export function sanitizeLink(v) {
  const s = String(v ?? '').trim().slice(0, 500);
  if (!s) return '';
  if (s.startsWith('/')) return s;
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

// audience + ရွေးထားသည့် id များ → { audience, ids } (အမှားရှိလျှင် { error })
export function normalizeAudience(audience, ids) {
  const a = String(audience ?? '').trim();
  if (!AUDIENCES.includes(a)) return { error: 'bad_audience' };
  if (a !== 'ids') return { audience: a, ids: [] };
  const list = [...new Set(
    (Array.isArray(ids) ? ids : [])
      .map((n) => parseInt(n, 10))
      .filter((n) => Number.isInteger(n) && n > 0)
  )];
  if (!list.length) return { error: 'ids_required' };
  if (list.length > MAX_PICKED) return { error: 'too_many_ids' };
  return { audience: a, ids: list };
}

// audience → ဝယ်သူ/ငှားသူ (users) ကို ရွေးသည့် WHERE အပိုင်း (alias `u` ကို သုံးသည်)
// ပြန်သည့် params — ids အတွက် id စာရင်း (စာရင်းထဲမှ အဆိုပါ id ရှိသူများ သာ — ဖောက်သည် မဟုတ်သူ ပါလာလျှင် မပါ)
export function audienceWhere(audience) {
  const base = `u.role = 'customer' AND u.active = true`;
  if (audience === 'saved_search') {
    return {
      where: `${base} AND EXISTS (SELECT 1 FROM customer_saved_searches s WHERE s.user_id = u.id)`,
      usesIds: false,
    };
  }
  if (audience === 'ids') return { where: `${base} AND u.id = ANY($1::int[])`, usesIds: true };
  return { where: base, usesIds: false };
}

// ပို့မည့် လူဦးရေ (Admin က မပို့မီ ကြိုတင်ကြည့်ရန်) — ids တွင် တကယ်ရှိသော ဖောက်သည်များသာ ရေတွက်
export async function countAudience({ audience, ids }) {
  const a = normalizeAudience(audience, ids);
  if (a.error) return { error: a.error };
  const { where, usesIds } = audienceWhere(a.audience);
  const r = await query(
    `SELECT COUNT(*)::int AS n FROM users u WHERE ${where}`,
    usesIds ? [a.ids] : []
  );
  return { audience: a.audience, ids: a.ids, count: r.rows[0].n };
}

// ပို့သည် — broadcast တစ်ကြောင်း မှတ် → လက်ခံသူများ၏ ခေါင်းလောင်းထဲ ဖြန့်
// ပြန်သည် { broadcast, recipients } — recipients = တကယ် ရောက်သွားသည့် အရေအတွက်
export async function sendBroadcast({ title, body, link, audience, ids, userId, audienceLabel }) {
  const content = normalizeBroadcast({ title, body, link });
  if (content.error) return { error: content.error };
  const a = normalizeAudience(audience, ids);
  if (a.error) return { error: a.error };

  const { where, usesIds } = audienceWhere(a.audience);
  const label = String(audienceLabel ?? '').slice(0, 200);

  const inserted = await query(
    `INSERT INTO customer_broadcasts (title, body, link, audience, audience_label, recipients_count, created_by)
     VALUES ($1, $2, $3, $4, $5, 0, $6)
     RETURNING id, title, body, link, audience, audience_label, recipients_count, created_by, created_at`,
    [content.title, content.body, content.link, a.audience, label, userId || null]
  );
  const broadcast = inserted.rows[0];

  // လက်ခံသူ အားလုံးထံ တစ်ခါတည်း (INSERT … SELECT) — အကောင့် မရှိလျှင် 0
  const payload = JSON.stringify({
    broadcast_id: broadcast.id,
    title: content.title,
    body: content.body,
    link: content.link,
  });
  const sent = await query(
    `INSERT INTO customer_notifications (user_id, type, payload, created_at)
     SELECT u.id, 'announcement', $${usesIds ? 2 : 1}::jsonb, now()
     FROM users u WHERE ${where}
     RETURNING id`,
    usesIds ? [a.ids, payload] : [payload]
  );
  const recipients = sent.rowCount || 0;

  const row = await query(
    `UPDATE customer_broadcasts SET recipients_count = $1 WHERE id = $2
     RETURNING id, title, body, link, audience, audience_label, recipients_count, created_by, created_at`,
    [recipients, broadcast.id]
  );
  return { broadcast: row.rows[0], recipients };
}

// 🧪 စမ်းသပ်ပို့ခြင်း — **မိမိထံသာ** (audience မလို၊ ဖောက်သည် အကောင့် မရှိသေးလျှင်လည် စမ်းနိုင်)
//
// ဘာကြောင့် လိုအပ်သနည်း — ကြေညာချက်သည် ဝယ်သူ/ငှားသူ အကောင့် ရှိမှသာ ပို့နိုင်သဖြင့်
// customer အကောင့် မရှိသေးသည့် DB (ဥပမာ dev) တွင် ပို့လမ်းကြောင်း တစ်ခုလုံးကို
// လက်တွေ့ စမ်း၍ မရနိုင် — ဤ function က မိမိ အကောင့်ထံ နမူနာ တစ်ခု ထည့်ပေးသည်။
//
// မှတ်ချက် — broadcast မှတ်တမ်း (customer_broadcasts) မဖန်တီးပါ (ဖောက်သည်ထံ မရောက်သဖြင့်
// လူဦးရေ/ဖတ်ပြီး စာရင်း မထိခိုက်စေရ)၊ audit log လည် မရေးပါ (လုံခြုံရေးနှင့် မသက်ဆိုင်)။
// payload.test = true ဖြင့် အမှတ်အသား ထားသဖြင့် နောက် စမ်းတိုင်း အဟောင်းကို အစားထိုးသည် —
// စမ်းသပ်မှုများ စုပုံမနေရ။
export async function sendTestToUser({ title, body, link, userId }) {
  const content = normalizeBroadcast({ title, body, link });
  if (content.error) return { error: content.error };
  const uid = parseInt(userId, 10);
  if (!Number.isInteger(uid) || uid <= 0) return { error: 'bad_user' };

  // ယခင် စမ်းသပ် အသိပေးချက်များကို ရှင်းသည် (တစ်ကြောင်းသာ ကျန်ရ — ထပ်ထပ်စမ်းလျှင် စုပုံမနေရ)
  await query(
    `DELETE FROM customer_notifications
     WHERE user_id = $1 AND type = 'announcement' AND payload->>'test' = 'true'`,
    [uid]
  );
  const row = await query(
    `INSERT INTO customer_notifications (user_id, type, payload, created_at)
     VALUES ($1, 'announcement', $2::jsonb, now())
     RETURNING id, type, payload, read_at, created_at`,
    [uid, JSON.stringify({ test: true, title: content.title, body: content.body, link: content.link })]
  );
  return { notification: row.rows[0] };
}

// လက်ရှိ စမ်းသပ် အသိပေးချက် (မရှိလျှင် null) — စာမျက်နှာ ပြန်ဖွင့်ချိန်တွင်လည် ပြရန်
export async function getTestForUser(userId) {
  const uid = parseInt(userId, 10);
  if (!Number.isInteger(uid) || uid <= 0) return { notification: null };
  const row = await query(
    `SELECT id, type, payload, read_at, created_at FROM customer_notifications
     WHERE user_id = $1 AND type = 'announcement' AND payload->>'test' = 'true'
     ORDER BY id DESC LIMIT 1`,
    [uid]
  );
  return { notification: row.rows[0] || null };
}

// စမ်းသပ် အသိပေးချက် ရှင်းလင်း (မိမိပိုင် သာ)
export async function clearTestForUser(userId) {
  const uid = parseInt(userId, 10);
  if (!Number.isInteger(uid) || uid <= 0) return { cleared: 0 };
  const r = await query(
    `DELETE FROM customer_notifications
     WHERE user_id = $1 AND type = 'announcement' AND payload->>'test' = 'true'`,
    [uid]
  );
  return { cleared: r.rowCount || 0 };
}

// ပို့ခဲ့သည့် မှတ်တမ်း — လက်ခံသူ အားလုံး ဖတ်ပြီး/မဖတ်ရသေး အရေအတွက်နှင့် တွဲပြသည်
export async function listBroadcasts({ limit = 50 } = {}) {
  const r = await query(
    `SELECT b.id, b.title, b.body, b.link, b.audience, b.audience_label, b.recipients_count,
            b.created_at, u.full_name AS created_by_name,
            COALESCE(n.total, 0)::int AS delivered,
            COALESCE(n.read, 0)::int AS read_count
     FROM customer_broadcasts b
     LEFT JOIN users u ON u.id = b.created_by
     LEFT JOIN (
       SELECT (payload->>'broadcast_id')::int AS bid,
              COUNT(*)::int AS total,
              COUNT(read_at)::int AS read
       FROM customer_notifications
       WHERE type = 'announcement' AND payload ? 'broadcast_id'
       GROUP BY 1
     ) n ON n.bid = b.id
     ORDER BY b.created_at DESC, b.id DESC
     LIMIT $1`,
    [Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200)]
  );
  return r.rows;
}

// လက်ခံသူ ရွေးရန် — ဝယ်သူ/ငှားသူ စာရင်း (အမည် · ဖုန်း · အီးမေးလ် · username ဖြင့် ရှာ)
export async function searchRecipients({ q = '', limit = 30, offset = 0 }) {
  const term = String(q ?? '').trim().slice(0, 80);
  const lim = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const like = `%${term}%`;
  const params = term ? [like] : [];
  const where = `u.role = 'customer' AND u.active = true${
    term ? ' AND (u.full_name ILIKE $1 OR u.username ILIKE $1 OR u.phone ILIKE $1 OR u.email ILIKE $1)' : ''
  }`;
  const total = await query(`SELECT COUNT(*)::int AS n FROM users u WHERE ${where}`, params);
  const rows = await query(
    `SELECT u.id, u.username, u.full_name, u.phone, u.email,
            (SELECT COUNT(*)::int FROM customer_saved_searches s WHERE s.user_id = u.id) AS saved_searches
     FROM users u WHERE ${where}
     ORDER BY u.full_name NULLS LAST, u.id
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, lim, off]
  );
  return { total: total.rows[0].n, items: rows.rows, limit: lim, offset: off };
}
