import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, q1 } from '../db.js';
import { getSetting } from '../lib/settings.js';
import { requireAuth, revokeUserSessions } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { ROLES, SUPERADMIN_ROLE, isAdminRole, isSuperAdminRole } from '../../../shared/roles.js';
import { logActivity } from '../lib/audit.js';
import { isPrimaryAdmin, setZipPassword } from '../lib/zipPassword.js';
import { normalizePlanFeatures } from '../lib/monetization.js';
// 🔐 Login OTP — code ပို့နိုင်သော လမ်း မရှိသော အကောင့်များ (Admin သတိပေးချက်)
import { auditOtpChannels } from '../lib/otpChannels.js';
// 🩺 DB health — 🚩 reports list က သုံးသည့် SQL ကိုပါ စစ်သည် (တူညီသော query)
import { REPORT_LIST_SQL } from '../lib/propertyReports.js';
// 📊 index အသုံးပြုမှု trend — script မ ပြေးဘဲ admin panel မှ ကြည့်ရန် (ဖတ်ရုံ)
import { INDEX_STATS_SQL, buildIndexReport, readIndexHistory } from '../lib/indexTrend.js';
// 📊 Wanted စာရင်း Excel export — ကြီးမားသော စာရင်းကို report အဖြစ် ထုတ်ရန်
import { XLSX_MIME, xlsxFile } from '../lib/excel.js';
import { buildBrandedPdfFile, pdfPageOptions } from '../lib/pdf.js';
import { streamFileAndDelete } from '../lib/tempArtifacts.js';

const router = Router();
router.use(requireAuth);

// ---------------- PLANS (Admin-defined — coding မလို) ----------------
// Plan = feature entitlements စာရင်း — { direct_contact, listing_limit, featured_limit }
// (listing_limit / featured_limit: null = အကန့်အသတ်မဲ့)
const PLAN_FEATURE_KEYS = ['direct_contact', 'listing_limit', 'featured_limit'];

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || null;
}

function parsePlanFeatures(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.direct_contact === 'boolean') out.direct_contact = raw.direct_contact;
  for (const k of ['listing_limit', 'featured_limit']) {
    const v = raw[k];
    if (v === null || v === undefined || v === '') out[k] = null;
    else {
      const n = parseInt(v, 10);
      if (Number.isNaN(n) || n < 0) throw new Error(`Invalid ${k}`);
      out[k] = n;
    }
  }
  return out;
}

async function ensureUniquePlanKey(key, exceptId) {
  if (!key) return null;
  const rows = await query(exceptId
    ? 'SELECT id FROM plans WHERE key = $1 AND id <> $2'
    : 'SELECT id FROM plans WHERE key = $1', [key, exceptId].filter((x) => x !== undefined));
  if (rows.rows.length) return false;
  return true;
}

async function ensureDefaultPlan() {
  const rows = await query("SELECT id FROM plans WHERE is_default = true AND active = true LIMIT 1");
  if (rows.rows.length) return;
  await query(`UPDATE plans SET is_default = true WHERE id = (SELECT id FROM plans WHERE active = true ORDER BY sort_order, id LIMIT 1)`);
}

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
  const { runPlanExpiryReminders } = await import('../lib/planExpiryReminders.js');
  const result = await runPlanExpiryReminders();
  await logActivity(req.user, 'run_plan_expiry_reminders', 'system', null, { sent: result.sent, notified: result.notified?.length || 0 });
  res.json({ ok: true, ...result });
});

// ---------------- USER GROUPS ----------------
router.get('/groups', requirePerm('groups.manage'), async (req, res) => {
  const rows = await query(
    `SELECT g.id, g.name, g.description, g.permissions, g.created_at, COUNT(u.id)::int AS user_count
     FROM user_groups g LEFT JOIN users u ON u.group_id = g.id
     GROUP BY g.id ORDER BY g.id LIMIT 200`);
  res.json({ items: rows.rows });
});

router.post('/groups', requirePerm('groups.manage'), async (req, res) => {
  const b = req.body || {};
  if (!b.name || !b.name.trim()) return res.status(400).json({ error: 'Group name required' });
  try {
    const row = await q1(
      `INSERT INTO user_groups (name, description, permissions) VALUES ($1,$2,$3)
       RETURNING id, name, description, permissions`,
      [b.name.trim(), b.description || '', Array.isArray(b.permissions) ? b.permissions : []]
    );
    await logActivity(req.user, 'create_group', 'user_group', row.id, { name: row.name });
    res.status(201).json({ group: row });
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Group name already exists' });
    throw e;
  }
});

router.put('/groups/:id', requirePerm('groups.manage'), async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  if (b.name !== undefined) { params.push(b.name.trim()); sets.push(`name = $${params.length}`); }
  if (b.description !== undefined) { params.push(b.description || ''); sets.push(`description = $${params.length}`); }
  if (Array.isArray(b.permissions)) { params.push(b.permissions); sets.push(`permissions = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  params.push(parseInt(req.params.id, 10));
  const row = await q1(`UPDATE user_groups SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id, name, description, permissions`, params);
  await logActivity(req.user, 'update_group', 'user_group', row.id, { name: row.name });
  res.json({ group: row });
});

router.delete('/groups/:id', requirePerm('groups.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  await q1('DELETE FROM user_groups WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_group', 'user_group', id);
  res.json({ ok: true });
});

// ---------------- USERS ----------------
router.get('/users', requirePerm('users.manage'), async (req, res) => {
  const rows = await query(
    `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.role, u.group_id,
            u.permissions, u.active, u.last_login, u.created_at, u.plan_tier, u.plan_until,
            u.listing_limit, u.featured_limit, u.direct_contact, u.plan_price_monthly,
            u.plan_id, p.key AS plan_key, p.label AS plan_label, p.price_monthly AS plan_price_monthly_default,
            p.features AS plan_features,
            u.credit_balance, g.name AS group_name
     FROM users u
     LEFT JOIN plans p ON p.id = u.plan_id
     LEFT JOIN user_groups g ON g.id = u.group_id
     ORDER BY u.id LIMIT 5000`);
  res.json({ items: rows.rows });
});

// 🔐 Login OTP channel audit — otp_enabled='1' ဖြစ်နေချိန်တွင် OTP မေးလို့မရသော (code ပို့စရာ လမ်းမရှိ)
// အကောင့်များကို Admin ကို သိသာစွာ ပြရန် — role:agent/customer မှလွဲ၍ no_delivery_channel
// အကောင့်များ (staff/admin/manager/viewer) သည် **ဝင်ခွင့် မရှိတော့ပါ** (login 403 · login_otp_blocked)။
// User ဘက်တွင် 400 dead-end error မပေးတော့ဘဲ admin ဘက်မှ ဖြေရှင်းနိုင်ရန် (email/ဖုန်း ထည့် · Email/SMS ဆက်တင် ဖွင့်)
router.get('/otp-channel-audit', requirePerm('users.manage', 'settings.manage'), async (req, res) => {
  // ⚠️ active သာ — suspended/deactivated account များ မပါစေရ (login မဝင်နိုင်သော account ကို at-risk အဖြစ် မပြ)
  const rows = await query(
    `SELECT id, username, full_name, email, phone, role, active, otp_method, totp_enabled, totp_secret
     FROM users WHERE active ORDER BY id`);
  const { sms_enabled, telegram_enabled, mail_enabled, at_risk } = await auditOtpChannels(rows.rows);
  res.json({
    otp_enabled: (await getSetting('otp_enabled')) === '1',
    // 📝 အကောင့်အသစ်ဖွင့်ချိန် OTP — Admin ကို "ဖွင့်ထားပြီး code ပို့နိုင်သေးလား" ကို ချက်ချင်း မြင်စေရ
    // (ဖွင့်ထားပြီး Email/SMS လမ်း မရှိလျှင် အကောင့်ဖွင့်ခြင်း fail-closed ပိတ်နေမည် — AdminPanel က သတိပေးသည်)
    register_otp_enabled: (await getSetting('register_otp_enabled')) === '1',
    channels: { email: mail_enabled, sms: sms_enabled, telegram: telegram_enabled },
    total: rows.rows.length,
    at_risk_count: at_risk.length,
    // ⚠️ totp_secret ကို response မှ ဖယ် (2FA secret မပေါက်ရ) — Boolean(2FA ဖွင့်ထား/မထား) သာ ပြသည်
    at_risk: at_risk.map((u) => ({
      id: u.id, username: u.username, full_name: u.full_name, email: u.email, phone: u.phone,
      role: u.role, active: u.active, otp_method: u.otp_method, totp_enabled: Boolean(u.totp_enabled),
      skip_reason: u.skip_reason,
    })),
  });
});

// 💳 Per-account overrides — အကောင့်တစ်ခုချင်းစီအတွက် စိတ်ကြိုက်သတ်မှတ်
//   featured_limit     — ⭐ ထိပ်တန်းစာရင်း အများဆုံး (999999 = Plan အတိုင်း)
//   direct_contact     — ဖောက်သည်က တိုက်ရိုက် ဆက်သွယ်ခွင့် (null/'' = Plan အတိုင်း)
//   plan_price_monthly — ထိုအကောင့်အတွက် သီးသန့် လစဉ်ကြေး (null/'' = Plan ဈေး)
// (listing_limit ကို အောက်တွင် သီးသန့်စစ်သည် — sentinel စနစ်တူညီ)
function parsePerAccountFields(b) {
  const out = {};
  if (b.featured_limit !== undefined) {
    const fl = b.featured_limit === null || b.featured_limit === '' || b.featured_limit === 'auto'
      ? 999999
      : parseInt(b.featured_limit, 10);
    if (Number.isNaN(fl) || fl < 0) return { error: 'Invalid featured_limit' };
    out.featured_limit = fl;
  }
  if (b.direct_contact !== undefined) {
    if (b.direct_contact === null || b.direct_contact === '' || b.direct_contact === 'auto') out.direct_contact = null;
    else if (typeof b.direct_contact === 'boolean') out.direct_contact = b.direct_contact;
    else if (b.direct_contact === 'true') out.direct_contact = true;
    else if (b.direct_contact === 'false') out.direct_contact = false;
    else return { error: 'Invalid direct_contact' };
  }
  if (b.plan_price_monthly !== undefined) {
    if (b.plan_price_monthly === null || b.plan_price_monthly === '' || b.plan_price_monthly === 'auto') out.plan_price_monthly = null;
    else {
      const p = Number(b.plan_price_monthly);
      if (!Number.isFinite(p) || p < 0) return { error: 'Invalid plan_price_monthly' };
      out.plan_price_monthly = p;
    }
  }
  return out;
}

// plan_id (သို့) plan_tier → plan_id နှင့် plan_tier (compat) နှစ်ခုစလုံး သတ်မှတ်ပေးသည်
async function resolvePlanFields(b) {
  const out = {};
  let planId = b.plan_id !== undefined && b.plan_id !== null && b.plan_id !== '' ? parseInt(b.plan_id, 10) : undefined;
  let tier = b.plan_tier;
  if (planId !== undefined) {
    if (Number.isNaN(planId)) return { error: 'Invalid plan_id' };
    const p = await q1('SELECT * FROM plans WHERE id = $1', [planId]);
    if (!p) return { error: 'Plan not found' };
    out.plan_id = planId;
    // compat — plan_tier ကို ထပ်တူပြု (isPaid()/badge အတွက်): free/paid key သို့မဟုတ် direct_contact ပေါ်မူတည်
    const feats = normalizePlanFeatures(p.features);
    tier = (p.key === 'free' || p.key === 'paid') ? p.key : (feats.direct_contact ? 'paid' : 'free');
  }
  if (tier !== undefined) {
    if (!['free', 'paid'].includes(tier)) return { error: 'Invalid plan_tier' };
    out.plan_tier = tier;
  }
  return out;
}

router.post('/users', requirePerm('users.manage'), async (req, res) => {
  const b = req.body || {};
  // 🌐 စနစ်၏ မူရင်း ဘာသာစကား (မြန်မာ) ဖြင့်သာ — အင်္ဂလိပ် စာသား မ ပြန် (admin.js ၏ အခြား error များနှင့် တူ)
  if (!b.username || !b.password) return res.status(400).json({ error: 'အသုံးပြုသူအမည် နှင့် စကားဝှက် ထည့်ပါ', code: 'login_fields_required' });
  // 🔐 Role — သတ်မှတ်ထားသော စာရင်းသာ (DB CHECK မကျမီ ရှင်းလင်းသော error)
  if (b.role !== undefined && !ROLES.includes(String(b.role))) {
    return res.status(400).json({ error: `အခန်းကဏ္ဍ မမှန်ပါ — ${ROLES.join(' / ')}` });
  }
  // 🔐 ဆူပါ အက်ဒမင် ဖန်တီးခြင်းကို ဆူပါ အက်ဒမင် သာ လုပ်နိုင်သည် (admin က ခွင့်ပြုချက် မြှင့်တင်၍ မရ)
  if (String(b.role) === SUPERADMIN_ROLE && !isSuperAdminRole(req.user.role)) {
    return res.status(403).json({ error: 'ဆူပါ အက်ဒမင် အကောင့် ဖန်တီးခြင်းကို ဆူပါ အက်ဒမင် သာ လုပ်နိုင်ပါသည်' });
  }
  // 🔐 (2026-10-23) Admin အကောင့် ဖန်တီးခြင်းကို Admin/Super Admin သာ —
  // users.manage ရှိ non-admin (manager/staff) ဖြင့် admin အဆင့် မမြှင့်တင်နိုင်စေရ (privilege escalation)
  if (isAdminRole(String(b.role)) && !isAdminRole(req.user.role)) {
    return res.status(403).json({ error: 'Admin အကောင့် ဖန်တီးခြင်းကို Admin / Super Admin သာ လုပ်နိုင်ပါသည်' });
  }
  const hash = await bcrypt.hash(b.password, 10);
  try {
    // 📛 duplicate email/phone ကာကွယ် — 409 (ထပ်နေသော အကောင့် အသစ် မဖန်တီးစေရန်)
    if (b.email && String(b.email).trim()) {
      const ex = await q1('SELECT username FROM users WHERE LOWER(email) = LOWER($1)', [String(b.email).trim()]);
      if (ex) return res.status(409).json({ error: `ဤ email ဖြင့် အကောင့် ရှိပြီးသားပါ (@${ex.username}) — အခြား email သုံးပါ သို့မဟုတ် Portal အကောင့်များ မှ duplicate များကို 🔀 Merge လုပ်ပါ` });
    }
    if (b.phone && String(b.phone).trim()) {
      const ex = await q1('SELECT username FROM users WHERE phone = $1', [String(b.phone).trim()]);
      if (ex) return res.status(409).json({ error: `ဤ ဖုန်းနံပါတ်ဖြင့် အကောင့် ရှိပြီးသားပါ (@${ex.username})` });
    }
    const pf = await resolvePlanFields(b);
    if (pf.error) return res.status(400).json({ error: pf.error });
    const planTier = pf.plan_tier !== undefined ? pf.plan_tier : 'free';
    const planId = pf.plan_id !== undefined ? pf.plan_id : null;
    const planUntil = b.plan_until ? new Date(b.plan_until) : null;
    // listing_limit — အကောင့်အတွက် ကိုယ်တိုင် စာရင်း limit (999999 = Plan အတိုင်း auto)
    const listingLimit = b.listing_limit === undefined || b.listing_limit === null || b.listing_limit === ''
      ? 999999
      : Math.max(0, parseInt(b.listing_limit, 10) || 0);
    // 💳 per-account overrides — featured_limit · direct_contact · plan_price_monthly
    const pa = parsePerAccountFields(b);
    if (pa.error) return res.status(400).json({ error: pa.error });
    const featuredLimit = pa.featured_limit !== undefined ? pa.featured_limit : 999999;
    const row = await q1(
      `INSERT INTO users (username, password_hash, full_name, email, phone, role, group_id, permissions, active, plan_tier, plan_until, plan_id, listing_limit, featured_limit, direct_contact, plan_price_monthly)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id, username, full_name, role, group_id, permissions, active, plan_tier, plan_until, plan_id, listing_limit, featured_limit, direct_contact, plan_price_monthly`,
      [b.username.trim(), hash, b.full_name || '', b.email || '', b.phone || '', b.role || 'staff',
       b.group_id ? parseInt(b.group_id, 10) : null, Array.isArray(b.permissions) ? b.permissions : [], b.active !== false, planTier, planUntil, planId, listingLimit,
       featuredLimit, pa.direct_contact !== undefined ? pa.direct_contact : null, pa.plan_price_monthly !== undefined ? pa.plan_price_monthly : null]
    );
    await logActivity(req.user, 'create_user', 'user', row.id, { username: row.username });
    res.status(201).json({ user: row });
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Username already exists' });
    throw e;
  }
});

router.put('/users/:id', requirePerm('users.manage'), async (req, res) => {
  const b = req.body || {};
  const editId = parseInt(req.params.id, 10);
  if (b.role !== undefined && !ROLES.includes(String(b.role))) {
    return res.status(400).json({ error: `အခန်းကဏ္ဍ မမှန်ပါ — ${ROLES.join(' / ')}` });
  }
  // 🔐 ဆူပါ အက်ဒမင် ခန့်/ဖျက် (role ပြောင်း) ကို ဆူပါ အက်ဒမင် သာ လုပ်နိုင်သည်
  const targetRow = await q1('SELECT role FROM users WHERE id = $1', [editId]);
  if (!targetRow) return res.status(404).json({ error: 'User မတွေ့ပါ' });
  if (!isSuperAdminRole(req.user.role)
    && (String(b.role) === SUPERADMIN_ROLE || targetRow.role === SUPERADMIN_ROLE)) {
    return res.status(403).json({ error: 'ဆူပါ အက်ဒမင် အကောင့်ကို ဆူပါ အက်ဒမင် သာ ပြင်ဆင်နိုင်ပါသည်' });
  }
  // 🔐 (2026-10-23) Admin အဆင့်သို့ တက်ခြင်း/ပြင်ခြင်း · admin အကောင့်ကို ပြင်ခြင်း —
  // users.manage ရှိ non-admin ဖြင့် escalation မဖြစ်စေရ (target ကိုယ်တိုင် admin ဖြစ်လျှင်လည်း ပိတ်)
  if (!isAdminRole(req.user.role) && (isAdminRole(String(b.role)) || isAdminRole(String(targetRow.role)))) {
    return res.status(403).json({ error: 'Admin / Super Admin အကောင့်များကို Admin အဆင့်သာ ဖန်တီး/ပြင်ဆင်နိုင်ပါသည်' });
  }
  // 📛 duplicate email/phone ကာကွယ် — ကိုယ့်အကောင့်ကိုယ် မဟုတ်သူနှင့် တူလျှင် 409
  if (b.email !== undefined && String(b.email).trim()) {
    const ex = await q1('SELECT username FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2', [String(b.email).trim(), editId]);
    if (ex) return res.status(409).json({ error: `ဤ email ဖြင့် အကောင့် ရှိပြီးသားပါ (@${ex.username})` });
  }
  if (b.phone !== undefined && String(b.phone).trim()) {
    const ex = await q1('SELECT username FROM users WHERE phone = $1 AND id <> $2', [String(b.phone).trim(), editId]);
    if (ex) return res.status(409).json({ error: `ဤ ဖုန်းနံပါတ်ဖြင့် အကောင့် ရှိပြီးသားပါ (@${ex.username})` });
  }
  const sets = [];
  const params = [];
  for (const f of ['full_name', 'email', 'phone', 'role', 'active']) {
    if (b[f] !== undefined) { params.push(b[f]); sets.push(`${f} = $${params.length}`); }
  }
  if (b.group_id !== undefined) { params.push(b.group_id ? parseInt(b.group_id, 10) : null); sets.push(`group_id = $${params.length}`); }
  if (Array.isArray(b.permissions)) { params.push(b.permissions); sets.push(`permissions = $${params.length}`); }
  if (b.plan_tier !== undefined || b.plan_id !== undefined) {
    const pf = await resolvePlanFields(b);
    if (pf.error) return res.status(400).json({ error: pf.error });
    if (pf.plan_id !== undefined) { params.push(pf.plan_id); sets.push(`plan_id = $${params.length}`); }
    if (pf.plan_tier !== undefined) { params.push(pf.plan_tier); sets.push(`plan_tier = $${params.length}`); }
  }
  if (b.plan_until !== undefined) {
    const until = b.plan_until ? new Date(b.plan_until) : null;
    if (until && isNaN(until.getTime())) return res.status(400).json({ error: 'Invalid plan_until' });
    params.push(until); sets.push(`plan_until = $${params.length}`);
  }
  if (b.listing_limit !== undefined) {
    // '' / null → 999999 (Plan အတိုင်း auto) · ဂဏန်း → ထိုအကောင့်အတွက် manual hard cap
    const ll = b.listing_limit === null || b.listing_limit === '' ? 999999 : parseInt(b.listing_limit, 10);
    if (Number.isNaN(ll) || ll < 0) return res.status(400).json({ error: 'Invalid listing_limit' });
    params.push(ll); sets.push(`listing_limit = $${params.length}`);
  }
  // 💳 per-account overrides (⭐ featured · ဖောက်သည် တိုက်ရိုက် · လစဉ်ကြေး) — Plan အတိုင်း ပြန်သွားရန် '' / null / 'auto'
  const pa = parsePerAccountFields(b);
  if (pa.error) return res.status(400).json({ error: pa.error });
  for (const f of ['featured_limit', 'direct_contact', 'plan_price_monthly']) {
    if (pa[f] !== undefined) { params.push(pa[f]); sets.push(`${f} = $${params.length}`); }
  }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
  params.push(editId);
  const row = await q1(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING id, username, full_name, role, group_id, permissions, active`, params);
  await logActivity(req.user, 'update_user', 'user', row.id, { username: row.username });
  res.json({ user: row });
});

// 💳 Lead unlock credit — agent အကောင့်၏ balance ထည့်/ဖြုတ် (delta — အနှုတ်လည်း ရ)
// Free agent များ ဝယ်ထားသည့် credit ဖြင့် lead (မေးမြန်းချက်) ဖွင့်နိုင်ရန် — Admin မှ စီမံ။
router.post('/users/:id/credits', requirePerm('users.manage'), async (req, res) => {
  const targetId = parseInt(req.params.id, 10);
  const target = await q1('SELECT id, username, role FROM users WHERE id = $1', [targetId]);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.role !== 'agent') return res.status(400).json({ error: 'Credit balance သည် agent အကောင့်များအတွက်သာ (role=agent)' });
  const delta = parseInt(req.body?.delta, 10);
  if (!Number.isFinite(delta) || delta === 0) return res.status(400).json({ error: 'delta (ဂဏန်း — အပေါင်း/အနှုတ်) လိုအပ်ပါသည်' });
  const row = await q1(
    `UPDATE users SET credit_balance = GREATEST(0, credit_balance + $1) WHERE id = $2 RETURNING credit_balance`,
    [delta, targetId]
  );
  await logActivity(req.user, delta > 0 ? 'grant_credits' : 'revoke_credits', 'user', targetId, { delta, balance: row.credit_balance });
  res.json({ ok: true, credit_balance: row.credit_balance });
});

router.post('/users/:id/reset-password', requirePerm('users.manage'), async (req, res) => {
  const b = req.body || {};
  if (!b.password || b.password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  const targetId = parseInt(req.params.id, 10);
  // 🔐 (2026-10-23) — admin/superadmin အကောင့်၏ စကားဝှက်ကို အဆင့်တူ/အထက်သာ ပြန်သတ်မှတ်နိုင်
  // (non-admin ဖြင့် admin takeover = escalation · admin ဖြင့် superadmin takeover မဖြစ်စေရ)
  const target = await q1('SELECT role FROM users WHERE id = $1', [targetId]);
  if (target && !isSuperAdminRole(req.user.role) && isSuperAdminRole(String(target.role))) {
    return res.status(403).json({ error: 'ဆူပါ အက်ဒမင် အကောင့်၏ စကားဝှက်ကို ဆူပါ အက်ဒမင် သာ ပြန်သတ်မှတ်နိုင်ပါသည်' });
  }
  if (target && !isAdminRole(req.user.role) && isAdminRole(String(target.role))) {
    return res.status(403).json({ error: 'Admin / Super Admin အကောင့်၏ စကားဝှက်ကို Admin အဆင့်သာ ပြန်သတ်မှတ်နိုင်ပါသည်' });
  }
  const hash = await bcrypt.hash(b.password, 10);
  await q1('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, targetId]);
  // 🔐 M-1 — admin က စကားဝှက် ပြန်သတ်မှတ်ပြီးနောက် ထို user ၏ session + remember-device tokens အားလုံး ရုပ်သိမ်း
  await revokeUserSessions(targetId);
  await logActivity(req.user, 'reset_password', 'user', targetId);
  // အဓိက admin ၏ စကားဝှက်ကို reset လုပ်ပါက backup ZIP password ကိုလည်း ထပ်တူပြုသည်
  if (await isPrimaryAdmin(parseInt(req.params.id, 10))) await setZipPassword(b.password);
  res.json({ ok: true });
});

// 🗑 အကောင့် ဖျက်ခြင်း — အရောင်းအဝယ်/ရောင်း/ငှား မှတ်တမ်း ရှိနေလျှင် လုံးဝ ပိတ်
//    (သူ ဖန်တီးသည့် မှတ်တမ်း + သူပိုင် အိမ်၏ မှတ်တမ်း — ကော်မရှင် ချိတ်ဆက်မှု မ ပြတ်စေရ)
//    ဖျက်မည့် အစား “အကောင့် ပိတ်” (active=false) သို့ “Merge” (ဒေတာ ရွှေ့) ကို သုံးရန်
router.delete('/users/:id', requirePerm('users.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (id === req.user.id) return res.status(400).json({ error: 'Cannot delete your own account' });
  const { deals } = await q1(
    `SELECT (SELECT COUNT(*)::int FROM transactions WHERE created_by = $1)
          + (SELECT COUNT(*)::int FROM transactions t JOIN properties p ON p.id = t.property_id
               WHERE p.owner_user_id = $1) AS deals`,
    [id]
  );
  if (deals > 0) {
    return res.status(409).json({
      error: `ဤအကောင့်တွင် အရောင်းအဝယ်/ရောင်း/ငှား မှတ်တမ်း ${deals} ခု ရှိနေသဖြင့် ဖျက်၍ မရပါ — အကောင့်ကို “ပိတ်” လုပ်ပါ (သို့) အခြား အကောင့်သို့ Merge လုပ်ပါ`,
    });
  }
  await q1('DELETE FROM users WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_user', 'user', id);
  res.json({ ok: true });
});

// 🔀 Merge — duplicate အကောင့်၏ ဒေတာ (အိမ်ခြံမြေ) ကို target အကောင့်ထံ ရွှေ့ပြီး source ကို ဖျက်သည်
// (register/admin က email/phone duplicate 409 ပိတ်ထားသော်လည်း — အရင်က ဖြစ်နေခဲ့သော duplicate များကို ဤနေရာမှ ရှင်းသည်)
router.post('/users/:id/merge', requirePerm('users.manage'), async (req, res) => {
  const src = parseInt(req.params.id, 10);
  const dst = parseInt(req.body?.into, 10);
  if (!src || !dst) return res.status(400).json({ error: 'into (target user id) လိုအပ်ပါသည်' });
  if (src === dst) return res.status(400).json({ error: 'ကိုယ့်ကိုယ်ကို merge မလုပ်နိုင်ပါ' });
  const s = await q1('SELECT id, username, role FROM users WHERE id = $1', [src]);
  const d = await q1('SELECT id, username, role FROM users WHERE id = $1', [dst]);
  if (!s || !d) return res.status(404).json({ error: 'User not found' });
  if (isAdminRole(s.role) || isAdminRole(d.role)) return res.status(400).json({ error: 'Admin အကောင့်များကို merge မလုပ်နိုင်ပါ' });
  // အိမ်ခြံမြေ — ပိုင်ရှင်/ဖန်တီးသူ အကုန် target သို့ ရွှေ့ (inquiries များက property မှတဆင့် ပါသွားသည်)
  // 🗑 အရောင်းအဝယ် မှတ်တမ်း၏ “ဖန်တီးသူ” ကိုပါ target သို့ ရွှေ့ — user ဖျက်လိုက်ချိန် ချိတ်ဆက်မှု မ ပြတ်စေရ
  const deals = await query('UPDATE transactions SET created_by = $1 WHERE created_by = $2 RETURNING id', [dst, src]);
  const props = await query('UPDATE properties SET owner_user_id = $1, created_by = $1 WHERE owner_user_id = $2 RETURNING id', [dst, src]);
  await query('UPDATE properties SET created_by = $1 WHERE created_by = $2 AND owner_user_id IS NULL', [dst, src]);
  await q1('DELETE FROM users WHERE id = $1', [src]);
  await logActivity(req.user, 'merge_user', 'user', src, { into: dst, properties: props.rowCount, transactions: deals.rowCount, from: s.username, to: d.username });
  res.json({ ok: true, properties: props.rowCount });
});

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

// ---------------- INQUIRIES (from website) ----------------
// Dashboard အတွက် — မဖတ်ရသေးသော (status='new') မေးမြန်းချက် အရေအတွက်
router.get('/inquiries/new-count', requirePerm('inquiries.manage'), async (req, res) => {
  const row = await q1("SELECT COUNT(*)::int AS n FROM inquiries WHERE status = 'new'");
  res.json({ count: row.n });
});

// 🔢 Quick-view counts — routed_to × status အလိုက် အရေအတွက် (tab badges အတွက်)
router.get('/inquiries/counts', requirePerm('inquiries.manage'), async (req, res) => {
  const rows = await query(
    `SELECT routed_to, status, COUNT(*)::int AS n
     FROM inquiries
     WHERE routed_to IN ('company','agent') AND status IN ('new','contacted','closed')
     GROUP BY routed_to, status`
  );
  const by = {};
  for (const r of rows.rows) {
    by[r.routed_to] = by[r.routed_to] || {};
    by[r.routed_to][r.status] = r.n;
  }
  const tot = await q1(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE routed_to = 'company')::int AS company,
            COUNT(*) FILTER (WHERE routed_to = 'agent')::int AS agent
     FROM inquiries`
  );
  res.json({
    company: by.company || {},
    agent: by.agent || {},
    company_total: tot.company || 0,
    agent_total: tot.agent || 0,
    total: tot.total || 0,
  });
});

// 📊 မေးမြန်းချက် Ops အစီရင်ခံစာ — လမ်းကြောင်း (Company/Agent) အလိုက် volume နှင့်
// တာဝန်ခံဝန်ထမ်းများ၏ “လက်ခံချိန်” (assigned_at → accepted_at) / “ပထမဆုံး ဖြေကြားချိန်” (created_at → ပထမ reply)။
// ⚠️ ဤ route သည် `/inquiries/:id` မတိုင်မီ ရှိရမည် (မဟုတ်လျှင် 'report' သည် id အဖြစ် ဖတ်ခံရမည်)။
// ⏱️ မိနစ်ဖြင့် တွက်သည် — UI က နာရီ/ရက် အဖြစ် ပြောင်းပြသည်။
router.get('/inquiries/report', requirePerm('inquiries.manage'), async (req, res) => {
  const dateOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  const from = dateOk(String(req.query.from || '')) ? String(req.query.from) : null;
  const to = dateOk(String(req.query.to || '')) ? String(req.query.to) : null;
  // ကာလ စစ်ထုတ်မှု — ဖန်တီးချိန် (created_at) အပေါ် သာ (အစီရင်ခံစာ ကာလနှင့် တူညီသော အခြေခံ)
  const params = [];
  const where = ['1=1'];
  if (from) { params.push(from); where.push(`i.created_at >= $${params.length}::date`); }
  if (to) { params.push(to); where.push(`i.created_at < ($${params.length}::date + INTERVAL '1 day')`); }
  const W = where.join(' AND ');
  const ACCEPT_MIN = `EXTRACT(EPOCH FROM (i.accepted_at - i.assigned_at)) / 60`;
  const FIRST_REPLY_MIN = `EXTRACT(EPOCH FROM (fr.replied_at - i.created_at)) / 60`;

  // (၁) ခြုံငုံ — volume · status · တာဝန်ခွဲဝေမှု အခြေအနေ · ပျမ်းမျှ လက်ခံချိန်
  const summary = await q1(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE i.routed_to = 'company')::int AS company,
            COUNT(*) FILTER (WHERE i.routed_to = 'agent')::int AS agent,
            COUNT(*) FILTER (WHERE i.status = 'new')::int AS new,
            COUNT(*) FILTER (WHERE i.status = 'contacted')::int AS contacted,
            COUNT(*) FILTER (WHERE i.status = 'closed')::int AS closed,
            COUNT(*) FILTER (WHERE i.assigned_to IS NULL)::int AS unassigned,
            COUNT(*) FILTER (WHERE i.assigned_to IS NULL AND i.status = 'new')::int AS backlog,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL)::int AS assigned,
            COUNT(*) FILTER (WHERE i.accepted_at IS NOT NULL)::int AS accepted,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL AND i.accepted_at IS NULL)::int AS pending_accept,
            ROUND(AVG(${ACCEPT_MIN}) FILTER (WHERE i.accepted_at IS NOT NULL AND i.assigned_at IS NOT NULL))::int AS avg_accept_min
     FROM inquiries i WHERE ${W}`, params
  );
  // (၂) ဖြေဆိုချိန် — ဤကာလအတွင်း ဝင်လာသည့် မေးမြန်းချက်များ အပေါ် “ပထမဆုံး reply” သာ (။နောက်ဆက်တွဲ reply များ မရောစေရ)
  const repliesQ = (groupBy, groupCols) => query(
    `WITH first_reply AS (
       SELECT inquiry_id, MIN(created_at) AS replied_at FROM inquiry_replies GROUP BY inquiry_id
     )
     SELECT ${groupCols}
            COUNT(fr.inquiry_id)::int AS replied,
            ROUND(AVG(${FIRST_REPLY_MIN}))::int AS avg_first_reply_min
     FROM inquiries i
     LEFT JOIN first_reply fr ON fr.inquiry_id = i.id
     WHERE ${W}
     ${groupBy}`, params
  );
  // ⚠️ COUNT(*) က “reply ရှိသည့် မေးမြန်းချက်” အရေအတွက်သာ — fr.inquiry_id IS NULL များ မပါ (LEFT JOIN ဖြစ်သဖြင့်)
  const replyAll = (await repliesQ('', '')).rows[0] || {};

  // (၃) လမ်းကြောင်း အလိုက် (Company / Agent) — volume · status · ခွဲဝေမှု · ဖြေဆိုချိန်
  const byChannel = await query(
    `SELECT i.routed_to,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE i.status = 'new')::int AS new,
            COUNT(*) FILTER (WHERE i.status = 'contacted')::int AS contacted,
            COUNT(*) FILTER (WHERE i.status = 'closed')::int AS closed,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL)::int AS assigned,
            COUNT(*) FILTER (WHERE i.accepted_at IS NOT NULL)::int AS accepted,
            COUNT(*) FILTER (WHERE i.assigned_to IS NOT NULL AND i.accepted_at IS NULL)::int AS pending_accept,
            ROUND(AVG(${ACCEPT_MIN}) FILTER (WHERE i.accepted_at IS NOT NULL AND i.assigned_at IS NOT NULL))::int AS avg_accept_min
     FROM inquiries i WHERE ${W}
     GROUP BY i.routed_to ORDER BY i.routed_to`, params
  );
  const repliesByChannel = await repliesQ('GROUP BY i.routed_to', 'i.routed_to,');

  // (၄) ဝန်ထမ်း တစ်ဦးချင်း — ခွဲခံရ · လက်ခံ · ⏳ မလက်ခံရသေး · ပျမ်းမျှ လက်ခံချိန်
  const byStaff = await query(
    `SELECT u.id AS user_id, COALESCE(NULLIF(u.full_name, ''), u.username) AS name,
            COUNT(*)::int AS assigned,
            COUNT(*) FILTER (WHERE i.accepted_at IS NOT NULL)::int AS accepted,
            COUNT(*) FILTER (WHERE i.accepted_at IS NULL)::int AS pending_accept,
            COUNT(*) FILTER (WHERE i.status = 'closed')::int AS closed,
            ROUND(AVG(${ACCEPT_MIN}) FILTER (WHERE i.accepted_at IS NOT NULL AND i.assigned_at IS NOT NULL))::int AS avg_accept_min
     FROM inquiries i JOIN users u ON u.id = i.assigned_to
     WHERE ${W}
     GROUP BY u.id, u.full_name, u.username
     ORDER BY assigned DESC, name`, params
  );
  // ဝန်ထမ်း တစ်ဦးချင်း — ဖြေကြားချက် အရေအတွက် + ပထမဆုံး ဖြေဆိုချိန် (ပထမ reply ပို့သူအပေါ် သာ မှတ်)
  const repliesByStaff = await query(
    `WITH first_reply AS (
       SELECT inquiry_id, MIN(created_at) AS replied_at FROM inquiry_replies GROUP BY inquiry_id
     )
     SELECT r.replied_by AS user_id,
            COUNT(*)::int AS replies,
            ROUND(AVG(${FIRST_REPLY_MIN}))::int AS avg_first_reply_min
     FROM inquiry_replies r
     JOIN inquiries i ON i.id = r.inquiry_id
     JOIN first_reply fr ON fr.inquiry_id = i.id AND fr.replied_at = r.created_at
     WHERE ${W} AND r.replied_by IS NOT NULL
     GROUP BY r.replied_by`, params
  );

  // (၅) ရက် အလိုက် volume (chart) — လမ်းကြောင်း ၂ မျိုး ခွဲပြ
  const daily = await query(
    `SELECT to_char(i.created_at::date, 'YYYY-MM-DD') AS d,
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE i.routed_to = 'company')::int AS company,
            COUNT(*) FILTER (WHERE i.routed_to = 'agent')::int AS agent
     FROM inquiries i WHERE ${W}
     GROUP BY 1 ORDER BY 1`, params
  );

  const replyByChannel = new Map(repliesByChannel.rows.map((r) => [r.routed_to, r]));
  const channels = byChannel.rows.map((c) => {
    const r = replyByChannel.get(c.routed_to) || {};
    return { ...c, replied: r.replied ?? 0, avg_first_reply_min: r.avg_first_reply_min ?? null };
  });
  const replyByStaff = new Map(repliesByStaff.rows.map((r) => [r.user_id, r]));
  const staff = byStaff.rows.map((s) => {
    const r = replyByStaff.get(s.user_id) || {};
    return {
      ...s,
      replies: r.replies ?? 0,
      avg_first_reply_min: r.avg_first_reply_min ?? null,
      accept_rate: s.assigned ? Math.round((s.accepted / s.assigned) * 100) : null,
    };
  });

  res.json({
    range: { from, to },
    summary: {
      ...summary,
      replied: replyAll.replied ?? 0,
      avg_first_reply_min: replyAll.avg_first_reply_min ?? null,
    },
    channels,
    staff,
    daily: daily.rows,
  });
});

router.get('/inquiries', requirePerm('inquiries.manage'), async (req, res) => {
  const { status, routed_to, assigned_to, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  // inquiries.status ကို ရှင်းရှင်းလင်းလင်း သုံးရန် — properties JOIN ကြောင့် ambiguous မဖြစ်စေရန်
  if (status) { where.push(`i.status = $${params.length+1}`); params.push(status); }
  // 🚦 routed_to filter — 🏢 company (free agent စာရင်းမှ — Company က စီမံရန်) / 🏪 agent (paid — agent inbox)
  if (routed_to === 'company' || routed_to === 'agent') { where.push(`i.routed_to = $${params.length+1}`); params.push(routed_to); }
  // 👤 တာဝန်ခံ filter — 'unassigned' = မခွဲရသေး · ဂဏန်း = user id
  if (assigned_to === 'unassigned') { where.push('i.assigned_to IS NULL'); }
  else if (assigned_to) { const aid = parseInt(assigned_to, 10); if (aid) { where.push(`i.assigned_to = $${params.length+1}`); params.push(aid); } }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM inquiries i WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT i.*, p.title AS property_title, p.code AS property_code,
            u.full_name AS owner_name, u.username AS owner_username,
            a.full_name AS assigned_name, a.username AS assigned_username,
            ab.full_name AS assigned_by_name, ab.username AS assigned_by_username
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     LEFT JOIN users u ON u.id = p.owner_user_id
     LEFT JOIN users a ON a.id = i.assigned_to
     LEFT JOIN users ab ON ab.id = i.assigned_by
     WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC LIMIT $${params.length+1} OFFSET $${params.length+2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});

// 👤 တာဝန်ခံ ရွေးချယ်ရန် — active user စာရင်း (clients assignees pattern အတိုင်း)
router.get('/inquiries/assignees', requirePerm('inquiries.manage'), async (req, res) => {
  const rows = await query('SELECT id, username, full_name FROM users WHERE active = true ORDER BY full_name');
  res.json({ items: rows.rows });
});

// 👤 တာဝန်ခံ ခွဲဝေခြင်း — PATCH { assigned_to: id | null } (ဝန်ထမ်း/Admin ထံ ဖြေရှင်းရန် လွှဲပြောင်း)
router.patch('/inquiries/:id/assign', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const raw = req.body?.assigned_to;
  let aid = null;
  if (raw != null && raw !== '') {
    aid = parseInt(raw, 10);
    if (!aid) return res.status(400).json({ error: 'assigned_to မမှန်ပါ' });
    const u = await q1('SELECT id FROM users WHERE id = $1 AND active = true', [aid]);
    if (!u) return res.status(400).json({ error: 'User မတွေ့ပါ (သို့) inactive' });
  }
  // assigned_by — ခွဲပေးလိုက်သူ (028)။ ပြန်ခွဲ/ရုပ်သိမ်းတိုင်း accepted_at ကို **ရှင်းသည်** —
  // တာဝန်ခံ အသစ်က ကိုယ်တိုင် လက်ခံကြောင်း ပြန်အတည်ပြုရမည် (အဟောင်း၏ လက်ခံမှု မကူးစေရ)။
  const row = aid != null
    ? await q1(
      'UPDATE inquiries SET assigned_to = $1, assigned_at = now(), assigned_by = $3, accepted_at = NULL WHERE id = $2 RETURNING *',
      [aid, id, req.user.id]
    )
    : await q1(
      'UPDATE inquiries SET assigned_to = NULL, assigned_at = NULL, assigned_by = NULL, accepted_at = NULL WHERE id = $1 RETURNING *',
      [id]
    );
  if (!row) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  await logActivity(req.user, 'assign_inquiry', 'inquiry', id, { assigned_to: aid, assigned_by: aid != null ? req.user.id : null });
  res.json({ inquiry: row });
});

// ✅ လက်ခံပြီး — ခွဲဝေခံရသူ ကိုယ်တိုင် “ဤတာဝန် ကျွန်ုပ် လက်ခံပြီ” ဟု အတည်ပြုသည် (accepted_at)
// (ခွဲပေးသူ Admin/Manager က ခွဲပြီးပြီ ဟု ထင်နေရာမှ တာဝန်ခံ တကယ် မမြင်ဘဲ ကျန်ခဲ့ခြင်းကို ဖယ်ရှားရန်)
router.post('/inquiries/:id/accept', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const inq = await q1('SELECT id, assigned_to, accepted_at FROM inquiries WHERE id = $1', [id]);
  if (!inq) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  if (!inq.assigned_to) return res.status(400).json({ error: 'ဤမေးမြန်းချက်ကို မခွဲရသေးပါ — ခွဲထားမှသာ လက်ခံနိုင်သည်' });
  // တာဝန်ခံ ကိုယ်တိုင်သာ လက်ခံနိုင်သည် — အခြားသူ၏ တာဝန်ကို လက်ခံကြောင်း အတည်ပြုလို့ မရ
  if (Number(inq.assigned_to) !== Number(req.user.id)) {
    return res.status(403).json({ error: 'ဤမေးမြန်းချက်သည် သင့်ထံ ခွဲထားခြင်း မရှိပါ' });
  }
  // ထပ်ခေါ်လျှင် ပထမဆုံး လက်ခံချိန် အတိုင်း (idempotent — နှစ်ချက် နှိပ်လည်း ပြဿနာ မရှိစေရ)
  const row = await q1('UPDATE inquiries SET accepted_at = COALESCE(accepted_at, now()) WHERE id = $1 RETURNING *', [id]);
  await logActivity(req.user, 'accept_inquiry', 'inquiry', id, { accepted_at: row.accepted_at });
  res.json({ inquiry: row });
});

// 👤 ကျွန်ုပ်ထံ ခွဲထားသည့် မေးမြန်းချက်များ — 🔔 bell section (assigned-to-me) အတွက်
// တာဝန်ခံကိုယ်တိုင် (admin/manager မဟုတ်လျှင်) သာ · အသစ် (status='new') များသာ · assigned_at အရင် အဆုံး
router.get('/inquiries/assigned-to-me', requirePerm('inquiries.manage'), async (req, res) => {
  const rows = await query(
    `SELECT i.id, i.name, i.phone, i.email, i.message, i.status, i.created_at, i.assigned_at, i.accepted_at,
            ab.full_name AS assigned_by_name, ab.username AS assigned_by_username,
            p.code AS property_code, p.title AS property_title
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     LEFT JOIN users ab ON ab.id = i.assigned_by
     WHERE i.assigned_to = $1 AND i.status = 'new'
     ORDER BY (i.accepted_at IS NULL) DESC, i.assigned_at DESC NULLS LAST
     LIMIT 30`, [req.user.id]
  );
  res.json({ items: rows.rows });
});

// တစ်ခုချင်းစီ အသေးစိတ် — NotificationsBell မှ နှိပ်လျှင် detail page သို့ သွားရန်
router.get('/inquiries/:id', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const row = await q1(
    `SELECT i.*, p.title AS property_title, p.code AS property_code,
            c.name AS client_name, c.phone AS client_phone, c.email AS client_email,
            u.full_name AS owner_name, u.username AS owner_username,
            a.full_name AS assigned_name, a.username AS assigned_username, a.email AS assigned_email,
            ab.full_name AS assigned_by_name, ab.username AS assigned_by_username
     FROM inquiries i
     LEFT JOIN properties p ON p.id = i.property_id
     LEFT JOIN clients c ON c.id = i.client_id
     LEFT JOIN users u ON u.id = p.owner_user_id
     LEFT JOIN users a ON a.id = i.assigned_to
     LEFT JOIN users ab ON ab.id = i.assigned_by
     WHERE i.id = $1`, [id]
  );
  if (!row) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  res.json({ inquiry: row });
});

router.patch('/inquiries/:id', requirePerm('inquiries.manage'), async (req, res) => {
  const row = await q1('UPDATE inquiries SET status = $1 WHERE id = $2 RETURNING *', [req.body?.status || 'new', parseInt(req.params.id, 10)]);
  res.json({ inquiry: row });
});

router.delete('/inquiries/:id', requirePerm('inquiries.manage'), async (req, res) => {
  await q1('DELETE FROM inquiries WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

// 📩 Company reply — company-routed inquiry ကို Admin က ဖောက်သည်ထံ email/SMS ဖြင့် တိုက်ရိုက် ဖြေကြား
// (ဖြေကြားပြီးလျှင် status ကို 'contacted' အလိုအလျောက် ပြောင်းသည် — မှတ်တမ်း inquiry_replies တွင် သိမ်းသည်)
router.post('/inquiries/:id/reply', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const message = String(req.body?.message || '').trim();
  const viaEmail = !!req.body?.via_email;
  const viaSms = !!req.body?.via_sms;
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  if (!message) return res.status(400).json({ error: 'ဖြေကြားချက် ထည့်ပါ' });
  if (!viaEmail && !viaSms) return res.status(400).json({ error: 'Email (သို့) SMS — အနည်းဆုံး တစ်ခု ရွေးပါ' });
  const inq = await q1('SELECT * FROM inquiries WHERE id = $1', [id]);
  if (!inq) return res.status(404).json({ error: 'မေးမြန်းချက် မတွေ့ပါ' });
  // agent-routed inquiry ကို company က တိုက်ရိုက် မဖြေရ — agent inbox တွင် စီမံမည်
  if (inq.routed_to === 'agent') return res.status(400).json({ error: 'ဤမေးမြန်းချက်သည် 🏪 Agent inbox ထံ ရောက်နေပြီးဖြစ်သည် — Agent မှ ဖြေကြားရမည်' });

  const results = { email_ok: null, sms_ok: null, email_to: '', phone_to: '' };
  // property title — email template အတွက်
  let propTitle = '';
  if (inq.property_id) {
    const p = await q1('SELECT title, code FROM properties WHERE id = $1', [inq.property_id]);
    propTitle = p ? `${p.title}${p.code ? ` (${p.code})` : ''}` : '';
  }
  const companyName = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';

  // ✉️ Email — inquiry ၏ email ရှိမှသာ
  if (viaEmail) {
    if (!inq.email) return res.status(400).json({ error: 'ဤမေးမြန်းချက်တွင် email မပါပါ — SMS ဖြင့်သာ ဖြေကြားနိုင်သည်' });
    results.email_to = inq.email;
    try {
      const { sendMail, getSmtpConfig } = await import('../lib/mail.js');
      // MAIL_DEV_CONSOLE=1 — SMTP မရှိသော dev/test အတွက် console transport (register/login flow နှင့် အတူတူ)
      const devMail = process.env.MAIL_DEV_CONSOLE === '1';
      const cfg = devMail ? { kind: 'dev' } : await getSmtpConfig();
      const esc = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
          <div style="background:#14532d;color:#fff;padding:14px 20px;font-size:16px"><b>${esc(companyName)} — သင့်မေးမြန်းချက်အတွက် ဖြေကြားချက်</b></div>
          <div style="padding:20px;color:#0f172a">
            ${propTitle ? `<p><b>အိမ်ခြံမြေ:</b> ${esc(propTitle)}</p>` : ''}
            <p><b>သင့်မေးမြန်းချက်:</b></p>
            <p style="background:#f8fafc;padding:10px 14px;border-radius:8px;border-left:3px solid #cbd5e1">${esc(inq.message) || '—'}</p>
            <p><b>ဖြေကြားချက်:</b></p>
            <p style="white-space:pre-wrap;line-height:1.7">${esc(message)}</p>
            <p style="color:#64748b;font-size:13px;margin-top:16px">${esc(companyName)} မှ ဖြေကြားပါသည် — အသေးစိတ် သိရှိလိုပါက ဤ email ကို ပြန်ကြည့်နိုင်ပါသည်။</p>
          </div>
        </div>`;
      await sendMail(cfg, { to: inq.email, subject: `💬 ${companyName} — သင့်မေးမြန်းချက်အတွက် ဖြေကြားချက်`, html });
      results.email_ok = true;
    } catch (e) {
      results.email_ok = false;
      results.email_error = e.message;
    }
  }

  // 📱 SMS — inquiry ၏ ဖုန်းရှိမှသာ (SMS စနစ် ဖွင့်ထားမှ)
  if (viaSms) {
    if (!inq.phone) return res.status(400).json({ error: 'ဤမေးမြန်းချက်တွင် ဖုန်းနံပါတ် မပါပါ — Email ဖြင့်သာ ဖြေကြားနိုင်သည်' });
    results.phone_to = inq.phone;
    try {
      const { isSmsEnabled, sendOtpSms, normalizeMyanmarPhone } = await import('../lib/sms.js');
      if (!(await isSmsEnabled())) {
        results.sms_ok = false;
        results.sms_error = 'SMS စနစ် မဖွင့်ရသေးပါ (ဆက်တင် → OTP via SMS)';
      } else {
        const phone = normalizeMyanmarPhone(inq.phone);
        if (!phone) {
          results.sms_ok = false;
          results.sms_error = 'ဖုန်းနံပါတ် မမှန်ပါ';
        } else {
          const smsMsg = `${(await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်'} — သင့်မေးမြန်းချက်အတွက် ဖြေကြားချက်: ${message.slice(0, 300)}`;
          // sendOtpSms သည် generic template ကို အသုံးပြုသည် — message placeholder ဖြင့် ပို့နိုင်ရန်
          const url = String(process.env.SMS_HTTP_URL || '')
            .replaceAll('{phone}', encodeURIComponent(phone))
            .replaceAll('{sender}', encodeURIComponent(process.env.SMS_SENDER || ''))
            .replaceAll('{message}', encodeURIComponent(smsMsg));
          const method = (process.env.SMS_HTTP_METHOD || 'GET').toUpperCase();
          const headers = {};
          if (process.env.SMS_API_KEY) headers.Authorization = `Bearer ${process.env.SMS_API_KEY}`;
          const rr = await fetch(url, { method, headers, body: method === 'POST' ? JSON.stringify({ to: phone, message: smsMsg }) : undefined });
          results.sms_ok = rr.ok;
          if (!rr.ok) results.sms_error = `SMS gateway ${rr.status} ပြန်သည်`;
        }
      }
    } catch (e) {
      results.sms_ok = false;
      results.sms_error = e.message;
    }
  }

  // မှတ်တမ်း + status → contacted (ဖြေကြားမှု တစ်ခုခု အောင်မြင်မှသာ — နှစ်ခုလုံး error ဖြစ်နေလျှင် မပြောင်း)
  const anyOk = results.email_ok === true || results.sms_ok === true;
  const rep = await q1(
    `INSERT INTO inquiry_replies (inquiry_id, replied_by, message, via_email, via_sms, email_to, phone_to, email_ok, sms_ok)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [id, req.user.id, message, viaEmail, viaSms, results.email_to, results.phone_to, results.email_ok, results.sms_ok]
  );
  if (anyOk) {
    await q1("UPDATE inquiries SET status = 'contacted' WHERE id = $1", [id]);
    await logActivity(req.user, 'reply_inquiry', 'inquiry', id, { via: viaEmail && viaSms ? 'email+sms' : viaEmail ? 'email' : 'sms' });
  }
  res.json({ ok: true, reply: rep, ...results, status_set: anyOk });
});

// reply history — InquiryDetail မှ ဖြေကြားချက်များ ပြန်ဖတ်ရန်
router.get('/inquiries/:id/replies', requirePerm('inquiries.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const rows = await query(
    `SELECT r.*, u.username AS replied_by_name
     FROM inquiry_replies r LEFT JOIN users u ON u.id = r.replied_by
     WHERE r.inquiry_id = $1 ORDER BY r.created_at DESC`, [id]
  );
  res.json({ items: rows.rows });
});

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

// ---------------- WANTED LISTINGS (Website မှ ဝယ်လိုသူ စာရင်းများ) ----------------
// agents များ ကြည့်၍ status ပြောင်း · ကိုက်ညီသော စာရင်း (matched_property_id) ချိတ် · ဆက်သွယ်နိုင်
router.get('/wanted/new-count', requirePerm('wanted.manage'), async (req, res) => {
  const row = await q1("SELECT COUNT(*)::int AS n FROM wanted_listings WHERE status = 'new'");
  res.json({ count: row.n });
});

router.get('/wanted', requirePerm('wanted.manage'), async (req, res) => {
  const { status, page = 1, per_page = 30 } = req.query;
  const where = ['1=1'];
  const params = [];
  if (status) { where.push(`w.status = $${params.length + 1}`); params.push(status); }
  const limit = Math.min(parseInt(per_page, 10) || 30, 200);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM wanted_listings w WHERE ${where.join(' AND ')}`, params);
  const rows = await query(
    `SELECT w.*, mp.title AS matched_property_title, mp.code AS matched_property_code,
            c.name AS client_name
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE ${where.join(' AND ')} ORDER BY w.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, items: rows.rows });
});

// 📊 Wanted စာရင်း → Excel — စာမျက်နှာ တစ်မျက်နှာ (30) သာ မ ဟုတ်ဘဲ **filter နှင့် ကိုက်ညီသူ အားလုံး**
//    (ဖုန်းဖြင့် ဆက်သွယ်ရန်/အစည်းအဝေး အတွက် report ထုတ်သည့် အခါ အသုံးဝင်သည်)
// ⚠️ ဤ route ကို `/wanted/:id` **အပေါ်တွင်** ထားရမည် — မဟုတ်လျှင် "export" ကို id အဖြစ် ဖတ်ပြီး 400 ပြန်မည်
// filter (status · q) → SQL where/params — export (Excel) နှင့် PDF နှစ်ခုလုံး တူညီသော ရလဒ် ရရန် တစ်နေရာတည်း
function wantedFilter({ status, q } = {}) {
  const where = ['1=1'];
  const params = [];
  if (status) { where.push(`w.status = $${params.length + 1}`); params.push(status); }
  if (q) {
    const p = params.length + 1;
    where.push(`(w.name ILIKE $${p} OR w.phone ILIKE $${p} OR w.email ILIKE $${p})`);
    params.push(`%${q}%`);
  }
  return { where, params };
}

async function fetchWantedRows(filter) {
  const { where, params } = wantedFilter(filter);
  return query(
    `SELECT w.*, mp.code AS matched_code, mp.title AS matched_title, c.name AS client_name
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE ${where.join(' AND ')} ORDER BY w.created_at DESC LIMIT 20000`,
    params
  );
}

const WANTED_STATUS_L = { new: 'အသစ်', contacted: 'ဆက်သွယ်ပြီး', matched: 'စာရင်းနှင့်တွဲပြီး', closed: 'ပိတ်ပြီး' };
const WANTED_PURPOSE_L = { sale: 'ဝယ်ရန်', rent: 'ငှားရန်', both: 'နှစ်မျိုးလုံး' };
const fmtWantedBudget = (r) => {
  if (r.budget_min == null && r.budget_max == null) return '—';
  const f = (v) => Number(v).toLocaleString();
  if (r.budget_min != null && r.budget_max != null) return `${f(r.budget_min)} – ${f(r.budget_max)}`;
  return r.budget_min != null ? `≥ ${f(r.budget_min)}` : `≤ ${f(r.budget_max)}`;
};

router.get('/wanted/export', requirePerm('wanted.manage'), async (req, res) => {
  const { status, q } = req.query;
  const rows = await fetchWantedRows({ status, q });
  const data = rows.rows.map((r) => ({
    created_at: r.created_at,
    name: r.name,
    phone: r.phone || '',
    email: r.email || '',
    property_type: r.property_type || '',
    purpose: WANTED_PURPOSE_L[r.purpose] || r.purpose || '',
    region: r.region || '',
    township: r.township || '',
    budget_min: r.budget_min,
    budget_max: r.budget_max,
    currency: r.currency || 'MMK',
    matched_code: r.matched_code || '',
    matched_title: r.matched_title || '',
    status: WANTED_STATUS_L[r.status] || r.status || '',
    client_name: r.client_name || '',
    notes: r.notes || '',
  }));

  await logActivity(req.user, 'wanted_export', 'wanted_listing', null, {
    count: data.length, status: status || 'all', q: q || '',
  });
  // disk ပေါ် ရေးပြီး stream ပို့သည် — xlsx buffer ကို RAM ထဲ မ စု (ပို့ပြီးချင်း ဖျက်သည်)
  const xlsxPath = await xlsxFile({ sheets: [{ name: 'Wanted', rows: data }] });
  await streamFileAndDelete(res, xlsxPath, { filename: `wanted_export_${Date.now()}.xlsx`, contentType: XLSX_MIME });
});

// 📄 Wanted စာရင်း → PDF (Excel နှင့် တူညီသော filter · ကုမ္ပဏီ branding ပါ)
//    အသုံး — အစည်းအဝေး/ဖုန်းဖြင့် ဆက်သွယ်ရန် စာရွက် အဖြစ် ပုံနှိပ်ရန်။ `?format=Legal&landscape=0` ဖြင့် ချိန်နိုင် (default — A4 landscape)
router.get('/wanted/pdf', requirePerm('wanted.manage'), async (req, res) => {
  const { status, q } = req.query;
  const rows = await fetchWantedRows({ status, q });
  const page = pdfPageOptions(req.query);
  if (req.query.landscape === undefined) page.landscape = true; // ကော်လံ များသဖြင့် default landscape
  const pdfPath = await buildBrandedPdfFile({
    ...page,
    title: 'ဝယ်လိုသူ စာရင်း (Wanted)',
    subtitle: `${status ? `${WANTED_STATUS_L[status] || status} · ` : ''}စုစုပေါင်း ${rows.rows.length} ခု`,
    user: req.user.full_name || req.user.username,
    generatedAt: new Date(),
    columns: [
      { header: '#', width: 24, key: 'no', align: 'center' },
      { header: 'အချိန်', width: 60, key: 'created_at', align: 'center' },
      { header: 'အမည်', width: 105, key: 'name' },
      { header: 'ဖုန်း', width: 85, key: 'phone' },
      { header: 'လိုချင်သည်', width: 70, key: 'type' },
      { header: 'နေရာ', width: 90, key: 'area' },
      { header: 'ဘတ်ဂျက်', width: 100, key: 'budget', align: 'right' },
      { header: 'တွဲစာရင်း', width: 75, key: 'matched' },
      { header: 'အခြေအနေ', width: 60, key: 'status', align: 'center' },
    ],
    rows: rows.rows.map((r, i) => ({
      no: i + 1,
      created_at: r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : '—',
      name: r.name || '—',
      phone: r.phone || '—',
      type: `${r.property_type || '—'} · ${WANTED_PURPOSE_L[r.purpose] || r.purpose || '—'}`,
      area: [r.region, r.township].filter(Boolean).join('၊ ') || '—',
      budget: fmtWantedBudget(r),
      matched: r.matched_code || '—',
      status: WANTED_STATUS_L[r.status] || r.status || '—',
    })),
    // totals row မ ထည့်ပါ — subtitle တွင် စုစုပေါင်း ပါပြီး; တန်း ၁ ခုတည်း စာမျက်နှာ အသစ်သို့ ကျော်တက်တတ်သဖြင့်
  });
  await logActivity(req.user, 'wanted_pdf', 'wanted_listing', null, { count: rows.rows.length, status: status || 'all', q: q || '' });
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `wanted_${Date.now()}.pdf`, contentType: 'application/pdf' });
});

router.get('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const row = await q1(
    `SELECT w.*, mp.title AS matched_property_title, mp.code AS matched_property_code,
            c.name AS client_name, c.phone AS client_phone, c.email AS client_email
     FROM wanted_listings w
     LEFT JOIN properties mp ON mp.id = w.matched_property_id
     LEFT JOIN clients c ON c.id = w.client_id
     WHERE w.id = $1`, [id]
  );
  if (!row) return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' });
  res.json({ wanted: row });
});

// status (new/contacted/matched/closed) · matched_property_id (ကိုက်ညီသော စာရင်း) · notes
router.patch('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ error: 'id မမှန်ပါ' });
  const b = req.body || {};
  const row = await q1(
    `UPDATE wanted_listings SET status = $1, matched_property_id = $2, notes = COALESCE($3, notes), updated_at = now()
     WHERE id = $4 RETURNING *`,
    [['new', 'contacted', 'matched', 'closed'].includes(b.status) ? b.status : 'new',
     b.matched_property_id ? parseInt(b.matched_property_id, 10) : null,
     b.notes !== undefined ? String(b.notes) : null,
     id]
  );
  res.json({ wanted: row });
});

router.delete('/wanted/:id', requirePerm('wanted.manage'), async (req, res) => {
  await q1('DELETE FROM wanted_listings WHERE id = $1', [parseInt(req.params.id, 10)]);
  res.json({ ok: true });
});

// ---------------- 🩺 DB HEALTH (ops စစ်ဆေးမှု) ----------------
// ဘာကြောင့် လိုလဲ — production တွင် စာမျက်နှာ တစ်ခု "ဆာဗာ အမှား" (500) တက်လျှင်
// client ကို H-4 အရ generic message သာ ပြန်သည် → ဘာကျိုးလဲ မသိနိုင်။ ဤ endpoint က
// **admin အတွက်** ဖွဲ့စည်းပုံ (ဇယား/ကော်လံ/owner) + တကယ့် query ရဲ့ error message ကို
// JSON ဖြင့် ပြသည် — SSH/log မလိုဘဲ browser ဖြင့် စစ်နိုင်သည်။
// 🔐 ဖတ်ရုံသာ (SELECT/information_schema) — ဒေတာ မပြောင်း · admin/settings ခွင့်ရှိသူသာ
router.get('/db-health', requirePerm('settings.manage'), async (req, res) => {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail: String(detail || '') });

  // ၁) ချိတ်ဆက်မှု + ဆာဗာ version
  try {
    const v = await q1('SELECT version() AS v LIMIT 1');
    add('database', true, String(v?.v || '').split(',')[0]);
  } catch (e) {
    add('database', false, e.message);
  }

  // ၂) migration အခြေအနေ (boot တွင် ဘယ်အထိ ရောက်ပြီးလဲ)
  try {
    const n = await q1('SELECT COUNT(*)::int AS n FROM schema_migrations LIMIT 1');
    const latest = await q1('SELECT name, applied_at FROM schema_migrations ORDER BY version DESC LIMIT 1');
    add('migrations', true, `${n?.n || 0} applied · latest ${latest?.name || '—'}`);
  } catch (e) {
    // 42P01 = ဇယားမရှိ — schema.sql snapshot ဖြင့် ဆောက်ထားသော DB (test · migrate မဖြစ်ရသေး)
    // တွင် ပုံမှန် ဖြစ်နိုင်သဖြင့် ကျရှုံးမှုအဖြစ် မမှတ် (အချက်အလက်အဖြစ်သာ ပြ)
    if (e.code === '42P01') add('migrations', true, 'schema_migrations မရှိပါ — schema.sql snapshot DB (migrate မဖြစ်ရသေး)');
    else add('migrations', false, e.message);
  }

  // ၃) 🚩 property_reports ဇယား — ရှိ/မရှိ · ကော်လံ · owner (owner မကိုက်လျှင် permission ကျ)
  try {
    const cols = await query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'property_reports'
       ORDER BY ordinal_position`
    );
    const owner = await q1(
      `SELECT tableowner FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'property_reports'`
    );
    const names = cols.rows.map((r) => r.column_name);
    add('table property_reports', names.length > 0,
      names.length ? `${names.length} columns · owner ${owner?.tableowner || '—'}` : 'ဇယား မတွေ့ပါ');
  } catch (e) {
    add('table property_reports', false, e.message);
  }

  // ၄) admin list က တကယ် သုံးသည့် query ကို အတိအကျ dry-run (LIMIT 1)
  try {
    const r = await query(REPORT_LIST_SQL, ['open', 1]);
    add('property reports list query', true, `${r.rows.length} row(s) · ${r.fields?.length || 0} columns`);
  } catch (e) {
    add('property reports list query', false, `${e.code || ''} ${e.message}`.trim());
  }

  // ၅) table အရေအတွက် (အခြေခံ ဒေတာ ကျန်းမာရေး)
  for (const [name, sql] of [
    ['properties', 'SELECT COUNT(*)::int AS n FROM properties LIMIT 1'],
    ['users', 'SELECT COUNT(*)::int AS n FROM users LIMIT 1'],
    ['property_reports', 'SELECT COUNT(*)::int AS n FROM property_reports LIMIT 1'],
  ]) {
    try {
      const n = await q1(sql);
      add(`count ${name}`, true, `${n?.n ?? 0}`);
    } catch (e) {
      add(`count ${name}`, false, e.message);
    }
  }

  // ၆) 🔌 connection အရေအတွက် (B6) — `max_connections` နှင့် နှိုင်းယှဉ်
  //    instance ၂ ခု (pool ×2) + CPU worker များ ပါလာလျှင် ၁၀၀ ပြည့်နိုင် — SSH/psql မ လိုဘဲ
  //    ဤစာမျက်နှာတွင် မြင်ရ (PgBouncer ထည့်ရန်/`PG_POOL_MAX` လျှော့ရန် ဆုံးဖြတ်ရန် တိုင်းတာချက်)
  try {
    const c = await q1(
      `SELECT (SELECT COUNT(*)::int FROM pg_stat_activity) AS used,
              current_setting('max_connections')::int AS max,
              (SELECT COUNT(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS db_used
       LIMIT 1`
    );
    const used = Number(c?.used) || 0;
    const max = Number(c?.max) || 0;
    const pct = max ? Math.round((used / max) * 100) : 0;
    // ok က “ကျန်နေသေး” ကို သာ ဆိုလိုသည် — ၈၀% ကို ကျော်လျှင် သတိပေးချက်သာ ထည့် (test/dev တွင်
    // test DB များ များစွာ တစ်ပြိုင်နက် ဖွင့်ထားလျှင် ၈၀% ကျော်နိုင်သဖြင့် health ok ကို မ လွှဲရ)
    add('connections', used < max,
      `${used} / ${max} (${pct}%) · ဤ DB ${Number(c?.db_used) || 0}` +
      (pct >= 80 ? ' — ⚠️ PgBouncer ထည့်ပါ (သို့) PG_POOL_MAX လျှော့ပါ' : ''));
  } catch (e) {
    add('connections', false, e.message);
  }

  res.json({ ok: checks.every((c) => c.ok), time: new Date().toISOString(), checks });
});

/**
 * 📊 Index အသုံးပြုမှု trend — admin panel စာမျက်နှာကို ဖြည့်ရန် (ဖတ်ရုံ)။
 *  · လက်ရှိ pg_stat_user_indexes (scan · row · အရွယ် · [dup]/[unused]) ကို တိုက်ရိုက် query
 *  · cron/script က သိမ်းထားသည့် history (JSONL) နှင့် နှိုင်းယှဉ်၍ scan တိုးမှု · row တိုးလာသော်လည်း scan 0
 *  · `?minGrowth=` ဖြင့် “row တိုး” သတ်မှတ်ချက် ချိန်နိုင် (ပုံသေ ၁၀၀)
 */
router.get('/index-usage', requirePerm('settings.manage'), async (req, res, next) => {
  try {
    const minRowGrowth = Math.max(1, Number(req.query.minGrowth) || 100);
    const rows = (await query(INDEX_STATS_SQL)).rows || [];
    const { snapshots, source } = readIndexHistory();
    res.set('Cache-Control', 'no-store');
    res.json(buildIndexReport(rows, { snapshots, source, minRowGrowth }));
  } catch (e) {
    next(e);
  }
});

export default router;
