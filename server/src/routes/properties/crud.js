// 🧩 properties — GET ONE · LEAD · VIEW · CREATE · UPDATE · TOGGLE · DELETE · MERGE
// ⚠️ route order ကို မ ပြောင်းရ (`/:id` နှင့် `/:id/...` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1, pool } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { isAdminRole } from '../../../../shared/roles.js';
import { canWriteProperty } from '../../lib/propertyOwnership.js';
import { logActivity } from '../../lib/audit.js';
import { recordPropertyChanges } from '../../lib/history.js';
import { withUrlAll } from '../../lib/media.js';
import { sendServerError } from '../../lib/httpError.js';
import { notifySavedSearchMatches } from '../../lib/propertyAlerts.js';
import { insertPropertyRow, codeAssignSql } from '../../lib/propertyInsert.js';
import { getDeleteImpact, deletePropertyGuarded } from '../../lib/propertyDeletion.js';
import { MERGEABLE_COLUMNS, MERGE_NUM_COLUMNS, applyNewAgent, applyNewLocation, applyNewOptions, applyPolygonAreas, dupMsg, findDuplicateProperty, pickProperty, syncPropertyAds } from './shared.js';
// ⚡ C-1 နောက်ဆက်တွဲ — property အသစ် ထည့်/ပြင်/ဖျက်လျှင် `/locations` memo ကို ချက်ချင်း ဖျက်ရန်
import { invalidateMemo } from '../../lib/publicCache.js';
const router = Router();


// ---------------- GET ONE ----------------
router.get('/:id', requirePerm('properties.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Not found' });
  const row = await q1(
    `SELECT p.*, u.full_name AS creator_name,
       COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id) AS transaction_count,
       -- 🚩 ဤစာရင်းအပေါ် ဖောက်သည် တိုင်ချက် (ဖြေရှင်းရန် ကျန်) — PropertyDetail badge/link အတွက်
       (SELECT COUNT(*)::int FROM property_reports r WHERE r.property_id = p.id AND r.status = 'open') AS open_report_count
     FROM properties p LEFT JOIN users u ON u.id = p.created_by WHERE p.id = $1`, [id]);
  if (!row) return res.status(404).json({ error: 'Property not found' });

  const media = withUrlAll((await query('SELECT * FROM property_media WHERE property_id = $1 ORDER BY is_cover DESC, id', [id])).rows);
  const ads = (await query(
    `SELECT a.*, u.full_name AS creator_name
     FROM ads a LEFT JOIN users u ON u.id = a.created_by
     WHERE a.property_id = $1 ORDER BY a.ad_date DESC NULLS LAST, a.id DESC`, [id])).rows;
  const history = (await query(
    `SELECT ph.* FROM property_history ph WHERE ph.property_id = $1 ORDER BY ph.changed_at DESC LIMIT 100`, [id])).rows;
  const txns = (await query(
    `SELECT t.*, c.name AS client_name, u.full_name AS creator_name,
       (SELECT COUNT(*)::int FROM transaction_media tm WHERE tm.transaction_id = t.id) AS media_count
     FROM transactions t
     LEFT JOIN clients c ON c.id = t.client_id
     LEFT JOIN users u ON u.id = t.created_by
     WHERE t.property_id = $1 ORDER BY t.deal_date DESC NULLS LAST, t.id DESC`, [id])).rows;
  const followUps = (await query(
    `SELECT f.*, c.name AS client_name FROM follow_ups f LEFT JOIN clients c ON c.id = f.client_id WHERE f.property_id = $1 ORDER BY f.due_date`, [id])).rows;

  // Admin panel မှ ကြည့်ခြင်းကို website ကြည့်ရှုမှုအဖြစ် မရေတွက်ပါ (unique visitor စနစ်နှင့် မသက်ဆိုင်)
  res.json({ property: row, media, ads, history, transactions: txns, follow_ups: followUps });
});


// ---------------- LEAD ATTRIBUTION (📈 ဘယ်ကလာလဲ — views + inquiries + conversion) ----------------
// အိမ်ခြံမြေတစ်ခုချင်းစီ၏ စွမ်းဆောင်ရည် — ကြည့်ရှုမှု · မေးမြန်းမှု · ဖြစ်သွားသော အရောင်း
router.get('/:id/lead-stats', requirePerm('properties.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Not found' });
  const views = await q1(
    `SELECT COUNT(*)::int AS total, COUNT(DISTINCT ip_hash)::int AS unique_visitors,
            COUNT(*) FILTER (WHERE viewed_at > now() - interval '30 days')::int AS last30
     FROM property_view_log WHERE property_id = $1`, [id]);
  const inq = await q1(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS last30
     FROM inquiries WHERE property_id = $1`, [id]);
  const txn = await q1(
    `SELECT COUNT(*)::int AS total FROM transactions WHERE property_id = $1 AND status = 'completed'`, [id]);
  const recentInquiries = (await query(
    `SELECT id, name, phone, email, message, status, created_at FROM inquiries
     WHERE property_id = $1 ORDER BY created_at DESC LIMIT 20`, [id])).rows;
  const conv = views.total > 0 ? Math.round((inq.total / views.total) * 1000) / 10 : 0;
  res.json({
    views: views.total, unique_visitors: views.unique_visitors, views_last30: views.last30,
    inquiries: inq.total, inquiries_last30: inq.last30,
    transactions: txn.total,
    conversion_pct: conv, // ကြည့်မှု → မေးမြန်းမှု %
    recent_inquiries: recentInquiries,
  });
});


// ---------------- VIEW HISTORY (admin chart) ----------------
router.get('/:id/view-history', requirePerm('properties.view'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Not found' });
  const days = Math.min(parseInt(req.query.days, 10) || 30, 90);
  const rows = await query(
    `SELECT (viewed_at AT TIME ZONE 'UTC'::text)::date AS date, COUNT(*)::int AS views
     FROM property_view_log
     WHERE property_id = $1 AND viewed_at > now() - ($2 || ' days')::interval
     GROUP BY 1 ORDER BY 1`, [id, String(days)]);
  res.json({ property_id: id, days, items: rows.rows.map((r) => ({ date: r.date, views: r.views })) });
});


router.post('/', requirePerm('properties.create'), async (req, res) => {
  const raw = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, req.body || {})));
  const body = pickProperty(raw);
  if (!body.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  // နေရာတူ စာရင်း ရှိပြီးသားလား — တိုင်း/မြို့နယ်/ရပ်ကွက်/lot_no/ဧရိယာ/လိပ်စာဖြင့် စစ် (code သည် auto-generated မို့ code တည်းကို အားကိုးမရ)
  const dup = await findDuplicateProperty(body);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });
  // INSERT — lib/propertyInsert.js · autoCode: false (code ကို အောက်တွင် updated_at နှင့် SQL တစ်ကြောင်းတည်း ပေါင်းသည်)
  // 🔐 ownership (2026-10-23) — non-admin က ဖန်တီးသည့် စာရင်း၏ ပိုင်ရှင် ကိုယ်တိုင် ဖြစ်
  // (နောက်ပိုင်း ပြင်ဆင်း/media ခွင့်အတွက်) · admin က ဖန်တီးလျှင် company စာရင်း — owner NULL (ယခင်အတိုင်း)
  const row = await insertPropertyRow(body, {
    createdBy: req.user.id,
    ownerUserId: isAdminRole(req.user.role) ? null : req.user.id,
    autoCode: false,
  });
  // Post-insert ပြုပြင်မှုများ — code + updated_at ကို query တစ်ခုတည်းဖြင့် ပြုလုပ်သည် (round-trip လျှော့ရန်)
  // code prefix ကို settings မှ SQL တွင်ပင် ရယူ၍ code ကို ဖော်မတ်သည် (getCodePrefix query မလို)
  const sets = [];
  const pv = [];
  if (!row.code) {
    sets.push(codeAssignSql(pv.length + 1));
    pv.push(row.id);
  }
  // Data သွင်းသည့်နေ့ ထည့်လိုက်လျှင် — Last Update ကို ထိုနေ့မှ စတွက်ရန် updated_at ကို ထိုနေ့အတိုင်း သတ်မှတ်ပေး
  if (row.entry_date) {
    // entry_date သည် ယနေ့/အနာဂတ် (မြန်မာစံတော်ချိန်) ဖြစ်လျှင် updated_at = now() — အခုမှ ထည့်လိုက်သော
    // စာရင်းကို "နာရီအနည်းငယ်ခန့်က" ဟု မပြစေရန် · အတိတ်ရက်ဖြစ်မှသာ ထိုနေ့ သန်းခေါင်ယံမှ စတွက်ရန်
    sets.push(`updated_at = CASE WHEN $${pv.length + 1}::date < (now() AT TIME ZONE 'Asia/Yangon')::date
                                 THEN $${pv.length + 1}::date AT TIME ZONE 'Asia/Yangon'
                                 ELSE now() END`);
    pv.push(row.entry_date);
  }
  if (sets.length) {
    const upd = await q1(`UPDATE properties SET ${sets.join(', ')} WHERE id = $${pv.length + 1} RETURNING code, updated_at`, [...pv, row.id]);
    if (upd) {
      if (upd.code) row.code = upd.code;
      if (upd.updated_at) row.updated_at = upd.updated_at;
    }
  }
  if (body.polygon) await applyPolygonAreas(row.id, body.polygon);
  // Online ကြော်ငြာ အချက်အလက် ပါလာလျှင် — ကြော်ငြာမှတ်တမ်းများ တစ်ခါတည်း ထည့်ပေးမည် (ဈေးနှုန်းသမိုင်း အတွက်)
  // (ads array — website/ရက်/ဈေး မတူသော ကြော်ငြာ အများအပြား ထည့်နိုင်သည်)
  await syncPropertyAds(req, row.id, req.body || {}, { price: row.price, currency: row.currency, agent_name: row.agent_name, agent_phone: row.agent_phone });
  await logActivity(req.user, 'create_property', 'property', row.id, { code: row.code, title: row.title });
  // 🔔 Saved-search matching — ကိုက်ညီသော saved searches ရှင်များထံ in-app notification (best-effort · response မနှောင့်)
  notifySavedSearchMatches(row).catch(() => {});
  invalidateMemo('properties:locations').catch(() => {}); // 🏙 filter datalist — ချက်ချင်း အသစ်
  invalidateMemo('count:').catch(() => {}); // 🔢 listing total (C-2) — ချက်ချင်း အသစ်
  invalidateMemo('search-terms').catch(() => {}); // 🔎 key-search datalist (C-4) — ချက်ချင်း အသစ်
  res.status(201).json({ property: row });
});


// ---------------- UPDATE ----------------
router.put('/:id', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM properties WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  // 🔐 ownership (2026-10-23) — non-admin သည် ကိုယ့်ပိုင် စာရင်းကိုသာ ပြင်နိုင် (admin အားလုံး)
  if (!canWriteProperty(req.user, existing)) {
    return res.status(403).json({ error: 'ဤအိမ်ခြံမြေ စာရင်းကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင်စာရင်းကိုသာ ပြင်နိုင်ပါသည် (admin က အားလုံး ပြင်နိုင်သည်)' });
  }

  const raw = await applyNewLocation(req, await applyNewOptions(req, await applyNewAgent(req, req.body || {})));
  const body = pickProperty(raw);
  if (body.title === undefined) body.title = existing.title;
  if (!body.title) return res.status(400).json({ error: 'ခေါင်းစဉ် ထည့်ရပါမည်' });
  // ပြင်ဆင်သည့်အခါ ကိုယ့်စာရင်း မှလွဲ၍ နေရာတူ စာရင်း ရှိနေလျှင် မသိမ်းပေး
  const dup = await findDuplicateProperty(body, id);
  if (dup) return res.status(409).json({ error: dupMsg(dup) });

  const keys = Object.keys(body);
  // reset_last_update — client မှ မေးခွန်းအတည်ပြုချက် (true) ရှိမှ updated_at ကို now() သို့ ပြန်သတ်မှတ်မည်
  // (မပါလျှင် Last Update က Data သွင်းသည့်နေ့မှ ဆက်တွက်နေမည်)
  const resetLastUpdate = req.body && (req.body.reset_last_update === true || req.body.reset_last_update === '1' || req.body.reset_last_update === 1);
  const setSql = keys.map((k, i) => `${k} = $${i + 1}`).join(', ');
  // Last Update အချိန် သတ်မှတ်ချက်:
  //  - reset_last_update=true  → now() (အခုပြင်ဆင်ချိန်မှ စ)
  //  - entry_date ပြောင်းလိုက်သည် → ထိုနေ့အသစ်မှ စ
  //  - နှစ်ခုလုံး မရှိ → updated_at ကို မထိ (Data သွင်းသည့်နေ့မှ ဆက်တွက်)
  let updateTail = '';
  let tailParams = [];
  if (resetLastUpdate) updateTail = ', updated_at = now()';
  else if (body.entry_date !== undefined && body.entry_date !== null && body.entry_date !== '') {
    // entry_date သည် ယနေ့/အနာဂတ် (မြန်မာစံတော်ချိန်) ဖြစ်လျှင် updated_at = now() — အခုမှ ပြင်လိုက်သော
    // စာရင်းကို "နာရီအနည်းငယ်ခန့်က" ဟု မပြစေရန် · အတိတ်ရက်ဖြစ်မှသာ ထိုနေ့ သန်းခေါင်ယံမှ စတွက်ရန်
    updateTail = `, updated_at = CASE WHEN $${keys.length + 2}::date < (now() AT TIME ZONE 'Asia/Yangon')::date
                                      THEN $${keys.length + 2}::date AT TIME ZONE 'Asia/Yangon'
                                      ELSE now() END`;
    tailParams = [body.entry_date];
  }
  // id placeholder က tailParams ရှိ/မရှိပေါ် မူတည်ပြီး ရှေ့ရွေ့နိုင်သည် ($N+2 / $N+3)
  const idPlaceholder = keys.length + 1 + tailParams.length + 1;
  const row = await q1(
    `UPDATE properties SET ${setSql}, updated_by = $${keys.length + 1}${updateTail} WHERE id = $${idPlaceholder} RETURNING *`,
    [...keys.map((k) => body[k]), req.user.id, ...tailParams, id]
  );
  if (body.polygon) await applyPolygonAreas(id, body.polygon);
  // polygon ကို ရှင်းလိုက်လျှင် ဟောင်းနေသော မြေပုံဧရိယာ တန်ဖိုးများပါ ရှင်းပေးရန်
  // (မရှင်းလျှင် အသေးစိတ်စာမျက်နှာတွင် "မြေပုံတွက်ချက်" ဧရိယာ အဟောင်း ဆက်ပြနေမည်)
  else if (body.polygon === null) {
    await q1(
      `UPDATE properties SET polygon_area_acres=NULL, polygon_area_sqft=NULL, polygon_area_sqm=NULL, area_computed=NULL, area_computed_unit=NULL WHERE id=$1`,
      [id]
    );
  }

  // Online ကြော်ငြာ — အချက်အလက် ပါလာပြီး ယခင် active ကြော်ငြာနှင့် ကွဲလျှင် မှတ်တမ်းအသစ် ထည့်မည်
  // (ဥပမာ: iMyanmar House 32000 → 32200 ဈေးနှုန်း/ရက် ပြောင်းလဲ → timeline တွင် မှတ်တမ်းသစ် ပေါ်မည် ·
  //  မပြောင်းလဲပါက duplicate မထည့်ဘဲ ခေါင်/ပြန်သိမ်းသည့်အခါ ထပ်မထပ်စေရန်)
  await syncPropertyAds(req, id, req.body || {}, { price: row.price, currency: row.currency, agent_name: row.agent_name, agent_phone: row.agent_phone });

  await recordPropertyChanges(id, existing, row, req.user);
  await logActivity(req.user, 'update_property', 'property', id, { code: row.code });
  invalidateMemo('properties:locations').catch(() => {}); // 🏙 filter datalist — ချက်ချင်း အသစ်
  invalidateMemo('count:').catch(() => {}); // 🔢 listing total (C-2) — ချက်ချင်း အသစ်
  invalidateMemo('search-terms').catch(() => {}); // 🔎 key-search datalist (C-4) — ချက်ချင်း အသစ်
  res.json({ property: row });
});


// ---------------- TOGGLE ACTIVE (အရောင်း ဖွင့်/ပိတ်) ----------------
// is_active = false ဆိုလျှင် Website (Customer View) မှာ မပြတော့ — ဒေတာကတော့ စနစ်ထဲမှာ ရှိနေမည်
router.patch('/:id/active', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM properties WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  // 🔐 ownership (2026-10-23) — non-admin သည် ကိုယ့်ပိုင် စာရင်းကိုသာ ပြင်နိုင် (admin အားလုံး)
  if (!canWriteProperty(req.user, existing)) {
    return res.status(403).json({ error: 'ဤအိမ်ခြံမြေ စာရင်းကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင်စာရင်းကိုသာ ပြင်နိုင်ပါသည် (admin က အားလုံး ပြင်နိုင်သည်)' });
  }

  // body.is_active ပါလာလျှင် ထိုအတိုင်း၊ မပါလျှင် ပြောင်းပြန် (toggle)
  const next = req.body && typeof req.body.is_active === 'boolean' ? req.body.is_active : !existing.is_active;
  const row = await q1(
    `UPDATE properties SET is_active = $1, updated_by = $2, updated_at = now() WHERE id = $3 RETURNING *`,
    [next, req.user.id, id]
  );

  await recordPropertyChanges(id, existing, row, req.user);
  await logActivity(req.user, 'update_property', 'property', id, { code: row.code, is_active: next });
  res.json({ property: row });
});


// ⭐ ထိပ်တန်း (Featured) — Admin ဘက်မှ သတ်မှတ်/ဖြုတ် (agent portal ၏ feature endpoint နှင့် တူ)
// Admin အတွက် plan featured_limit မစစ် (admin က အပြည့်အဝ ထားနိုင်သည်) — agent ဘက်ကသာ limit စစ်သည်
router.patch('/:id/featured', requirePerm('properties.edit'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = await q1('SELECT * FROM properties WHERE id = $1', [id]);
  if (!existing) return res.status(404).json({ error: 'Property not found' });
  // 🔐 ownership (2026-10-23) — non-admin သည် ကိုယ့်ပိုင် စာရင်းကိုသာ ပြင်နိုင် (admin အားလုံး)
  if (!canWriteProperty(req.user, existing)) {
    return res.status(403).json({ error: 'ဤအိမ်ခြံမြေ စာရင်းကို ပြင်ဆင်ခွင့် မရှိပါ — ကိုယ့်ပိုင်စာရင်းကိုသာ ပြင်နိုင်ပါသည် (admin က အားလုံး ပြင်နိုင်သည်)' });
  }
  const rawUntil = req.body?.featured_until;
  // ဖြုတ်ရန် — null / '' / 'null' → featured ပြုတ်
  if (rawUntil === null || rawUntil === undefined || rawUntil === '' || String(rawUntil).toLowerCase() === 'null') {
    const row = await q1('UPDATE properties SET featured_until = NULL, updated_by = $2, updated_at = now() WHERE id = $1 RETURNING *', [id, req.user.id]);
    await recordPropertyChanges(id, existing, row, req.user);
    await logActivity(req.user, 'unfeature_property', 'property', id, { code: row.code });
    return res.json({ property: row, featured_until: null });
  }
  const until = new Date(rawUntil);
  if (Number.isNaN(until.getTime())) return res.status(400).json({ error: 'featured_until ရက်စွဲ မမှန်ပါ' });
  if (until <= new Date()) return res.status(400).json({ error: 'ထိပ်တန်း ရက်စွဲသည် အနာဂတ် ဖြစ်ရမည်' });
  const row = await q1('UPDATE properties SET featured_until = $1, updated_by = $2, updated_at = now() WHERE id = $3 RETURNING *', [until, req.user.id, id]);
  await recordPropertyChanges(id, existing, row, req.user);
  await logActivity(req.user, 'feature_property', 'property', id, { code: row.code, featured_until: until.toISOString() });
  res.json({ property: row, featured_until: until });
});


// ---------------- DELETE ----------------
// 🗑 ဖျက်ခင့် ကိန်းဂဏန်း — သတိပေးချက် ပြရန် (transaction · inquiry · photo/video/document · can_delete)
router.get('/:id/delete-impact', requirePerm('properties.delete'), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!await q1('SELECT id FROM properties WHERE id = $1', [id])) return res.status(404).json({ error: 'Property not found' });
  res.json(await getDeleteImpact(id));
});


// 🗑 ဖျက်ခြင်း — စည်းမျဉ်း အားလုံး `deletePropertyGuarded` (lib/propertyDeletion.js) တွင်
router.delete('/:id', requirePerm('properties.delete'), async (req, res) => {
  const row = await q1('SELECT * FROM properties WHERE id = $1', [parseInt(req.params.id, 10)]);
  if (!row) return res.status(404).json({ error: 'Property not found' });
  return deletePropertyGuarded(req, res, row, { requireCode: true });
});


router.post('/merge', requirePerm('properties.delete'), async (req, res) => {
  const primaryId = parseInt(req.body.primary_id, 10);
  const mergeIds = [...new Set((req.body.merge_ids || []).map((x) => parseInt(x, 10)).filter((x) => x && x !== primaryId))];
  if (!primaryId || mergeIds.length === 0) {
    return res.status(400).json({ error: 'ပေါင်းစည်းရန် အိမ်ခြံမြေ အနည်းဆုံး ၂ ခု ရွေးပါ' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pRes = await client.query('SELECT * FROM properties WHERE id = $1 FOR UPDATE', [primaryId]);
    const primary = pRes.rows[0];
    if (!primary) return res.status(404).json({ error: 'အဓိကစာရင်း မတွေ့ပါ' });
    const mRes = await client.query('SELECT * FROM properties WHERE id = ANY($1::int[])', [mergeIds]);
    const merges = mRes.rows;
    if (merges.length !== mergeIds.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'ပေါင်းစည်းရန် ရွေးထားသော စာရင်းအချို့ မတွေ့ပါ' });
    }

    // ၁) Scalar fields — client ရွေးထားသော တန်ဖိုးများ (fields) ကို ဦးစားပေးမည်
    const fields = (req.body.fields && typeof req.body.fields === 'object' && !Array.isArray(req.body.fields)) ? req.body.fields : {};
    const updates = {};
    for (const col of MERGEABLE_COLUMNS) {
      if (fields[col] !== undefined) updates[col] = fields[col];
    }
    const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && v && Object.keys(v).length === 0);
    // server-side fill — client မရွေးသော ကော်လံများတွင် အဓိကစာရင်း ဗလာဖြစ်နေလျှင် mergee မှ ဖြည့်မည်
    for (const col of MERGEABLE_COLUMNS) {
      if (updates[col] !== undefined) continue;
      if (!isEmpty(primary[col])) continue;
      for (const m of merges) {
        if (!isEmpty(m[col])) { updates[col] = m[col]; break; }
      }
    }
    // numeric normalization ('' → null · '1,500' → 1500)
    for (const c of MERGE_NUM_COLUMNS) {
      if (updates[c] !== undefined) {
        const n = parseFloat(String(updates[c]).replace(/,/g, ''));
        updates[c] = isNaN(n) ? null : n;
      }
    }
    // tags/features — union (ပေါင်းစည်း)
    updates.tags = [...new Set([...(primary.tags || []), ...merges.flatMap((m) => m.tags || [])])];
    const feats = { ...(primary.features || {}) };
    for (const m of merges) Object.assign(feats, m.features || {});
    updates.features = feats;
    // views — ပေါင်းစုသည်
    updates.views = (Number(primary.views) || 0) + merges.reduce((s, m) => s + (Number(m.views) || 0), 0);
    // polygon/area — အဓိကတွင် polygon မရှိလျှင် mergee မှ ယူမည်
    if (!primary.polygon) {
      for (const m of merges) {
        if (m.polygon) {
          updates.polygon = m.polygon;
          for (const c of ['polygon_area_acres', 'polygon_area_sqft', 'polygon_area_sqm', 'area_computed', 'area_computed_unit']) updates[c] = m[c];
          break;
        }
      }
    }

    // UPDATE အဓိကစာရင်း
    const setKeys = Object.keys(updates);
    if (setKeys.length) {
      const setSql = setKeys.map((k, i) => `${k} = $${i + 1}`).join(', ');
      const updParams = setKeys.map((k) => updates[k]);
      await client.query(
        `UPDATE properties SET ${setSql}, updated_at = now(), updated_by = $${updParams.length + 1} WHERE id = $${updParams.length + 2}`,
        [...updParams, req.user.id, primaryId]
      );
    }

    // ၂) ချိတ်ဆက်မှတ်တမ်းများ — mergee → primary သို့ ရွှေ့မည် (ဘာမှ မပျောက်စေရ)
    //    clients ဇယားတွင် property_id မရှိ (preferred_townships သာ) — follow_ups မှာတော့ ရှိသည်
    for (const m of merges) {
      for (const t of ['property_media', 'property_history', 'ads', 'transactions', 'inquiries', 'follow_ups']) {
        await client.query(`UPDATE ${t} SET property_id = $1 WHERE property_id = $2`, [primaryId, m.id]);
      }
    }
    // ads — အတိအကျတူညီသော မှတ်တမ်းများ (ad_id+website+ရက်+ဈေး) ထပ်နေပါက id ငယ်သော တစ်ခုသာ ထားမည်
    await client.query(
      `DELETE FROM ads a USING ads b
       WHERE a.property_id = $1 AND b.property_id = $1 AND a.id > b.id
         AND LOWER(BTRIM(COALESCE(a.ad_id, ''))) = LOWER(BTRIM(COALESCE(b.ad_id, '')))
         AND LOWER(BTRIM(COALESCE(a.ad_website, ''))) = LOWER(BTRIM(COALESCE(b.ad_website, '')))
         AND COALESCE(a.ad_date, '1900-01-01') = COALESCE(b.ad_date, '1900-01-01')
         AND COALESCE(a.price, -1) = COALESCE(b.price, -1)`,
      [primaryId]
    );

    // ၃) ပေါင်းစည်းကြောင်း မှတ်တမ်း — property_history (field='merge') တွင် မှတ်မည်
    //    (ဘယ်စာရင်းတွေ ပေါင်းခဲ့သည် — code နှင့် id — နောက်ပိုင်း စစ်ဆေးနိုင်ရန်)
    const mergedCodes = merges.map((m) => m.code).filter(Boolean);
    await client.query(
      `INSERT INTO property_history (property_id, field, old_value, new_value, changed_by, username)
       VALUES ($1, 'merge', $2::jsonb, $3::jsonb, $4, $5)`,
      [primaryId, JSON.stringify({ merged: mergedCodes, ids: mergeIds }), JSON.stringify({ into: primary.code }), req.user.id, req.user.username]
    );

    // ၄) mergee စာရင်းများ ဖျက်မည် (ချိတ်ဆက်မှတ်တမ်းများကို အထက်တွင် ရွှေ့ပြီးဖြစ်သည်)
    await client.query('DELETE FROM properties WHERE id = ANY($1::int[])', [mergeIds]);

    await client.query('COMMIT');
    invalidateMemo('properties:locations').catch(() => {}); // 🏙 filter datalist — ချက်ချင်း အသစ်
    invalidateMemo('count:').catch(() => {}); // 🔢 listing total (C-2) — ချက်ချင်း အသစ်
    invalidateMemo('search-terms').catch(() => {}); // 🔎 key-search datalist (C-4) — ချက်ချင်း အသစ်
    await logActivity(req.user, 'merge_property', 'property', primaryId, { into: primary.code, merged: mergedCodes });
    const fresh = await q1('SELECT * FROM properties WHERE id = $1', [primaryId]);
    res.json({ ok: true, property: fresh, merged: mergedCodes });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    return sendServerError(res, e, 'merge-properties');
  } finally {
    client.release();
  }
});


export default router;
