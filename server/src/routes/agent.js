// ============================================================
//  Public Marketplace — Agent Portal API (/api/agent)
//  ပြင်ပ Company/Agency/Agent အကောင့်များအတွက် —
//  · ကိုယ့်စာရင်းများကိုသာ စီမံနိုင် (tenant isolation: owner_user_id)
//  · တင်သည်နှင့် ချက်ချင်း ပေါ်သည် (auto-publish)
//  · စာရင်းတင်ခြင်း — Plan အလိုက် ကန့်သတ် (Free/Paid = အကန့်အသတ်မဲ့ default · per-account override ဖြင့် သာ ကန့်သတ်) · anti-spam rate-limit (၁ နာရီ/၁၀)
// ============================================================
import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { getSetting } from '../lib/settings.js';
import { store as rateStore } from '../lib/rateLimitStore.js';
import { requireAuth, requireAgent } from '../middleware/auth.js';
import { getMonetizationConfig, isEffectivelyPaid, getPlanFeatures, getPlanFeatureValue, accountOverrideFlags } from '../lib/monetization.js';
import { logActivity } from '../lib/audit.js';
import { recordPropertyChanges } from '../lib/history.js';
import { makePhotoThumb } from '../lib/images.js';
import { PHOTOS_COL, COVER_POS_COL } from '../lib/media.js';
import { notifySavedSearchMatches } from '../lib/propertyAlerts.js';
import { insertPropertyRow } from '../lib/propertyInsert.js';
// 🗑 ဖျက်ခြင်း ဘေးကင်းရေး — transaction ရှိလျှင် block · ကိုယ်ပိုင် စကားဝှက် · မီဒီယာ ဖိုင် ရှင်း
import { getDeleteImpact, deletePropertyGuarded } from '../lib/propertyDeletion.js';
import { upload, UPLOAD_DIR, fixMojibake, imageToDbPayload, MAX_DB_PROPERTY_PHOTO, verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';
import {
  pickProperty, applyPolygonAreas, findDuplicateProperty, dupMsg,
  applyNewLocation, applyNewOptions, applyNewAgent, syncPropertyAds,
} from './properties.js';

const router = Router();
router.use(requireAuth, requireAgent);

// ကိုယ့်စာရင်းကိုသာ စစ်ရန် — owner_user_id နှင့် မကိုက်ညီပါက 404 (အခြားသူ၏ စာရင်း ဖြစ်ကြောင်း မပေါက်စေရန်)
async function ownProperty(id, userId) {
  return q1('SELECT * FROM properties WHERE id = $1 AND owner_user_id = $2', [parseInt(id, 10), userId]);
}

// 💳 Plan — req.user (JWT/session) တွင် plan fields မပါ — DB မှ လတ်တလော plan fields ဖတ်ရန်
// 💳 Plan/override context — limit enforce ချိန်များတွင် သုံးသည်
// (per-account override များ — featured_limit · direct_contact · plan_price_monthly — ပါမူရမည်။
//  မပါလျှင် Admin ရဲဲပြီးသော အကောင့်တစ်ခုချင်းရဲ့ override များ enforce မဖြစ်ဘူး —
//  SELECT * အသုံးပြုထားသဖြင့် အသစ်သော override column အသစ်လည်း အလိုအလျောက် ပါလာမည်)
async function planUser(req) {
  return q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
}

// ---------------- Profile + stats (dashboard) ----------------
router.get('/me', async (req, res) => {
  const me = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  const mcfg = await getMonetizationConfig();
  const feats = await getPlanFeatures(me, mcfg);
  const stats = await q1(
    `SELECT
       (SELECT COUNT(*)::int FROM properties WHERE owner_user_id = $1) AS total,
       (SELECT COUNT(*)::int FROM properties WHERE owner_user_id = $1 AND is_active = true) AS active,
       (SELECT COUNT(*)::int FROM properties WHERE owner_user_id = $1 AND status <> 'available') AS sold,
       (SELECT COALESCE(SUM(views), 0)::int FROM properties WHERE owner_user_id = $1) AS views,
       (SELECT COUNT(*)::int FROM inquiries i JOIN properties p ON p.id = i.property_id
         WHERE p.owner_user_id = $1 AND i.status = 'new') AS new_inquiries`,
    [req.user.id]
  );
  // 💳 Quota — listing limit enforce နှင့် အတိအကျ တူညီသော တွက်ချက်မှု (UI CTA အတွက်)
  // (တက်ကြွသော + ရောင်းချနေသော စာရင်းများသာ ရေတွက်သည် — draft/ပိတ်ထား/ရောင်းပြီး မပါ)
  const quotaUsed = await q1(
    `SELECT COUNT(*)::int AS n FROM properties WHERE owner_user_id = $1 AND is_active = true AND status = 'available'`,
    [req.user.id]
  );
  // 💳 Quota — ⭐ featured အသုံးပြုမှု (UI တွင် Free = မပါဝင် · Starter = ၂ ခုအထိ ပြရန်)
  // — server enforce နှင့် တူညီသော တွက်ချက်မှု: featured_until > now()
  const featuredUsed = await q1(
    `SELECT COUNT(*)::int AS n FROM properties WHERE owner_user_id = $1 AND featured_until > now()`,
    [req.user.id]
  );
  res.json({
    user: {
      id: me.id, username: me.username, full_name: me.full_name, email: me.email,
      phone: me.phone, role: me.role, avatar: me.avatar || '', agency_name: me.agency_name || '',
      agency_logo: me.agency_logo || '',
      agent_verified: !!me.agent_verified, plan_tier: me.plan_tier || 'free',
      plan_until: me.plan_until || null,
      listing_limit: me.listing_limit ?? 999999, created_at: me.created_at,
    },
    paid: await isEffectivelyPaid(me, mcfg),
    direct_contact: await isEffectivelyPaid(me, mcfg),
    // 💳 Lead unlock credit balance (Free agent များ — lead ဖွင့်ရန်) · 0 = default (မရှိသေး)
    credit_balance: me.credit_balance ?? 0,
    // 💳 Plan — feature entitlements (tier · label · direct_contact · listing_limit · featured_limit)
    plan: feats,
    // 💳 Quota — စာရင်း limit ၏ လက်ရှိအသုံးပြုမှု (UI မှာ upgrade CTA ပြရန်)
    quota: { used: quotaUsed.n, limit: feats.listing_limit, featured_used: featuredUsed.n, featured_limit: feats.featured_limit },
    // 🏷️ Overrides — ဘယ် field တွေက Plan အတိုင်း မဟုတ်ဘဲ ဤအကောင့်အတွက်သာ သတ်မှတ်ထားခြင်း (Portal တွင် ✎ ပြရန်)
    overrides: accountOverrideFlags(me),
    monetization: { mode: mcfg.mode, free_until: mcfg.free_until, price_monthly: mcfg.price_monthly },
    stats,
  });
});

router.put('/me', async (req, res) => {
  const b = req.body || {};
  const sets = [];
  const params = [];
  for (const f of ['full_name', 'phone', 'email', 'agency_name']) {
    if (b[f] !== undefined) { params.push(String(b[f]).trim()); sets.push(`${f} = $${params.length}`); }
  }
  if (!sets.length) return res.status(400).json({ error: 'ပြင်ဆင်ရန် အချက်အလက် မရှိပါ' });
  params.push(req.user.id);
  const row = await q1(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  await logActivity(req.user, 'agent_update_profile', 'user', req.user.id, { fields: ['full_name', 'phone', 'email', 'agency_name'].filter((f) => b[f] !== undefined) });
  res.json({ user: { id: row.id, full_name: row.full_name, email: row.email, phone: row.phone, agency_name: row.agency_name || '', agency_logo: row.agency_logo || '', avatar: row.avatar || '' } });
});

// 🏪 ကုမ္ပဏီ/အေဂျင်စီ Logo တင်ခြင်း — ပုံဖိုင်သာ (personal avatar နှင့် သီးသန့်)
router.post('/me/logo', requireAgent, upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'ပုံဖိုင် လိုအပ်ပါသည်' });
  if (!String(req.file.mimetype || '').startsWith('image/')) {
    return res.status(400).json({ error: 'ပုံဖိုင် (JPG/PNG/WebP) သာ တင်နိုင်ပါသည်' });
  }
  const logo = `/uploads/photo/${req.file.filename}`;
  const { data, mime } = imageToDbPayload(req.file);
  // အဟောင်း logo ဖိုင် ဖျက် (best-effort) — orphan မကျန်စေရန်
  const old = (await q1('SELECT agency_logo FROM users WHERE id = $1', [req.user.id]))?.agency_logo;
  await q1('UPDATE users SET agency_logo = $1, agency_logo_data = $2, agency_logo_mime = $3 WHERE id = $4', [logo, data, mime, req.user.id]);
  if (old && old !== logo) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(old);
    if (m) { try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိလျှင် ဒုက္ခမရှိ */ } }
  }
  await logActivity(req.user, 'update_agency_logo', 'user', req.user.id);
  res.json({ logo });
});

// 🏪 ကုမ္ပဏီ/အေဂျင်စီ Logo ဖျက်ခြင်း
router.delete('/me/logo', requireAgent, async (req, res) => {
  const me = await q1('SELECT agency_logo FROM users WHERE id = $1', [req.user.id]);
  if (!me) return res.status(404).json({ error: 'User not found' });
  if (me.agency_logo) {
    const m = /^\/uploads\/photo\/([^/]+)$/.exec(me.agency_logo);
    if (m) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, 'photo', m[1])); } catch { /* ဖိုင် မရှိလျှင် ဒုက္ခမရှိ */ }
    }
  }
  await q1(`UPDATE users SET agency_logo = '', agency_logo_data = '', agency_logo_mime = '' WHERE id = $1`, [req.user.id]);
  await logActivity(req.user, 'remove_agency_logo', 'user', req.user.id);
  res.json({ ok: true });
});

// ---------------- 📊 Own analytics (Dashboard charts) ----------------
// 🔐 Tenant isolation — ဤ endpoint သည် **ကိုယ့်စာရင်းများပါ** မှသာ အချက်အလက်ပေးသည် (owner_user_id = req.user.id)
//    (ကမ္ဘာ့စုစုပေါင်း မဖွဲ့စည်းဘဲ tenant-scoped · အခြေအနေရှင်းလင်းရှင်း)
router.get('/stats/analytics', async (req, res) => {
  // လအရေအတွက်နောက်ဆုံး N လ (default ၁၂ · အများဆုံး ၂၄) — ရက်အတွက် window များစား N လ window
  const months = Math.min(24, Math.max(1, parseInt(req.query.months, 10) || 12));
  const since = new Date();
  since.setMonth(since.getMonth() - (months - 1));
  since.setDate(1);
  since.setHours(0, 0, 0, 0);
  const sinceDay = since.toISOString().slice(0, 10);   // 'YYYY-MM-DD' — date/timestamptz နှစ်မျိုးလုံးနှင့် တူညီအောင်

  // 📈 လအလိုက်အလိုက် · ကိုယ့်စာရင်းများကိုသာ အခြေခံ (views · leads · တင်သော စာရင်း · ရောင်း/ငှားပြီး)
  // (views — property_view_log (IP+ရက် unique) · leads — inquiries · deals — completed transactions)
  const trend = await query(
    `WITH own AS (SELECT id, created_at FROM properties WHERE owner_user_id = $1)
     SELECT 'views' AS metric, to_char(v.viewed_at, 'YYYY-MM') AS period, COUNT(*)::int AS n
       FROM property_view_log v JOIN own o ON o.id = v.property_id
      WHERE v.viewed_at >= $2::date GROUP BY 2
     UNION ALL
     SELECT 'inquiries', to_char(i.created_at, 'YYYY-MM'), COUNT(*)::int
       FROM inquiries i JOIN own o ON o.id = i.property_id
      WHERE i.created_at >= $2::date GROUP BY 2
     UNION ALL
     SELECT 'listings', to_char(created_at, 'YYYY-MM'), COUNT(*)::int
       FROM own WHERE created_at >= $2::date GROUP BY 2
     UNION ALL
     SELECT 'deals', to_char(COALESCE(t.deal_date, t.created_at::date), 'YYYY-MM'), COUNT(*)::int
       FROM transactions t JOIN own o ON o.id = t.property_id
      WHERE t.status = 'completed'
        AND COALESCE(t.deal_date, t.created_at::date) >= $2::date
      GROUP BY 2`,
    [req.user.id, sinceDay],
  );

  // ပထမဆုံးလမှ နောက်ဆုံးလအထိ ဆက်ပြီး ရှိသည်သမျှသော period ကို စီမည် (မှတ်တမ်းမရှသောလ = မပါ)
  // (လကွက်ကြောင်း ဖုံးခြင်းကို client helper (monthlyRevenueRows) က လုပ်သည် — ရက်အောက်တွင် period မရှိလျှင် chart က ကြောင်းကြောင်းဖြစ်မည်)
  const byPeriod = new Map();
  for (const r of trend.rows) {
    const cur = byPeriod.get(r.period) || { period: r.period, views: 0, inquiries: 0, listings: 0, deals: 0 };
    cur[r.metric] = r.n;
    byPeriod.set(r.period, cur);
  }
  const items = [...byPeriod.values()].sort((a, b) => (a.period < b.period ? -1 : 1));

  // 🥧 စာရင်း အခြေအနေ ဖြန့်ဖြူးမှု (ကိုယ်တိုင်းသာ)
  const byStatus = await query(
    `SELECT status, COUNT(*)::int AS n FROM properties WHERE owner_user_id = $1 GROUP BY status ORDER BY n DESC`,
    [req.user.id],
  );
  // 📊 မြို့နယ်အလိုက် စာရင်း အရေအတွက် (အများဆုံး ၁၀ မြို့နယ်)
  const byTownship = await query(
    `SELECT COALESCE(NULLIF(township, ''), '—') AS label, COUNT(*)::int AS n
       FROM properties WHERE owner_user_id = $1
      GROUP BY 1 HAVING COUNT(*) > 0 ORDER BY n DESC, label LIMIT 10`,
    [req.user.id],
  );

  res.json({
    items,
    months,
    by_status: byStatus.rows,
    by_township: byTownship.rows,
    totals: items.reduce((a, r) => ({
      views: a.views + r.views, inquiries: a.inquiries + r.inquiries,
      listings: a.listings + r.listings, deals: a.deals + r.deals,
    }), { views: 0, inquiries: 0, listings: 0, deals: 0 }),
  });
});

// ---------------- Own properties ----------------
router.get('/properties', async (req, res) => {
  const { q, status, purpose, type, page = 1, per_page = 12, sort = 'updated_at', dir = 'desc' } = req.query;
  const where = ['p.owner_user_id = $1'];
  const params = [req.user.id];
  const add = (cond, val) => { where.push(cond); params.push(val); };
  if (q) add(`(p.title ILIKE $${params.length + 1} OR p.code ILIKE $${params.length + 1} OR p.township ILIKE $${params.length + 1} OR p.region ILIKE $${params.length + 1})`, `%${q}%`);
  if (status) add(`p.status = $${params.length + 1}`, status);
  if (purpose) add(`p.purpose = $${params.length + 1}`, purpose);
  if (type) add(`p.type = $${params.length + 1}`, type);
  const whereSql = where.join(' AND ');
  const allowedSorts = ['created_at', 'updated_at', 'price', 'title', 'views'];
  const sortCol = allowedSorts.includes(sort) ? sort : 'updated_at';
  const dirSql = dir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(parseInt(per_page, 10) || 12, 100);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;
  const count = await q1(`SELECT COUNT(*)::int AS n FROM properties p WHERE ${whereSql}`, params);
  const rows = await query(
    `SELECT p.*, (p.featured_until IS NOT NULL AND p.featured_until > now()) AS featured,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos
     FROM properties p
     WHERE ${whereSql}
     ORDER BY p.${sortCol} ${dirSql}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );
  res.json({ total: count.n, page: parseInt(page, 10) || 1, per_page: limit, items: rows.rows });
});

router.get('/properties/:id', async (req, res) => {
  const p = await ownProperty(req.params.id, req.user.id);
  if (!p) return res.status(404).json({ error: 'Property not found' });
  const media = await query(`SELECT id, kind, filename, original_name, mime, size, caption, is_cover, cover_pos, cover_zoom FROM property_media WHERE property_id = $1 ORDER BY is_cover DESC, id`, [p.id]);
  res.json({ property: p, media: media.rows.map((m) => ({ ...m, url: `/uploads/${m.kind}/${m.filename}` })) });
});

router.post('/properties', async (req, res) => {
  // စာရင်းတင်ခြင်း — anti-spam rate-limit (၁ နာရီအတွင်း ၁၀ ခု) · အောက်တွင် Plan listing_limit လည်း စစ်သည်
  // Anti-spam: agent တစ်ဦး ၁ နာရီအတွင်း အများဆုံး ၁၀ ခုသာ (ပုံမှန် agent တွေကို မထိခိုက် — bot/flood သာ ပိတ်)
  const rl = await rateStore.hit(`agent-post:${req.user.id}`, 60 * 60 * 1000, 10);
  if (!rl.ok) {
    const retryAfter = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({ error: `စာရင်းတင်ခြင်း များလွန်းနေပါသည် — ${Math.ceil(retryAfter / 60)} မိနစ်အကြာတွင် ပြန်ကြိုးစားပါ (anti-spam)` });
  }
  // 💳 Plan — စာရင်းတင်ခွင့် (listing limit) — Free/Paid default = အကန့်အသတ်မဲ့
  // (တက်ကြွသော + ရောင်းချနေသော စာရင်းများကိုသာ ရေတွက်သည် — draft/ပိတ်ထားသော/ရောင်းပြီး မပါ)
  const mcfg = await getMonetizationConfig();
  const planInfo = await planUser(req);
  const listingLimit = await getPlanFeatureValue(planInfo, mcfg, 'listing_limit');
  if (Number.isFinite(listingLimit)) {
    const feats = await getPlanFeatures(planInfo, mcfg);
    const cnt = await q1(
      `SELECT COUNT(*)::int AS n FROM properties WHERE owner_user_id = $1 AND is_active = true AND status = 'available'`,
      [req.user.id]
    );
    if (cnt.n >= listingLimit) {
      return res.status(403).json({
        error: `စာရင်း အများဆုံး ${listingLimit} ခုသာ တင်နိုင်ပါသည် (${feats.label}) — ⭐ Paid သို့ အဆင့်မြှင့်ရန် Company ကို ဆက်သွယ်ပါ သို့မဟုတ် စာရင်းဟောင်း ပိတ်/ဖျက်ပါ`,
      });
    }
  }
  const raw = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, req.body || {})));
  const body = pickProperty(raw);
  if (!body.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  const dup = await findDuplicateProperty(body, null, req.user.id);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });
  // auto-publish — တင်သည်နှင့် ချက်ချင်း ပေါ်သည်
  if (body.is_active === undefined) body.is_active = true;
  // INSERT + auto code — lib/propertyInsert.js (owner_user_id = agent ကိုယ်တိုင်)
  const row = await insertPropertyRow(body, { createdBy: req.user.id, ownerUserId: req.user.id });
  if (body.polygon) await applyPolygonAreas(row.id, body.polygon);
  // 🔔 Saved-search matching — စာရင်းအသစ် နှင့် ကိုက်ညီသော saved searches ရှင်များထံ in-app notification (best-effort · response မနှောင့်)
  notifySavedSearchMatches(row).catch(() => {});
  await syncPropertyAds(req, row.id, req.body || {}, { price: row.price, currency: row.currency, agent_name: row.agent_name, agent_phone: row.agent_phone });
  await logActivity(req.user, 'agent_create_property', 'property', row.id, { code: row.code, title: row.title });
  res.status(201).json({ property: row });
});

router.put('/properties/:id', async (req, res) => {
  const existing = await ownProperty(req.params.id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  const raw = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, req.body || {})));
  const body = pickProperty(raw);
  if (body.title === undefined) body.title = existing.title;
  if (!body.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  const dup = await findDuplicateProperty(body, existing.id, req.user.id);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });
  const keys = Object.keys(body);
  const setSql = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
  const row = await q1(
    `UPDATE properties SET ${setSql}, updated_by = $${keys.length + 1}, updated_at = now() WHERE id = $${keys.length + 2} RETURNING *`,
    [...keys.map((k) => body[k]), req.user.id, existing.id]
  );
  if (body.polygon) await applyPolygonAreas(existing.id, body.polygon);
  else if (body.polygon === null) {
    await q1(`UPDATE properties SET polygon_area_acres=NULL, polygon_area_sqft=NULL, polygon_area_sqm=NULL, area_computed=NULL, area_computed_unit=NULL WHERE id=$1`, [existing.id]);
  }
  await syncPropertyAds(req, existing.id, req.body || {}, { price: row.price, currency: row.currency, agent_name: row.agent_name, agent_phone: row.agent_phone });
  await recordPropertyChanges(existing.id, existing, row, req.user);
  await logActivity(req.user, 'agent_update_property', 'property', existing.id, { code: row.code });
  res.json({ property: row });
});

router.patch('/properties/:id/active', async (req, res) => {
  const existing = await ownProperty(req.params.id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  const next = req.body && typeof req.body.is_active === 'boolean' ? req.body.is_active : !existing.is_active;
  // 💳 Plan — ပိတ်ထားသော စာရင်းကို ပြန်ဖွင့်လျှင်လည်း listing limit စစ်သည် (limit ကျော်မသွားစေရန်)
  if (next && !existing.is_active) {
    const mcfg = await getMonetizationConfig();
    const planInfo = await planUser(req);
    const listingLimit = await getPlanFeatureValue(planInfo, mcfg, 'listing_limit');
    if (Number.isFinite(listingLimit)) {
      const feats = await getPlanFeatures(planInfo, mcfg);
      const cnt = await q1(
        `SELECT COUNT(*)::int AS n FROM properties WHERE owner_user_id = $1 AND is_active = true AND status = 'available'`,
        [req.user.id]
      );
      if (cnt.n >= listingLimit) {
        return res.status(403).json({
          error: `စာရင်း အများဆုံး ${listingLimit} ခုသာ ဖွင့်ထားနိုင်ပါသည် (${feats.label}) — စာရင်းဟောင်း ပိတ်/ဖျက်ပြီးမှ ပြန်ဖွင့်ပါ`,
        });
      }
    }
  }
  const row = await q1(`UPDATE properties SET is_active = $1, updated_at = now() WHERE id = $2 RETURNING *`, [next, existing.id]);
  await recordPropertyChanges(existing.id, existing, row, req.user);
  await logActivity(req.user, 'agent_update_property', 'property', existing.id, { code: row.code, is_active: next });
  res.json({ property: row });
});

// ⭐ ထိပ်တန်း (Featured) — ကိုယ့်စာရင်းကို featured_until သတ်မှတ်/ဖြုတ်
// (💳 Plan — featured_limit စစ်သည် · Free = 0 → 403 · ⭐Paid = အကန့်အသတ်မဲ့ ·
//  ရက်စွဲ ကျော်လွန်ပါက အလိုအလျောက် ပြန် normal (cron မလို — featured_until > now() စစ်သည်))
router.post('/properties/:id/feature', async (req, res) => {
  const existing = await ownProperty(req.params.id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  const rawUntil = req.body?.featured_until;
  // ဖြုတ်ရန် — null / '' / 'null' → featured ပြုတ် (limit မစစ်ပါ)
  if (rawUntil === null || rawUntil === undefined || rawUntil === '' || String(rawUntil).toLowerCase() === 'null') {
    await q1('UPDATE properties SET featured_until = NULL WHERE id = $1', [existing.id]);
    await logActivity(req.user, 'agent_unfeature_property', 'property', existing.id, { code: existing.code });
    return res.json({ ok: true, featured_until: null });
  }
  const until = new Date(rawUntil);
  if (Number.isNaN(until.getTime())) return res.status(400).json({ error: 'featured_until ရက်စွဲ မမှန်ပါ' });
  if (until <= new Date()) return res.status(400).json({ error: 'ထိပ်တန်း ရက်စွဲသည် အနာဂတ် ဖြစ်ရမည်' });
  // 💳 Plan — featured_limit (Free = 0 → မရ · ⭐Paid = အကန့်အသတ်မဲ့)
  const mcfg = await getMonetizationConfig();
  const limit = await getPlanFeatureValue(await planUser(req), mcfg, 'featured_limit');
  if (Number.isFinite(limit)) {
    const cnt = await q1(
      `SELECT COUNT(*)::int AS n FROM properties
       WHERE owner_user_id = $1 AND featured_until > now() AND id <> $2`,
      [req.user.id, existing.id]
    );
    if (cnt.n >= limit) {
      return res.status(403).json({
        error: `ထိပ်တန်း (Featured) စာရင်း အများဆုံး ${limit} ခုသာ ထားနိုင်ပါသည် — ⭐ Paid plan တွင် အကန့်အသတ်မဲ့ ရသည်`,
      });
    }
  }
  await q1('UPDATE properties SET featured_until = $1 WHERE id = $2', [until, existing.id]);
  await logActivity(req.user, 'agent_feature_property', 'property', existing.id, { code: existing.code, featured_until: until.toISOString() });
  res.json({ ok: true, featured_until: until });
});

// 🗑 ဖျက်ခင့် ကိန်းဂဏန်း — သတိပေးချက် ပြရန်
router.get('/properties/:id/delete-impact', async (req, res) => {
  const row = await ownProperty(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  res.json(await getDeleteImpact(row.id));
});

// 🗑 ဖျက်ခြင်း — agent က သူ့ စကားဝှက် ဖြင့်သာ (စည်းမျဉ်း အားလုံး lib/propertyDeletion.js)
router.delete('/properties/:id', async (req, res) => {
  const row = await ownProperty(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  return deletePropertyGuarded(req, res, row, { auditAction: 'agent_delete_property' });
});

// ---------------- Own media (photos/videos) ----------------
router.post('/properties/:id/media', upload.array('files', 20), verifyUploadSize, verifyUploadContent, async (req, res) => {
  const prop = await ownProperty(req.params.id, req.user.id);
  if (!prop) return res.status(404).json({ error: 'Property not found' });
  if (!req.files || !req.files.length) return res.status(400).json({ error: 'No files uploaded' });
  const saved = [];
  for (const f of req.files) {
    const kind = req.body.kind || (f.destination.includes('video') ? 'video' : f.destination.includes('document') ? 'document' : 'photo');
    let isCover = false;
    if (kind === 'photo') {
      const cnt = await q1('SELECT COUNT(*)::int AS n FROM property_media WHERE property_id = $1 AND kind = $2', [prop.id, 'photo']);
      isCover = cnt.n === 0;
    }
    const { data } = kind === 'photo' ? imageToDbPayload(f, MAX_DB_PROPERTY_PHOTO) : { data: '' };
    const row = await q1(
      `INSERT INTO property_media (property_id, kind, filename, original_name, mime, size, caption, is_cover, data, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [prop.id, kind, f.filename, fixMojibake(f.originalname), f.mimetype, f.size, req.body.caption || '', isCover, data, req.user.id]
    );
    if (kind === 'photo') await makePhotoThumb(f.path, f.filename);
    saved.push(row);
  }
  await logActivity(req.user, 'agent_upload_property_media', 'property', prop.id, { files: saved.length });
  res.status(201).json({ media: saved.map(({ data, ...rest }) => ({ ...rest, url: `/uploads/${rest.kind}/${rest.filename}` })) });
});

router.delete('/media/:id', async (req, res) => {
  const row = await q1(
    `SELECT m.* FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.id = $1 AND p.owner_user_id = $2`,
    [parseInt(req.params.id, 10), req.user.id]
  );
  if (!row) return res.status(404).json({ error: 'Not found' });
  try { fs.unlinkSync(path.join(UPLOAD_DIR, row.kind, row.filename)); } catch {}
  await q1('DELETE FROM property_media WHERE id = $1', [row.id]);
  await logActivity(req.user, 'agent_delete_property_media', 'property', row.property_id, { file: row.original_name });
  res.json({ ok: true });
});

router.patch('/media/:id/cover', async (req, res) => {
  const row = await q1(
    `SELECT m.* FROM property_media m JOIN properties p ON p.id = m.property_id WHERE m.id = $1 AND m.kind = 'photo' AND p.owner_user_id = $2`,
    [parseInt(req.params.id, 10), req.user.id]
  );
  if (!row) return res.status(404).json({ error: 'Photo not found' });
  await q1('UPDATE property_media SET is_cover = false WHERE property_id = $1 AND kind = $2', [row.property_id, 'photo']);
  await q1('UPDATE property_media SET is_cover = true WHERE id = $1', [row.id]);
  await logActivity(req.user, 'agent_set_property_cover', 'property', row.property_id, { file: row.original_name });
  res.json({ ok: true });
});

// ---------------- Own inquiries (ကိုယ့်စာရင်းပေါ်က မေးမြန်းချက်များ) ----------------
router.get('/inquiries', async (req, res) => {
  // Monetization — agent က တိုက်ရိုက် ဆက်သွယ်ခွင့်ရှိသော စာရင်းများမှ မေးမြန်းချက်များသာ inbox ထဲ ပေါ်သည်
  // (free agent စာရင်းများမှ မေးမြန်းချက်ကို Company မှတဆင့် စီမံသည်)
  const rows = await query(
    `SELECT i.id, i.property_id, i.name, i.phone, i.email, i.message, i.status, i.created_at,
            i.routed_to, p.code, p.title, p.township, p.region
     FROM inquiries i
     JOIN properties p ON p.id = i.property_id
     WHERE p.owner_user_id = $1 AND i.routed_to = 'agent'
     ORDER BY i.created_at DESC
     LIMIT 200`,
    [req.user.id]
  );
  res.json({ items: rows.rows });
});

// ---------------- 💳 Leads (Free agent များ — credit ဖြင့် ဆက်သွယ်ရန် အချက်အလက် ဖွင့်) ----------------
// Free agent ၏ စာရင်းများပေါ်က မေးမြန်းချက်များသည် Company inbox (routed_to='company') သို့ ရောက်သည် —
// သို့သော် agent က ကိုယ့်စာရင်းအတွက် ဝင်လာသည့် lead ကို မြင်လိုပါက ဤနေရာမှ ဖွင့်ယူသည်:
//   · GET  /api/agent/leads              — ကိုယ့်စာရင်းများပေါ်က lead များ (ဆက်သွယ်ရန် အချက်အလက် masked)
//   · POST /api/agent/leads/:id/unlock  — credit ဖြင့် ဖွင့် (settings: lead_unlock_cost, default 1)
//     · unlock ပြီးသား lead ကို ပြန်ဖွင့်လျှင် အခမဲ့ (UNIQUE constraint — နှစ်ကြိမ် ပေးချေမိစေရန် မဟုတ်)
//     · credit မလုံလောက်လျှင် 402 — client က top-up တောင်းခံစာ ပြသည်
const leadCost = async () => {
  const n = parseInt(await getSetting('lead_unlock_cost'), 10);
  return Number.isFinite(n) && n >= 0 ? n : 1;
};

/** ဖုန်း/အီးမေးလ် masked — 09xxxxxxxxx → 09••••••789 (နောက် ၃ လုံးသာ) · a@b.com → a•••@•••.com */
function maskContact(phone, email) {
  const digits = String(phone || '').trim();
  const maskedPhone = digits
    ? (digits.length > 4 ? `${digits.slice(0, 2)}${'•'.repeat(Math.max(3, digits.length - 5))}${digits.slice(-3)}` : '••••')
    : '';
  const em = String(email || '').trim();
  const at = em.indexOf('@');
  const maskedEmail = at > 0
    ? `${em.slice(0, 1)}${'•'.repeat(3)}${'•'.repeat(3)}${em.slice(at)}`
    : '';
  return { phone: maskedPhone, email: maskedEmail };
}

router.get('/leads', async (req, res) => {
  const cost = await leadCost();
  const rows = await query(
    `SELECT i.id, i.property_id, i.name, i.message, i.status, i.created_at,
            i.phone AS phone_raw, i.email AS email_raw,
            (lu.id IS NOT NULL) AS unlocked,
            lu.cost AS unlock_cost, lu.unlocked_at,
            p.code, p.title, p.township, p.region
     FROM inquiries i
     JOIN properties p ON p.id = i.property_id AND p.owner_user_id = $1
     LEFT JOIN lead_unlocks lu ON lu.inquiry_id = i.id AND lu.agent_id = $1
     ORDER BY i.created_at DESC
     LIMIT 200`,
    [req.user.id]
  );
  const me = await q1('SELECT credit_balance FROM users WHERE id = $1', [req.user.id]);
  const items = rows.rows.map((r) => {
    const { phone, email } = r.unlocked
      ? { phone: r.phone_raw || '', email: r.email_raw || '' }
      : maskContact(r.phone_raw, r.email_raw);
    return {
      id: r.id,
      property_id: r.property_id,
      property: { code: r.code, title: r.title, township: r.township, region: r.region },
      name: r.name,
      message: r.message,
      status: r.status,
      created_at: r.created_at,
      phone, email,
      unlocked: !!r.unlocked,
      unlock_cost: r.unlock_cost ?? cost,
      unlocked_at: r.unlocked_at || null,
    };
  });
  res.json({ items, cost, credit_balance: me?.credit_balance ?? 0 });
});

router.post('/leads/:id/unlock', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'Invalid lead id' });
  // lead — ကိုယ့်စာရင်းပေါ်က မေးမြန်းချက်သာ (owner check — အခြားသူ့ lead မဖွင့်နိုင်)
  const lead = await q1(
    `SELECT i.id FROM inquiries i JOIN properties p ON p.id = i.property_id
     WHERE i.id = $1 AND p.owner_user_id = $2`,
    [id, req.user.id]
  );
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  // unlock ပြီးသား — အခမဲ့ ပြန်ပေး (UNIQUE (inquiry_id, agent_id) — နှစ်ကြိမ် ပေးချေမိစေရန် မဟုတ်)
  const existing = await q1('SELECT id FROM lead_unlocks WHERE inquiry_id = $1 AND agent_id = $2', [id, req.user.id]);
  if (existing) {
    const bal = await q1('SELECT credit_balance FROM users WHERE id = $1', [req.user.id]);
    return res.json({ ok: true, already: true, credit_balance: bal?.credit_balance ?? 0 });
  }
  let cost = await leadCost();
  try {
    const mcfg = await getMonetizationConfig();
    if (mcfg.free_plan_skip_lead_unlock) {
      const me = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
      // skip for free plan users (no explicit paid plan)
      if (me) {
        if (me.plan_tier === 'paid') {
          // keep cost
        } else if (me.plan_id) {
          try {
            const p = await q1('SELECT key FROM plans WHERE id = $1', [me.plan_id]);
            if (p?.key !== 'paid' && p?.key !== 'pro') cost = 0;
            else { /* keep cost */ }
          } catch { cost = 0; }
        } else {
          cost = 0;
        }
      } else {
        cost = 0;
      }
    }
  } catch {}
  if (cost > 0) {
    // 💳 atomic deduct — balance လုံလောက်မှသာ (ပြိုင်နက် unlock မှာ အနှုတ် မသွားစေရ)
    const upd = await q1(
      `UPDATE users SET credit_balance = credit_balance - $1
       WHERE id = $2 AND credit_balance >= $1 RETURNING credit_balance`,
      [cost, req.user.id]
    );
    if (!upd) return res.status(402).json({ error: `Credit မလုံလောက်ပါ — ဤ lead ကို ဖွင့်ရန် ${cost} credit လိုအပ်သည်`, cost });
  }
  try {
    await q1('INSERT INTO lead_unlocks (inquiry_id, agent_id, cost) VALUES ($1,$2,$3)', [id, req.user.id, cost]);
  } catch (e) {
    if (e.code === '23505') { // UNIQUE (inquiry_id, agent_id) — ပြိုင်နက် နှစ်ကြိမ် ဖွင့်မိ → credit ပြန်ထည့်
      if (cost > 0) await q1('UPDATE users SET credit_balance = credit_balance + $1 WHERE id = $2', [cost, req.user.id]);
      const bal = await q1('SELECT credit_balance FROM users WHERE id = $1', [req.user.id]);
      return res.json({ ok: true, already: true, credit_balance: bal?.credit_balance ?? 0 });
    }
    // အခြား အမှား — credit ပြန်ထည့်၍ အမှား ပြန်ပို့
    if (cost > 0) await q1('UPDATE users SET credit_balance = credit_balance + $1 WHERE id = $2', [cost, req.user.id]);
    throw e;
  }
  await logActivity(req.user, 'lead_unlock', 'inquiry', id, { cost });
  res.json({ ok: true, already: false, cost, credit_balance: (await q1('SELECT credit_balance FROM users WHERE id = $1', [req.user.id]))?.credit_balance ?? 0 });
});

router.patch('/inquiries/:id', async (req, res) => {
  const { status } = req.body || {};
  if (!['new', 'contacted', 'closed'].includes(status)) return res.status(400).json({ error: 'status မမှန်ပါ' });
  const row = await q1(
    `UPDATE inquiries i SET status = $1
     FROM properties p WHERE p.id = i.property_id AND i.id = $2 AND p.owner_user_id = $3
     RETURNING i.*`,
    [status, parseInt(req.params.id, 10), req.user.id]
  );
  if (!row) return res.status(404).json({ error: 'Inquiry not found' });
  await logActivity(req.user, 'agent_inquiry_status', 'inquiry', row.id, { status });
  res.json({ inquiry: row });
});

export default router;
