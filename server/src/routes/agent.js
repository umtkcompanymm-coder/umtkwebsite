// ============================================================
//  Public Marketplace — Agent Portal API (/api/agent)
//  ပြင်ပ Company/Agency/Agent အကောင့်များအတွက် —
//  · ကိုယ့်စာရင်းများကိုသာ စီမံနိုင် (tenant isolation: owner_user_id)
//  · တင်သည်နှင့် ချက်ချင်း ပေါ်သည် (auto-publish)
//  · free tier: စာရင်း ၅ ခု အထိ (users.listing_limit) — paid ဖြင့် တိုးနိုင်
// ============================================================
import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { query, q1 } from '../db.js';
import { requireAuth, requireAgent } from '../middleware/auth.js';
import { logActivity } from '../lib/audit.js';
import { recordPropertyChanges } from '../lib/history.js';
import { makePhotoThumb } from '../lib/images.js';
import { PHOTOS_COL, COVER_POS_COL } from '../lib/media.js';
import { upload, UPLOAD_DIR, fixMojibake, imageToDbPayload, MAX_DB_PROPERTY_PHOTO, verifyUploadContent } from '../middleware/upload.js';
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

function isPaid(user) {
  // paid tier — plan_until မရှိ (အကန့်အသတ်မဲ့) သို့မဟုတ် သက်တမ်း မကုန်သေးလျှင်
  if (user.plan_tier !== 'paid') return false;
  if (!user.plan_until) return true;
  return new Date(user.plan_until) > new Date();
}

// ---------------- Profile + stats (dashboard) ----------------
router.get('/me', async (req, res) => {
  const me = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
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
  res.json({
    user: {
      id: me.id, username: me.username, full_name: me.full_name, email: me.email,
      phone: me.phone, role: me.role, avatar: me.avatar || '', agency_name: me.agency_name || '',
      agent_verified: !!me.agent_verified, plan_tier: me.plan_tier || 'free',
      listing_limit: me.listing_limit ?? 5, created_at: me.created_at,
    },
    paid: isPaid(me),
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
  res.json({ user: { id: row.id, full_name: row.full_name, email: row.email, phone: row.phone, agency_name: row.agency_name || '', avatar: row.avatar || '' } });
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
  const me = await q1('SELECT * FROM users WHERE id = $1', [req.user.id]);
  // Quota — free tier: listing_limit (5) · paid: အကန့်အသတ်မဲ့ (listing_limit=999 သို့ admin သတ်မှတ်)
  if (!isPaid(me)) {
    const used = await q1('SELECT COUNT(*)::int AS n FROM properties WHERE owner_user_id = $1', [req.user.id]);
    if (used.n >= (me.listing_limit ?? 5)) {
      return res.status(403).json({ error: `Free tier ဖြင့် စာရင်း အများဆုံး ${me.listing_limit ?? 5} ခု တင်နိုင်ပါသည် — ပိုတင်ရန် paid plan သို့ အဆင့်မြှင့်ပါ` });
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
  const row = await q1(`UPDATE properties SET is_active = $1, updated_at = now() WHERE id = $2 RETURNING *`, [next, existing.id]);
  await recordPropertyChanges(existing.id, existing, row, req.user);
  await logActivity(req.user, 'agent_update_property', 'property', existing.id, { code: row.code, is_active: next });
  res.json({ property: row });
});

router.delete('/properties/:id', async (req, res) => {
  const row = await ownProperty(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  await q1('DELETE FROM properties WHERE id = $1', [row.id]);
  await logActivity(req.user, 'agent_delete_property', 'property', row.id, { code: row.code, title: row.title });
  res.json({ ok: true });
});

// ---------------- Own media (photos/videos) ----------------
router.post('/properties/:id/media', upload.array('files', 20), verifyUploadContent, async (req, res) => {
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
  const rows = await query(
    `SELECT i.id, i.property_id, i.name, i.phone, i.email, i.message, i.status, i.created_at,
            p.code, p.title, p.township, p.region
     FROM inquiries i
     JOIN properties p ON p.id = i.property_id
     WHERE p.owner_user_id = $1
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
