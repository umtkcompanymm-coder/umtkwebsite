import { q1 } from '../db.js';

// Update လုပ်ချိန်တွင် ပြောင်းလဲသွားသော fields များကို နှိုင်းယှဉ် — [{ field, old, new }]
// (ဝန်ထမ်း လုပ်ဆောင်ချက်လွဲမှားမှု ခြေရာခံရန် ရည်ရွယ်သည်)
export function diffFields(oldRow = {}, newBody = {}, fields = []) {
  const changed = [];
  for (const f of fields) {
    if (newBody[f] === undefined) continue;
    const o = oldRow[f];
    const n = newBody[f];
    if (String(o ?? '') !== String(n ?? '')) {
      changed.push({ field: f, old: o ?? '', new: n ?? '' });
    }
  }
  return changed;
}

// Record a user action in the activity log
export async function logActivity(user, action, entityType = '', entityId = null, details = null) {
  try {
    await q1(
      `INSERT INTO activity_logs (user_id, username, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [user?.id ?? null, user?.username ?? 'system', action, entityType, entityId, details ? JSON.stringify(details) : null]
    );
  } catch (e) {
    console.error('[audit] failed to log activity', e.message);
  }
}

// ============================================================
// 🔐 M-10 — Security event logging — failed login / brute-force lock /
//  CSRF reject / inactive-login / OTP fail များကို activity_logs တွင် မှတ်သည်
//  (audit trail — admin က Admin Panel → Activity Log မှ ကြည့်နိုင်သည်)
//
//  Design:
//  · user_id မရှိ (anonymous attempt) — username အစား identifier hint သာ
//  · ⚠️ password လုံးဝ မသိမ်း · OTP code မသိမ်း · PII အနည်းငယ်သာ (identifier hint)
//  · fire-and-forget — promise ကို await မလုပ် · DB error ဖြစ်လျှင် console.error သာ
//    (logging ကြောင့် login/CSRF flow ကျိုးခြင်း မဖြစ်စေရ — best-effort)
//  · ip/ua — reverse proxy နောက်တွင် TRUST_PROXY ဖြင့် req.ip မှန်ရန် (index.js)
// ============================================================
export function logSecurityEvent(req, action, details = {}) {
  // fire-and-forget — caller (login/CSRF hot path) ကို မနှောင့်နှေးရ
  void Promise.resolve().then(async () => {
    try {
      const ip = req?.ip || req?.socket?.remoteAddress || '';
      const ua = String(req?.headers?.['user-agent'] || '').slice(0, 200);
      const body = req?.body || {};
      // identifier hint — password/OTP လုံးဝ မပါ (security: secrets မသိမ်းရန်)
      const rawId = String(body.username || body.email || body.identifier || '').trim();
      const idHint = rawId.length > 100 ? `${rawId.slice(0, 100)}…` : rawId;
      const dets = { ip, ua, ...details };
      if (idHint) dets.identifier = idHint;
      await q1(
        `INSERT INTO activity_logs (user_id, username, action, entity_type, entity_id, details)
         VALUES (NULL, $1, $2, 'security', NULL, $3)`,
        [idHint || 'anonymous', action, JSON.stringify(dets)]
      );
    } catch (e) {
      console.error('[audit] failed to log security event', action, e.message);
    }
  });
  // တစ်ဆက်တည်း console တွင်လည်း မှတ် — log aggregation/ops အတွက် (DB မရနိုင်ချိန်တွင်ပါ မြင်ရ)
  console.warn(`[security] ${action} ${JSON.stringify({ ip: req?.ip || req?.socket?.remoteAddress || '', ...(details.identifier ? { id: details.identifier } : {}) })}`);
}
