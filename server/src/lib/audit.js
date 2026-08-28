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
