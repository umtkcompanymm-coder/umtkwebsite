// ============================================================
//  Public Marketplace — Agent Portal API (/api/agent)
//  ပြင်ပ Company/Agency/Agent အကောင့်များအတွက် —
//  · ကိုယ့်စာရင်းများကိုသာ စီမံနိုင် (tenant isolation: owner_user_id)
//  · တင်သည်နှင့် ချက်ချင်း ပေါ်သည် (auto-publish)
//  · စာရင်းတင်ခြင်း — Plan အလိုက် ကန့်သတ် (Free = ၃ ခုအထိ · Paid = အကန့်အသတ်မဲ့) · anti-spam rate-limit (၁ နာရီ/၁၀)
// ============================================================
import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { store as rateStore } from '../lib/rateLimitStore.js';
import { requireAuth, requireAgent } from '../middleware/auth.js';
import { getMonetizationConfig, isEffectivelyPaid, getPlanFeatures, getPlanFeatureValue } from '../lib/monetization.js';
import { logActivity } from '../lib/audit.js';
import { recordPropertyChanges } from '../lib/history.js';
import { makePhotoThumb } from '../lib/images.js';
import { PHOTOS_COL, COVER_POS_COL } from '../lib/media.js';
import { notifySavedSearchMatches } from '../lib/propertyAlerts.js';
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
async function planUser(req) {
  return q1('SELECT id, plan_tier, plan_until, plan_id, listing_limit FROM users WHERE id = $1', [req.user.id]);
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
    // 💳 Plan — feature entitlements (tier · label · direct_contact · listing_limit · featured_limit)
    plan: feats,
    // 💳 Quota — စာရင်း limit ၏ လက်ရှိအသုံးပြုမှု (UI မှာ upgrade CTA ပြရန်)
    quota: { used: quotaUsed.n, limit: feats.listing_limit },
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
  const media = await query(`SELECT id, kind, filename, original_name, mime, size, caption, is_cover, cover_pos FROM property_media WHERE property_id = $1 ORDER BY is_cover DESC, id`, [p.id]);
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
  // 💳 Plan — စာရင်းတင်ခွင့် (listing limit) — Free = ၃ ခုအထိ · Paid = အကန့်အသတ်မဲ့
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
  const keys = Object.keys(body);
  const cols = [...keys, 'created_by', 'owner_user_id'];
  const vals = [...keys.map((k) => body[k]), req.user.id, req.user.id];
  const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
  const row = await q1(`INSERT INTO properties (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`, vals);
  if (!row.code) {
    const upd = await q1(
      `UPDATE properties SET code = COALESCE((SELECT NULLIF(BTRIM(value), '') FROM settings WHERE key = 'code_prefix'), 'PR') || '-' || LPAD($1::text, 4, '0') WHERE id = $1 RETURNING code`,
      [row.id]
    );
    if (upd) row.code = upd.code;
  }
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

router.delete('/properties/:id', async (req, res) => {
  const row = await ownProperty(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  await q1('DELETE FROM properties WHERE id = $1', [row.id]);
  await logActivity(req.user, 'agent_delete_property', 'property', row.id, { code: row.code, title: row.title });
  res.json({ ok: true });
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
