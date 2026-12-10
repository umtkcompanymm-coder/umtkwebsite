// 🧩 properties — LIST · LOCATIONS · SEARCH-TERMS · SIMILAR · COMPARE
// ⚠️ route order ကို မ ပြောင်းရ (`/:id` နှင့် `/:id/...` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { requirePerm } from '../../lib/permissions.js';
import { PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../../lib/media.js';
import { AREA_ACRES_SQL, AREA_MISMATCH_SQL, locationsGuard } from './shared.js';
// ⚡ 2026-12-03 (performance C-1) — `/locations` ၏ `DISTINCT` query ၃ ခုကို ၆၀s memo
import { memoQuery } from '../../lib/publicCache.js';
const router = Router();

// 🧾 admin list — `p.*` အစား ကော်လံ တိတိကျကျ (⚡ အဆင့် ၂)
// ------------------------------------------------------------
//  ဘာကြောင့်လဲ — ယခင် `SELECT p.*` သည် row တိုင်း၏ **`polygon` (GeoJSON ကွက် ကြီး)** ကို
//  ပါ ပို့ခဲ့သည် — `per_page` 500 အထိ ဖြစ်သဖြင့် စာမျက်နှာ တစ်ခုလျှင် payload ကြီး၊
//  client ကိုယ်တိုင်က ထို ကွက်ကို list တွင် **မ သုံးပါ** (`Properties.jsx` က
//  `polygon_area_acres` သာ ပြသည်)။
//  ဖြေ — ထို ကော်လံ ၁ ခုကို ချန်ထားပြီး ကျန်ကော်လံ အားလုံး အတိုင်း ပို့သည်
//  (`polygon` ကို `GET /api/properties/:id` — `crud.js` ၏ `p.*` — မှသာ ဆွဲသည်;
//   PropertyForm · မြေပုံ editor တို့က ထို detail ကို သုံးသည်)။
//  ⚠️ ကော်လံ အသစ် ထည့်လျှင် ဤစာရင်းတွင်လည် ထည့်ရ — CSV/PDF ကော်လံ ရွေးချယ်မှုက
//  row ၏ field အားလုံးကို ဖတ်နိုင်သဖြင့် (ချန်ထားလျှင် export တွင် ဗလာ ဖြစ်မည်)။
const ADMIN_LIST_COLS = `p.id, p.code, p.title, p.type, p.status, p.purpose,
  p.price, p.rent_price, p.currency, p.area_value, p.area_unit, p.area_computed, p.area_computed_unit,
  p.description, p.address, p.township, p.region, p.latitude, p.longitude, p.google_map_url,
  p.polygon_area_acres, p.polygon_area_sqft, p.polygon_area_sqm,
  p.bedrooms, p.bathrooms, p.floors, p.facing, p.owner_name, p.owner_phone,
  p.agent_name, p.agent_phone, p.agent_phone2, p.building_name, p.ward_village, p.street,
  p.lot_no, p.parcel_no, p.land_type, p.doc_type, p.owner_status,
  p.dim_length, p.dim_width, p.frontage_ft, p.price_per_sqft, p.tags, p.features,
  p.project_status, p.payment_plan, p.entry_date,
  p.fb_url, p.tiktok_url, p.youtube_url, p.instagram_url, p.linkedin_url, p.x_url,
  p.views, p.is_active, p.created_by, p.updated_by, p.owner_user_id, p.featured_until,
  p.created_at, p.updated_at, p.i18n`;


// ---------------- LIST ----------------
router.get('/', requirePerm('properties.view'), async (req, res) => {
  const { q, type, status, purpose, township, ward, agent, min_price, max_price, min_area, max_area,
          area_mismatch, page = 1, per_page = 20, sort = 'created_at', dir = 'desc', client = 0, land_type, doc_type } = req.query;
  const where = ['1=1'];
  const params = [];

  if (client === '1') where.push('p.client_count > 0');

  if (q) {
    where.push(`(p.title ILIKE $${params.length + 1} OR p.code ILIKE $${params.length + 1} OR p.region ILIKE $${params.length + 1}
      OR p.township ILIKE $${params.length + 1} OR p.ward_village ILIKE $${params.length + 1} OR p.address ILIKE $${params.length + 1}
      OR p.owner_name ILIKE $${params.length + 1} OR p.description ILIKE $${params.length + 1}
      OR EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE t ILIKE $${params.length + 1}))`);
    params.push(`%${q}%`);
  }
  const add = (cond, val) => { where.push(cond); params.push(val); };
  if (type) add(`p.type = $${params.length + 1}`, type);
  // virtual status values — available_sale / available_rent → status + purpose combined filter
  if (status === 'available_sale') { add(`p.status = $${params.length + 1}`, 'available'); add(`p.purpose = $${params.length + 1}`, 'sale'); }
  else if (status === 'available_rent') { add(`p.status = $${params.length + 1}`, 'available'); add(`p.purpose = $${params.length + 1}`, 'rent'); }
  else if (status) add(`p.status = $${params.length + 1}`, status);
  if (purpose) add(`p.purpose = $${params.length + 1}`, purpose);
  if (land_type) add(`p.land_type = $${params.length + 1}`, land_type);
  if (doc_type) add(`p.doc_type = $${params.length + 1}`, doc_type);
  if (township) add(`p.township ILIKE $${params.length + 1}`, `%${township}%`);
  if (ward) add(`p.ward_village ILIKE $${params.length + 1}`, `%${ward}%`);
  if (agent) add(`p.agent_name ILIKE $${params.length + 1}`, `%${agent}%`);
  if (min_price) add(`(COALESCE(p.price,0) >= $${params.length + 1})`, parseFloat(min_price));
  if (max_price) add(`(COALESCE(p.price,0) <= $${params.length + 1})`, parseFloat(max_price));
  if (min_area) add(`(${AREA_ACRES_SQL} >= $${params.length + 1})`, parseFloat(min_area));
  if (max_area) add(`(${AREA_ACRES_SQL} <= $${params.length + 1})`, parseFloat(max_area));
  // ⚠️ ဧရိယာ မကိုက်ညီ — dims နှင့် area_value မကိုက်သော စာရင်းများသာ
  if (area_mismatch === '1') where.push(AREA_MISMATCH_SQL);

  const whereSql = where.join(' AND ');
  const allowedSorts = ['created_at', 'updated_at', 'price', 'area_value', 'title', 'views', 'township', 'ward_village'];
  const sortCol = allowedSorts.includes(sort) ? sort : 'created_at';
  const dirSql = dir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(parseInt(per_page, 10) || 20, 500);
  const offset = (Math.max(parseInt(page, 10) || 1, 1) - 1) * limit;

  const count = await q1(
    `SELECT COUNT(*)::int AS n FROM properties p WHERE ${whereSql}`,
    params
  );

  const rows = await query(
    `SELECT ${ADMIN_LIST_COLS}, u.full_name AS creator_name,
       COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id) AS transaction_count,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
     FROM properties p
     LEFT JOIN users u ON u.id = p.created_by
     WHERE ${whereSql}
     ORDER BY p.${sortCol} ${dirSql}
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]
  );

  res.json({
    total: count.n,
    page: parseInt(page, 10) || 1,
    per_page: limit,
    items: rows.rows,
  });
});

router.get('/locations', locationsGuard, async (req, res) => {
  // ⚡ 2026-12-03 (performance C-1) — filter datalist (တိုင်း/မြို့နယ်/ရပ်ကွက်) သည်
  //   admin property form ဖွင့်တိုင်း ဇယားတစ်ခုလုံးကို `DISTINCT` ၃ ခုဖြင့် ကင်ခဲ့သည်
  //   (properties table scan × 3 · locations table scan × 1 · land_type scan × 1)။
  //   ထို စာရင်းများသည် **ပြောင်းလဲမှု ရှားသည်** ⇒ ၆၀ စက္ကန့် memo (တစ်ချိန်တည်း ခေါ်သူ
  //   များလည်း query တစ်ခုသာ ပြေး · Redis ရှိလျှင် instance များ အကြားလည်း share) —
  //   TTL ကုန်လျှင် ပထမ ခေါ်သူက ပြန်ဆွဲသည် (ဒေတာ အသစ်ဆုံး ၆၀s အတွင်း ပြန် ပါလာမည်)
  const LOC_TTL_MS = 60 * 1000;
  const rows = await memoQuery('properties:locations:base', LOC_TTL_MS, () => query(
    `SELECT DISTINCT region, township, ward_village FROM properties
     WHERE (region IS NOT NULL AND region <> '')
        OR (township IS NOT NULL AND township <> '')
        OR (ward_village IS NOT NULL AND ward_village <> '')
     ORDER BY 1, 2, 3`
  ));
  const managed = await memoQuery('properties:locations:managed', LOC_TTL_MS, () => query(
    `SELECT DISTINCT region, township, ward FROM locations
     WHERE region <> '' OR township <> '' OR ward <> ''`
  ));
  const regions = new Set();
  const townships = new Set();
  const wards = new Set();
  const landTypes = new Set();
  // cascade filter (တိုင်း → မြို့နယ် → ရပ်ကွက်) အတွက် mapping
  const townshipsByRegion = new Map();
  const wardsByTownship = new Map();
  const addT = (region, township) => { if (region && township) { if (!townshipsByRegion.has(region)) townshipsByRegion.set(region, new Set()); townshipsByRegion.get(region).add(township); } };
  const addW = (township, ward) => { if (township && ward) { if (!wardsByTownship.has(township)) wardsByTownship.set(township, new Set()); wardsByTownship.get(township).add(ward); } };
  for (const r of rows.rows) {
    if (r.region) regions.add(r.region);
    if (r.township) townships.add(r.township);
    if (r.ward_village) wards.add(r.ward_village);
    addT(r.region, r.township);
    addW(r.township, r.ward_village);
  }
  for (const r of managed.rows) {
    if (r.region) regions.add(r.region);
    if (r.township) townships.add(r.township);
    if (r.ward) wards.add(r.ward);
    addT(r.region, r.township);
    addW(r.township, r.ward);
  }
  const lt = await memoQuery('properties:locations:land', LOC_TTL_MS, () => query(
    `SELECT DISTINCT land_type FROM properties WHERE land_type IS NOT NULL AND land_type <> '' ORDER BY 1`
  ));
  for (const r of lt.rows) if (r.land_type) landTypes.add(r.land_type);
  const sortMy = (a, b) => a.localeCompare(b, 'my');
  const mapObj = (m) => Object.fromEntries([...m.entries()].map(([k, v]) => [k, [...v].sort(sortMy)]));
  res.json({
    regions: [...regions].sort(sortMy),
    townships: [...townships].sort(sortMy),
    wards: [...wards].sort(sortMy),
    landTypes: [...landTypes].sort(sortMy),
    townshipsByRegion: mapObj(townshipsByRegion),
    wardsByTownship: mapObj(wardsByTownship),
  });
});


// ---------------- SEARCH TERMS (existing values for key-search datalist) ----------------
router.get('/search-terms', requirePerm('properties.view'), async (req, res) => {
  const cap = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 10), 500);
  // SQL တွင် ကန့်သတ် — ဇယားတစ်ခုလုံး စကင်လုပ်နေခြင်းကို ရှောင်သည်
  // (JS cap သည် အတူတူပင် — အသစ်ဆုံး cap ခုမှ ဖတ်သည်နှင့် တူညီ)
  // ⚡ 2026-12-03 (performance C-4) — admin key-search datalist သည် form ဖွင့်တိုင်း
  //   ဇယားကို `ORDER BY updated_at DESC` ဖြင့် ပြန်ဖတ်ခဲ့သည် ⇒ ၆၀s memo (cap အလိုက် key)။
  //   ဒေတာ ပြောင်းလဲမှု သည် ရှားသဖြင့် ၆၀s အတွင်း အသစ်ဆုံး/မြို့နယ် အနည်းငယ် နောက်ကျခြင်း
  //   လက်ခံနိုင် — property mutation တွင် `invalidateMemo('search-terms')` ဖြင့် ချက်ချင်း ဖျက်သည်
  const rows = await memoQuery(`search-terms:${cap}`, 60 * 1000, () => query(
    `SELECT title, code, owner_name, township FROM properties
     ORDER BY updated_at DESC LIMIT $1`,
    [cap]
  ));
  const titles = new Set();
  const codes = new Set();
  const owners = new Set();
  const townships = new Set();
  for (const r of rows.rows) {
    if (r.title) titles.add(r.title);
    if (r.code) codes.add(r.code);
    if (r.owner_name) owners.add(r.owner_name);
    if (r.township) townships.add(r.township);
  }
  // key search (q) က title/code/township/owner_name ကို ရှာသည် — အားလုံးကို စာရင်းတစ်ခုတည်းတွင် စုပြီး အသစ်ဆုံးမှ စသည်
  const all = new Set();
  [...codes, ...titles, ...townships, ...owners].forEach((t) => { if (t) all.add(t); });
  res.json({ terms: [...all].slice(0, cap) });
});


// ---------------- SIMILAR (ဆင်တူစာရင်း — Online ကြော်ငြာများ ထပ်နေမှု ကာကွယ်ရန်) ----------------
// မြို့နယ် + ရပ်ကွက် + လမ်း + အိမ်အမှတ် ဖြင့် ရှာပြီး — စာရင်းအသစ်ထည့်ခါနီး "ဒါ တူတူပဲလား?" ကြည့်ရန်
router.post('/similar', requirePerm('properties.view'), async (req, res) => {
  const { township, ward_village, street, lot_no, exclude_id } = req.body || {};
  const t = String(township || '').trim();
  const w = String(ward_village || '').trim();
  const st = String(street || '').trim();
  const lot = String(lot_no || '').trim();
  const items = [];
  if (!t && !w && !st && !lot) return res.json({ items });

  // (က) အိမ်အမှတ် (lot_no) အတိအကျ တူ — သေချာသော တွဲ (lot_no တစ်ခုတည်း ဖြင့်လည်း)
  if (lot) {
    const r = await query(
      `SELECT p.id, p.code, p.title, p.township, p.ward_village, p.street, p.lot_no, p.price, p.currency, p.status, p.purpose
       FROM properties p
       WHERE LOWER(BTRIM(COALESCE(p.lot_no,''))) = LOWER(BTRIM($1))
         AND p.id <> COALESCE($2::int, 0)
       ORDER BY p.updated_at DESC LIMIT 10`,
      [lot, exclude_id ? parseInt(exclude_id, 10) : null]
    );
    for (const x of r.rows) items.push({ ...x, match: 'lot', reason: 'အိမ်/အကွက်အမှတ် တူညီ' });
  }
  // (ခ) မြို့နယ် + ရပ်ကွက် + လမ်း တူ — ဖြစ်နိုင်ခြေ တွဲ (lot_no မပါသော ကြော်ငြာများ)
  if (t && (w || st)) {
    const conds = [`LOWER(BTRIM(COALESCE(p.township,''))) = LOWER(BTRIM($1))`];
    const params = [t, exclude_id ? parseInt(exclude_id, 10) : null];
    if (w) { conds.push(`LOWER(BTRIM(COALESCE(p.ward_village,''))) = LOWER(BTRIM($${params.length + 1}))`); params.push(w); }
    if (st) { conds.push(`LOWER(BTRIM(COALESCE(p.street,''))) = LOWER(BTRIM($${params.length + 1}))`); params.push(st); }
    const r = await query(
      `SELECT p.id, p.code, p.title, p.township, p.ward_village, p.street, p.lot_no, p.price, p.currency, p.status, p.purpose
       FROM properties p
       WHERE ${conds.join(' AND ')} AND p.id <> COALESCE($2::int, 0)
       ORDER BY p.updated_at DESC LIMIT 10`,
      params
    );
    for (const x of r.rows) {
      if (items.some((i) => i.id === x.id)) continue;
      items.push({ ...x, match: 'location', reason: 'မြို့နယ်/ရပ်ကွက်/လမ်း တူညီ' });
    }
  }
  res.json({ items });
});


// ---------------- COMPARE ----------------
router.get('/compare', requirePerm('properties.view'), async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map((s) => parseInt(s, 10)).filter(Boolean);
  if (!ids.length) return res.json({ items: [] });
  const rows = await query(
    `SELECT p.*,
       COALESCE((SELECT full_name FROM users WHERE id = p.updated_by), (SELECT full_name FROM users WHERE id = p.created_by), '') AS last_editor_name,
       (SELECT COUNT(*)::int FROM transactions t WHERE t.property_id = p.id) AS transaction_count,
       (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
       ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
     FROM properties p WHERE p.id = ANY($1::int[])`,
    [ids]
  );
  res.json({ items: rows.rows });
});


export default router;
