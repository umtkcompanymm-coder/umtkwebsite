// ============================================================
//  🗑 အိမ်ခြံမြေ ဖျက်ခြင်း — တစ်နေရာတည်း စည်းမျဉ်း (admin · agent portal နှစ်ခုလုံး သုံး)
//  · အရောင်းအဝယ်/ကော်မရှင် မှတ်တမ်း ရှိလျှင် ဖျက်ခွင့် မ ပေး — ဒေတာ ချိတ်ဆက်မှု မ ပြတ်စေရ
//  · ဖျက်သူ၏ ကိုယ်ပိုင် စကားဝှက် (bcrypt) — auth.js change-password နှင့် တူညီ pattern
//  · admin ဆိုလျှင် အိမ် ကုဒ် အတိအကျ ထပ်တိုက် (agent က မ လို)
//  · media disk ဖိုင် + photo thumb ကို row များ မပျက်မီ ရှင်း — `safeUnlink` (tempArtifacts pattern)
// ============================================================
import path from 'path';
import bcrypt from 'bcryptjs';
import { query, q1 } from '../db.js';
import { UPLOAD_DIR } from '../middleware/upload.js';
import { safeUnlink } from './tempArtifacts.js';
import { logActivity } from './audit.js';
// ⚡ C-1 နောက်ဆက်တွဲ — ဖျက်ပြီးတာနှင့် `/locations` memo ကို ချက်ချင်း ဖျက်ရန်
import { invalidateMemo } from './publicCache.js';

export const DELETE_BLOCKED_MSG = 'ဤစာရင်းတွင် အရောင်းအဝယ်/ရောင်း/ငှား မှတ်တမ်း ရှိနေသဖြင့် ဖျက်၍ မရပါ — Status ကို “မရောင်းတော့ (withdrawn)” ပြောင်းပါ';
export const DELETE_NEED_PASSWORD_MSG = 'အတည်ပြုရန် ကိုယ်ပိုင် စကားဝှက် ရိုက်ထည့်ပါ';
export const DELETE_BAD_CODE_MSG = 'အိမ် ကုဒ် မ မှန်ပါ — ကုဒ်ကို အတိအကျ ရိုက်ထည့်ပါ';

/** ဖျက်လျှင် ဘာ ပျက်မည် — warning ပြရန် + block စစ်ရန် */
export async function getDeleteImpact(propertyId) {
  const r = await q1(
    `SELECT
       (SELECT COUNT(*)::int FROM transactions   WHERE property_id = $1) AS transactions,
       (SELECT COUNT(*)::int FROM inquiries      WHERE property_id = $1) AS inquiries,
       (SELECT COUNT(*)::int FROM property_media WHERE property_id = $1 AND kind = 'photo')    AS photos,
       (SELECT COUNT(*)::int FROM property_media WHERE property_id = $1 AND kind = 'video')    AS videos,
       (SELECT COUNT(*)::int FROM property_media WHERE property_id = $1 AND kind = 'document') AS documents`,
    [propertyId]
  );
  return { ...r, can_delete: r.transactions === 0 };
}

/** row ဖျက် + disk ဖိုင် ရှင်း + log — စစ်ဆေးမှု မ ပါ (takedown ကဲ့သို့ ကိုယ်တိုင် စစ်ပြီးသူ သုံးရန်) */
export async function deletePropertyRow(req, row, auditAction = 'delete_property') {
  // ဖိုင် ရှင်း (row များကို CASCADE က ဖျက်မည်) — orphan ဖိုင် မ ကျန်စေရ
  const media = await query('SELECT kind, filename FROM property_media WHERE property_id = $1', [row.id]);
  for (const m of media.rows) {
    if (!m.filename || path.basename(m.filename) !== m.filename) continue;
    const kind = ['photo', 'video', 'document'].includes(m.kind) ? m.kind : 'photo';
    safeUnlink(path.join(UPLOAD_DIR, kind, m.filename));
    if (kind === 'photo') safeUnlink(path.join(UPLOAD_DIR, 'photo', `thumb-${m.filename}.webp`));
  }
  await q1('DELETE FROM properties WHERE id = $1', [row.id]);
  invalidateMemo('properties:locations').catch(() => {}); // 🏙 filter datalist — ချက်ချင်း အသစ်
  invalidateMemo('count:').catch(() => {}); // 🔢 listing total (C-2) — ချက်ချင်း အသစ်
  invalidateMemo('search-terms').catch(() => {}); // 🔎 key-search datalist (C-4) — ချက်ချင်း အသစ်
  await logActivity(req.user, auditAction, 'property', row.id, {
    code: row.code, title: row.title, media_files: media.rowCount,
  });
  return media.rowCount;
}

/** ဖျက်ခွင့် စစ်ဆေးချက် အားလုံး — block → စကားဝှက် → (admin) ကုဒ် → ဖျက် */
export async function deletePropertyGuarded(req, res, row, { requireCode = false, auditAction = 'delete_property' } = {}) {
  const impact = await getDeleteImpact(row.id);
  if (!impact.can_delete) return res.status(409).json({ error: DELETE_BLOCKED_MSG, impact });

  const password = String(req.body?.password || '');
  if (!password) return res.status(400).json({ error: DELETE_NEED_PASSWORD_MSG, impact });
  const user = await q1('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const ok = await bcrypt.compare(password, user?.password_hash || '').catch(() => false);
  if (!ok) return res.status(403).json({ error: 'စကားဝှက် မမှန်ပါ', impact });

  if (requireCode) {
    const code = String(req.body?.code || '').trim().toUpperCase();
    if (code !== String(row.code || '').trim().toUpperCase()) {
      return res.status(400).json({ error: DELETE_BAD_CODE_MSG, impact });
    }
  }

  await deletePropertyRow(req, row, auditAction);
  return res.json({ ok: true });
}
