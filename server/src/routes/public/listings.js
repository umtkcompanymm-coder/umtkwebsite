// 🧩 public — LISTINGS — properties(list/detail) · report
// ⚠️ route order ကို မ ပြောင်းရ (sub-path နှင့် `:id` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1, readQuery } from '../../db.js';
import { withUrlAll, PHOTOS_COL, COVER_POS_COL, COVER_ZOOM_COL } from '../../lib/media.js';
import { memoQuery } from '../../lib/publicCache.js';
import { countPropertyView } from '../../lib/views.js';
import { getMonetizationConfig, isEffectivelyPaid } from '../../lib/monetization.js';
import { langOf, localizeRow, localizeRows } from '../../lib/i18n.js';
import { reportSchema, parseOr400 } from '../../../../shared/schemas.js';
import { FACET_TTL_MS, MAP_COLS, PUBLIC_PROPERTY_MEDIA_SELECT, PUBLIC_PROPERTY_SELECT, cacheMapViewOnly, reportLimit } from './shared.js';
const router = Router();

// ⚠️ ဤနေရာတွင် `shortCache(…, 'properties')` မ ထည့်ရ — ၎င်းက စာရင်း view ကိုပါ ၃၀ စက္ကန့်
// cache လုပ်သဖြင့် admin က အိမ်ခြံမြေ အသစ်ထည့်လျှင် “Refresh နှိပ်မှ ပေါ်တာ” ဖြစ်သည်
// (test/public-map-view.test.js ⑦ — စာရင်း view ကို cache မ ခံရ)။
router.get('/properties', cacheMapViewOnly, async (req, res) => {
  const { q, type, purpose, township, region, ward, land_type, doc_type, min_price, max_price, featured, exclude_featured, ids, project_status, sort = 'created_at', dir = 'desc', limit = 12, page = 1 } = req.query;
  const where = ["p.is_active = true", "p.status = 'available'"];
  const params = [];
  // ⚖️ Compare page — ?ids=1,2,3 → ဤ id များသာ (နှိုင်းယှဉ်ရန် · active+available အတိုင်း)
  if (ids) {
    const idList = String(ids).split(',').map((s) => parseInt(s, 10)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 20);
    if (idList.length) { where.push(`p.id = ANY($${params.length + 1}::int[])`); params.push(idList); }
  }
  if (q) {
    where.push(`(p.title ILIKE $${params.length+1} OR p.code ILIKE $${params.length+1} OR p.region ILIKE $${params.length+1} OR p.township ILIKE $${params.length+1} OR p.ward_village ILIKE $${params.length+1} OR p.address ILIKE $${params.length+1}
      OR p.description ILIKE $${params.length+1} OR EXISTS (SELECT 1 FROM unnest(p.tags) t WHERE t ILIKE $${params.length+1}))`);
    params.push(`%${q}%`);
  }
  if (type) { where.push(`p.type = $${params.length+1}`); params.push(type); }
  if (purpose) { where.push(`p.purpose = $${params.length+1}`); params.push(purpose); }
  if (land_type) { where.push(`p.land_type = $${params.length+1}`); params.push(land_type); }
  if (doc_type) { where.push(`p.doc_type = $${params.length+1}`); params.push(doc_type); }
  if (township) { where.push(`p.township ILIKE $${params.length+1}`); params.push(`%${township}%`); }
  if (region) { where.push(`p.region ILIKE $${params.length+1}`); params.push(`%${region}%`); }
  if (ward) { where.push(`p.ward_village ILIKE $${params.length+1}`); params.push(`%${ward}%`); }
  // 🆕 New Projects — project_status=pre_sale|under_construction|completed filter
  if (project_status) { where.push(`p.project_status = $${params.length+1}`); params.push(project_status); }
  if (min_price) { where.push(`(COALESCE(p.price,0) >= $${params.length+1})`); params.push(parseFloat(min_price)); }
  if (max_price) { where.push(`(COALESCE(p.price,0) <= $${params.length+1})`); params.push(parseFloat(max_price)); }
  // ⭐ ထိပ်တန်း (Featured) — `featured=1` → သက်ဝင်နေသော စာရင်းများသာ · `exclude_featured=1` →
  // သီးခြား "ထိပ်တန်း စာရင်းများ" strip တွင် ပြထားသောကြောင့် ပင်မ grid ထဲ ထပ်မပြ (dup ရှောင်)
  if (featured === '1') {
    where.push(`(p.featured_until IS NOT NULL AND p.featured_until > now())`);
  }
  if (exclude_featured === '1') {
    where.push(`(p.featured_until IS NULL OR p.featured_until <= now())`);
  }
  const lim = Math.min(parseInt(limit, 10) || 12, 500);
  const off = (Math.max(parseInt(page, 10) || 1, 1) - 1) * lim;
  // ids ဖြင့် ရှာလျှင် count/township/region ဆိုင်ရာ facets မလို — မြင်သာစေရန် flag သာ
  if (ids) { params.limitHint = lim; }

  // 🗺 `view=map` — marker ဆွဲရန် လိုသော ကော်လံများသာ · **query တစ်ခုတည်း**
  // (COUNT နှင့် facet ၄ ခု မလုပ် — SiteMap သည် `items` ကိုသာ သုံးသည်)
  // ⚡ featured (featured_until > now()) အစုကို ရှေးဦး၊ ကျန်ကို created_at/price အစဉ် — query ၂ ခု ခွဲသည်
  // ယခင် `ORDER BY (featured_until IS NOT NULL AND featured_until > now()) DESC` သည် volatile
  // expression ဖြစ်သဖြင့် index ကို sort အတွက် သုံးခွင့် မပြုခဲ့ ⇒ row များလာလျှင် တန်းတိုင်း sort
  // (100k row bench: 57 ms)။ ယခု — အစုနှစ်ခုကို သီးခြား ဆွဲပြီး **ရလဒ် အစဉ် မ ပြောင်းဘဲ** ပေါင်း
  // သဖြင့် `idx_properties_list (is_active, status, created_at DESC)` ကို planner သုံးနိုင်သည်။
  const orderCol = sort === 'price' ? 'p.price' : 'p.created_at';
  const orderDir = dir === 'asc' ? 'ASC' : 'DESC';
  const splitFeatured = featured !== '1' && exclude_featured !== '1';
  const FEAT = ' AND p.featured_until IS NOT NULL AND p.featured_until > now()';
  const NON_FEAT = ' AND (p.featured_until IS NULL OR p.featured_until <= now())';
  const LIST_COLS = `p.id, p.code, p.title, p.type, p.status, p.purpose, p.price, p.rent_price, p.currency,
         p.land_type, p.doc_type,
         p.area_value, p.area_unit, p.dim_length, p.dim_width, p.area_computed, p.area_computed_unit, p.township, p.region, p.address, p.ward_village,
         p.description, p.bedrooms, p.bathrooms, p.floors, p.facing, p.latitude, p.longitude, p.polygon,
         p.polygon_area_acres, p.polygon_area_sqft,         p.tags, p.views, p.updated_at, p.created_at, p.project_status, p.payment_plan,
         p.featured_until, p.i18n,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom`;
  // ⚠️ R10 — `cols` ကို **parameter** အဖြစ် မ လက်ခံဘဲ closed-set key ('map' | 'list') ဖြင့် ရွေးသည်။
  // ခွဲပြီးနောက် public-PII guard က `SELECT ${…}` interpolation ကို **static allow-list const**
  // အဖြစ် ဖြေရှင်းနိုင်ရမည် (parameter ဖြစ်နေလျှင် ဖြေရှင်း၍ မရ ⇒ unresolved) —
  // call site ၂ ခုကလည်း ဤ key ၂ ခုသာ ပေးသဖြင့် အပြုအမူ အတိအကျ အတူ။
  const pageRows = async (colsKey, limit, offset) => {
    const cols = colsKey === 'map' ? MAP_COLS : LIST_COLS;
    const sql = (extra, l, o) => `SELECT ${cols} FROM properties p WHERE ${where.join(' AND ')}${extra}
       ORDER BY ${orderCol} ${orderDir}, p.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    if (!splitFeatured) return (await readQuery(sql('', limit, offset), [...params, limit, offset])).rows;
    const need = offset + limit;
    const [feat, rest] = await Promise.all([
      readQuery(sql(FEAT, need, 0), [...params, need, 0]),
      readQuery(sql(NON_FEAT, need, 0), [...params, need, 0]),
    ]);
    return [...feat.rows, ...rest.rows].slice(offset, offset + limit);
  };

  if (req.query.view === 'map') {
    const mapRows = await pageRows('map', lim, off);
    return res.json({ total: mapRows.length, items: localizeRows(mapRows, langOf(req), 'properties') });
  }

  // round-trip နှေးခြင်းကို လျှော့ရန် — query ၅ ခုလုံး parallel (Promise.all) ပြေးသည်
  // (အရင်က count → rows → townships → regions → wardRows ဆင့်ပြေးလို့ listing တစ်ခုတည်းက 5× ကြာခဲ့သည်)
  // ⚡ 2026-12-03 (performance C-2) — `COUNT(*)` သည် filter တစ်မျိုးစီအတွက် ဇယားကို
  //   ထပ်မံ ရေတွက်ခဲ့သည် (payload မကြီးသော်လည် query တိုင်း scan · စာမျက်နှာ တစ်ခုလျှင်
  //   1 ကြိမ် => ၃၀s အတွင်း filter တူသူ များစွာ ဆိုလျှင် ထပ် မ ရေတွက်တော့)။
  //   စာရင်း **row များ** ကို cache မ ခံရ (`test/public-map-view.test.js ⑦` အတိုင်း —
  //   admin အသစ်ထည့်လျှင် ချက်ချင်း ပေါ်ရမည်) · property mutation တွင် `count:` ကို ဖျက်သည်
  //   (crud.js · propertyDeletion.js) ⇒ total လည် ၃၀s ထက် ပို stale မ ဖြစ်ရ
  const countKey = `count:${where.join(' AND ')}:${JSON.stringify(params)}`;
  const [count, rows, townships, regions, wardRows, regionTownshipRows] = await Promise.all([
    memoQuery(countKey, 30 * 1000, () => q1(`SELECT COUNT(*)::int AS n FROM properties p WHERE ${where.join(' AND ')}`, params)),
    pageRows('list', lim, off).then((r) => ({ rows: r })),
    // ရှိပြီးသား အိမ်ခြံမြေဒေတာ + Administration မှ စီမံထားသော စာရင်း နှစ်မျိုးလုံး (ကြိုထည့်ထားသော မြို့နယ်များ မပေါ်ဘဲ မနေစေရန်)
    memoQuery('facets:townships', FACET_TTL_MS, () => query(
      `SELECT DISTINCT township FROM (
         SELECT township FROM properties WHERE is_active=true AND township <> '' AND status='available'
         UNION
         SELECT township FROM locations WHERE township <> ''
       ) t ORDER BY township LIMIT 5000`)),
    memoQuery('facets:regions', FACET_TTL_MS, () => query(
      `SELECT DISTINCT region FROM (
         SELECT region FROM properties WHERE is_active=true AND region IS NOT NULL AND region <> '' AND status='available'
         UNION
         SELECT region FROM locations WHERE region <> ''
       ) t ORDER BY region LIMIT 5000`)),
    // ရပ်ကွက်/ကျေးရွာ — flat list + မြို့နယ် → ရပ်ကွက်စာရင်း (မြို့နယ်ရွေးထားလျှင် သက်ဆိုင်ရာ ရပ်ကွက်များသာ ပြရန်)
    memoQuery('facets:wards', FACET_TTL_MS, () => query(
      `SELECT township, ward_village FROM (
         SELECT township, ward_village FROM properties WHERE is_active=true AND status='available' AND ward_village IS NOT NULL AND ward_village <> ''
         UNION
         SELECT township, ward FROM locations WHERE ward IS NOT NULL AND ward <> ''
       ) t ORDER BY township, ward_village LIMIT 5000`)),
    // ဒေသ → မြို့နယ်စာရင်း (Website မှာ တိုင်းရွေးရင် သက်ဆိုင်ရာ မြို့နယ်များသာ ပြရန် — cascade filter)
    memoQuery('facets:region-township', FACET_TTL_MS, () => query(
      `SELECT region, township FROM (
         SELECT region, township FROM properties WHERE is_active=true AND status='available'
           AND region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
         UNION
         SELECT region, township FROM locations WHERE region IS NOT NULL AND region <> '' AND township IS NOT NULL AND township <> ''
       ) t ORDER BY region, township LIMIT 5000`)),
  ]);
  const allWards = [];
  const wardByTownship = {};
  for (const r of wardRows.rows) {
    const w = r.ward_village;
    if (!allWards.includes(w)) allWards.push(w);
    if (r.township) {
      (wardByTownship[r.township] = wardByTownship[r.township] || []).push(w);
    }
  }
  const townshipByRegion = {};
  for (const r of regionTownshipRows.rows) {
    if (r.region) {
      (townshipByRegion[r.region] = townshipByRegion[r.region] || []).push(r.township);
    }
  }
  res.json({
    total: count.n, items: localizeRows(rows.rows, langOf(req), 'properties'),
    townships: townships.rows.map((r) => r.township), regions: regions.rows.map((r) => r.region),
    wards: allWards, wardByTownship, townshipByRegion,
  });
});


router.post('/properties/:id/report', reportLimit, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(404).json({ error: 'Property not found' });
  const prop = await q1('SELECT id FROM properties WHERE id = $1 AND is_active = true', [id]);
  if (!prop) return res.status(404).json({ error: 'Property not found' });
  const parsed = parseOr400(reportSchema, req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const b = parsed.value;
  await q1(
    `INSERT INTO property_reports (property_id, reason, details, reporter_name, reporter_phone)
     VALUES ($1,$2,$3,$4,$5)`,
    [id, b.reason, b.details, b.name, b.phone]
  );
  res.status(201).json({ ok: true, message: 'သတင်းပို့ပြီးပါပြီ — စီမံခန့်ခွဲသူအဖွဲ့က စစ်ဆေးပါမည်' });
});


router.get('/properties/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const propLang = langOf(req);
  const rawRow = await q1(
    `SELECT ${PUBLIC_PROPERTY_SELECT}
     FROM properties p WHERE p.id = $1 AND p.is_active = true`, [id]);
  if (!rawRow) return res.status(404).json({ error: 'Property not found' });
  // 🌐 ?lang=en|zh — ခေါင်းစဉ်/ဖော်ပြချက်/လိပ်စာ/မြို့နယ် ဘာသာပြန်
  const row = localizeRow(rawRow, propLang, 'properties');
  // 🏪 စာရင်းတင်သူ (portal agent) — ပရိုဖိုင်နှင့် တွဲပေးသည် (verified/အဖွဲ့/ဆက်သွယ်ရန်) —
  // direct contact (paid) ရမှသာ ဖုန်း/email ပြ · မရလျှင် ဗလာ (client က "UMTK မှ တဆင့်" ပြမည်)
  if (row.owner_user_id) {
    try {
      const cfg = await getMonetizationConfig();
      const ow = await q1(
        `SELECT u.id, u.full_name, u.email, u.phone, u.agency_name, u.agent_verified, u.avatar,
                u.plan_tier, u.plan_until, u.plan_id, u.direct_contact, u.featured_limit, u.plan_price_monthly
         FROM users u WHERE u.id = $1 AND u.role = 'agent' AND u.active = true`,
        [row.owner_user_id]
      );
      if (ow) {
        ow.direct_contact = await isEffectivelyPaid(ow, cfg);
        ow.plan_paid = ow.plan_tier === 'paid' && (!ow.plan_until || new Date(ow.plan_until) > new Date());
        if (!ow.direct_contact) { ow.phone = ''; ow.email = ''; }
        delete ow.plan_tier; delete ow.plan_until; delete ow.plan_price_monthly;
        row.owner = ow;
      } else row.owner = null;
    } catch (e) { row.owner = null; } // owner တွဲမအောင်လျှင် page ကို မထိခိုက်စေရ
  }
  // media + related — parallel · views counter ကို fire-and-forget လုပ်သည် (page load ကို မထိခိုက်စေရ)
  const [media, related] = await Promise.all([
    query(`SELECT ${PUBLIC_PROPERTY_MEDIA_SELECT} FROM property_media m WHERE m.property_id = $1 ORDER BY m.is_cover DESC, m.id`, [id]),
    query(
      `SELECT id, title, code, price, rent_price, township, type, purpose, polygon_area_acres, i18n,
         (SELECT ${PHOTOS_COL('m')} FROM property_media m WHERE m.property_id = p.id AND m.kind='photo') AS photos,
         ${COVER_POS_COL()} AS cover_pos, ${COVER_ZOOM_COL()} AS cover_zoom
       FROM properties p WHERE is_active=true AND status='available' AND township = $1 AND id <> $2
       ORDER BY updated_at DESC LIMIT 4`, [rawRow.township, id]),
  ]);
  // Website ကြည့်ရှုမှု — bot ဖယ် · IP တစ်ခု ၂၄ နာရီအတွင်း ၁ ကြိမ်သာ (unique visitor)
  // fire-and-forget — page load ကို မထိခိုက်စေရန် · response ထဲမှာ DB ထဲက လက်ရှိတန်ဖိုး ပြသည်
  countPropertyView(id, req).catch(() => {});
  res.json({
    property: row,
    // 🔐 F-07 — document (ပိုင်ရှင်/ID/စာချုပ် စာရွက်စာတမ်း) များကို public response ထဲ မပို့တော့ပါ —
    // URL သည် public static မှတဆင့် ရနိုင်သဖြင့် (ယခင်) enumeration လုပ်နိုင်သည်။
    // admin/staff portal မှသာ media (docs အပါ) ရမည် (GET /api/properties/:id)။
    media: withUrlAll(media.rows.filter((m) => m.kind !== 'document')),
    related: localizeRows(related.rows, propLang, 'properties'),
  });
});

export default router;
