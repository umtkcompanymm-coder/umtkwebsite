// 🧩 admin — USERS — CRUD · credits · reset · merge · otp audit
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, q1 } from '../../db.js';
import { getSetting } from '../../lib/settings.js';
import { revokeUserSessions } from '../../middleware/auth.js';
import { requirePerm } from '../../lib/permissions.js';
import { ROLES, SUPERADMIN_ROLE, isAdminRole, isSuperAdminRole } from '../../../../shared/roles.js';
import { logActivity } from '../../lib/audit.js';
import { isPrimaryAdmin, setZipPassword } from '../../lib/zipPassword.js';
import { auditOtpChannels } from '../../lib/otpChannels.js';
import { parsePerAccountFields, resolvePlanFields } from './shared.js';
const router = Router();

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

export default router;
