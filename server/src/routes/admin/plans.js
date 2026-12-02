// 🧩 admin — PLANS — CRUD · plan-expiry
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
import { normalizePlanFeatures } from '../../lib/monetization.js';
import { ensureDefaultPlan, ensureUniquePlanKey, parsePlanFeatures, slugify } from './shared.js';
const router = Router();

router.get('/plans', requirePerm('users.manage'), async (req, res) => {
  const rows = await query('SELECT * FROM plans ORDER BY sort_order ASC, id ASC LIMIT 500');
  res.json({ items: rows.rows.map((r) => ({ ...r, features: normalizePlanFeatures(r.features), price_monthly: Number(r.price_monthly) || 0 })) });
});


router.post('/plans', requirePerm('users.manage'), async (req, res) => {
  const b = req.body || {};
  if (!String(b.label || '').trim()) return res.status(400).json({ error: 'Plan အမည် ထည့်ရပါမည်' });
  let key = slugify(b.key !== undefined ? b.key : b.label);
  if (!key) return res.status(400).json({ error: 'Plan key (slug) မဖန်တီးနိုင်ပါ' });
  if (!(await ensureUniquePlanKey(key))) return res.status(400).json({ error: `Plan key '${key}' ရှိနှင့်ပြီးဖြစ်သည်` });
  let features;
  try { features = parsePlanFeatures(b.features); } catch (e) { return res.status(400).json({ error: e.message }); }
  const price = Math.max(0, Number(b.price_monthly) || 0);
  const row = await q1(
    `INSERT INTO plans (key, label, description, price_monthly, features, active, sort_order, is_default)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [key, String(b.label).trim(), String(b.description || '').trim(), price, features,
     b.active !== false, parseInt(b.sort_order, 10) || 0, !!b.is_default]
  );
  if (b.is_default) await query('UPDATE plans SET is_default = (id = $1)', [row.id]);
  await logActivity(req.user, 'create_plan', 'plan', row.id, { key, label: row.label });
  res.status(201).json({ plan: { ...row, features: normalizePlanFeatures(row.features), price_monthly: Number(row.price_monthly) || 0 } });
});


router.put('/plans/:id', requirePerm('users.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM plans WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Plan not found' });
  const b = req.body || {};
  const sets = [];
  const params = [];
  if (b.label !== undefined) {
    if (!String(b.label || '').trim()) return res.status(400).json({ error: 'Plan အမည် ထည့်ရပါမည်' });
    params.push(String(b.label).trim()); sets.push(`label = $${params.length}`);
  }
  if (b.key !== undefined) {
    const key = slugify(b.key);
    if (!key) return res.status(400).json({ error: 'Plan key (slug) မဖန်တီးနိုင်ပါ' });
    if (!(await ensureUniquePlanKey(key, id))) return res.status(400).json({ error: `Plan key '${key}' ရှိနှင့်ပြီးဖြစ်သည်` });
    params.push(key); sets.push(`key = $${params.length}`);
  }
  if (b.description !== undefined) { params.push(String(b.description || '').trim()); sets.push(`description = $${params.length}`); }
  if (b.price_monthly !== undefined) { params.push(Math.max(0, Number(b.price_monthly) || 0)); sets.push(`price_monthly = $${params.length}`); }
  if (b.features !== undefined) {
    let features;
    try { features = parsePlanFeatures(b.features); } catch (e) { return res.status(400).json({ error: e.message }); }
    params.push(features); sets.push(`features = $${params.length}`);
  }
  if (b.active !== undefined) { params.push(!!b.active); sets.push(`active = $${params.length}`); }
  if (b.sort_order !== undefined) { params.push(parseInt(b.sort_order, 10) || 0); sets.push(`sort_order = $${params.length}`); }
  if (b.is_default !== undefined) { params.push(!!b.is_default); sets.push(`is_default = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  params.push(id);
  const row = await q1(`UPDATE plans SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`, params);
  if (b.is_default) await query('UPDATE plans SET is_default = (id = $1)', [row.id]);
  await ensureDefaultPlan();
  await logActivity(req.user, 'update_plan', 'plan', row.id, { key: row.key, label: row.label });
  res.json({ plan: { ...row, features: normalizePlanFeatures(row.features), price_monthly: Number(row.price_monthly) || 0 } });
});


router.delete('/plans/:id', requirePerm('users.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM plans WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Plan not found' });
  // ⚠️ LIMIT သည် WHERE နောက်မှ ရမည် — `FROM users LIMIT 1 WHERE …` ဆိုလျှင် syntax error (500)
  const inUse = await q1('SELECT COUNT(*)::int AS n FROM users WHERE plan_id = $1 LIMIT 1', [id]);
  if (inUse.n > 0) return res.status(409).json({ error: `ဤ Plan ကို Portal အကောင့် ${inUse.n} ခုတွင် သုံးနေသည် — ဦးစွာ အကောင့်များ၏ Plan ကို ပြောင်းပါ` });
  const activeCount = await q1('SELECT COUNT(*)::int AS n FROM plans WHERE active = true');
  if (existing.active && activeCount.n <= 1) return res.status(409).json({ error: 'အနည်းဆုံး ဖွင့်ထားသော Plan တစ်ခု ရှိရမည်' });
  await q1('DELETE FROM plans WHERE id = $1', [id]);
  await ensureDefaultPlan();
  await logActivity(req.user, 'delete_plan', 'plan', id, { key: existing.key, label: existing.label });
  res.json({ ok: true });
});


// Plan ကုန်ခါနီး အကြောင်းကြားချက် — ချက်ချင်း run (နာရီတိုင်း auto လည်း ရှိသည် — ဤသည် manual trigger)
router.post('/plan-expiry/run', requirePerm('users.manage'), async (req, res) => {
  const { runPlanExpiryReminders } = await import('../../lib/planExpiryReminders.js');
  const result = await runPlanExpiryReminders();
  await logActivity(req.user, 'run_plan_expiry_reminders', 'system', null, { sent: result.sent, notified: result.notified?.length || 0 });
  res.json({ ok: true, ...result });
});

export default router;
