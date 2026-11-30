import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { hasForeignLetters } from '../lib/myanmarText.js';
import { normalizeI18nInput } from '../lib/i18n.js';
import { invalidatePublic } from '../lib/publicCache.js';

// မြို့နယ်/ရပ်ကွက် စာရင်းအုပ်ချုပ်မှု — Administration မှ ကြိုထည့်ထားသော စာရင်းများ
const router = Router();
router.use(requireAuth);

// GET /api/locations — စီမံထားသော နေရာစာရင်း (region → township → wards ပုံစံ)
router.get('/', async (req, res) => {
  // 🌐 i18n ကိုပါ ပြန် — Administration က နာမည် ဘာသာပြန် ဖည့်ရန် (AdminPanel → နေရာစာရင်း)
  const rows = await query(
    `SELECT id, region, township, ward, i18n FROM locations
     ORDER BY region NULLS LAST, township NULLS LAST, ward NULLS LAST LIMIT 5000`
  );
  const regions = new Map(); // region -> { townships: Map<township -> Set<ward> + id> }
  const regionOrder = [];
  const regionIds = new Map();
  const regionI18n = new Map();
  for (const r of rows.rows) {
    if (!r.region) continue;
    if (!regions.has(r.region)) {
      regions.set(r.region, new Map());
      regionOrder.push(r.region);
    }
    const townships = regions.get(r.region);
    if (!r.township) continue;
    if (!townships.has(r.township)) townships.set(r.township, { wards: new Map(), id: r.id, i18n: r.i18n });
    if (r.ward && !townships.get(r.township).wards.has(r.ward)) {
      townships.get(r.township).wards.set(r.ward, { id: r.id, i18n: r.i18n });
    }
    if (!regionIds.has(r.region)) { regionIds.set(r.region, r.id); regionI18n.set(r.region, r.i18n); }
  }
  const tree = regionOrder.map((region) => ({
    region,
    id: regionIds.get(region),
    i18n: regionI18n.get(region) || {},
    townships: [...regions.get(region).entries()].map(([township, v]) => ({
      township,
      id: v.id,
      i18n: v.i18n || {},
      wards: [...v.wards.entries()]
        .map(([name, w]) => ({ id: w.id, name, i18n: w.i18n || {} }))
        .sort((a, b) => a.name.localeCompare(b.name, 'my')),
    })),
  }));
  res.json({ tree });
});

// POST /api/locations/sync — အိမ်ခြံမြေဒေတာထဲ ရှိနေသော တိုင်း/မြို့နယ်/ရပ်ကွက်များကို
// စီမံထားသော စာရင်းထဲ တစ်ခါတည်း ထည့်ပေးသည် (form/filter dropdown များတွင် ပေါ်စေရန်)
router.post('/sync', requirePerm('locations.manage'), async (req, res) => {
  const rows = await query(
    `SELECT DISTINCT region, township, ward_village AS ward FROM properties
     WHERE (region IS NOT NULL AND region <> '')
        OR (township IS NOT NULL AND township <> '')
        OR (ward_village IS NOT NULL AND ward_village <> '')`
  );
  let inserted = 0;
  for (const r of rows.rows) {
    const ins = await query(
      `INSERT INTO locations (region, township, ward) VALUES ($1, $2, $3)
       ON CONFLICT (region, township, ward) DO NOTHING RETURNING id`,
      [r.region || '', r.township || '', r.ward || '']
    );
    if (ins.rows.length) inserted++;
  }
  await logActivity(req.user, 'sync_locations', 'locations', null, { inserted, total: rows.rows.length });
  res.json({ ok: true, inserted, total: rows.rows.length });
});

// POST /api/locations — အသစ်ထည့်ရန် { region, township?, ward? }
router.post('/', requirePerm('locations.manage'), async (req, res) => {
  const { region = '', township = '', ward = '' } = req.body || {};
  const r = String(region || '').trim();
  const t = String(township || '').trim();
  const w = String(ward || '').trim();
  if (!r && !t) return res.status(400).json({ error: 'တိုင်း/ပြည်နယ် သို့မဟုတ် မြို့နယ် အနည်းဆုံး တစ်ခု လိုအပ်သည်' });
  // နေရာနာမည်များကို မြန်မာစာဖြင့်သာ ထည့်နိုင်ရန် — အင်္ဂလိပ် အက္ခရာ ပါလျှင် ငြင်းပယ်သည်
  for (const [label, val] of [['တိုင်း/ပြည်နယ်', r], ['မြို့နယ်', t], ['ရပ်ကွက်/ကျေးရွာ', w]]) {
    if (val && hasForeignLetters(val)) {
      return res.status(400).json({ error: `${label} နာမည်ကို မြန်မာစာဖြင့်သာ ထည့်ပါ — English စာလုံး မသုံးပါနှင့်` });
    }
  }
  // duplicate မဖြစ်စေရန် — UNIQUE (region, township, ward) ကြောင့် အလိုအလျောက် ကာကွယ်သည် (atomic)
  const ins = await query(
    `INSERT INTO locations (region, township, ward) VALUES ($1, $2, $3)
     ON CONFLICT (region, township, ward) DO UPDATE SET region = EXCLUDED.region
     RETURNING id`,
    [r, t, w]
  );
  const id = ins.rows[0].id;
  await logActivity(req.user, 'add_location', 'locations', id, { region: r, township: t, ward: w });
  res.json({ ok: true, id });
});

// PUT /api/locations/i18n — နာမည် ဘာသာပြန် သိမ်းရန် (bulk)
//   body: { entries: [{ id, i18n: { en: { region, township, ward }, zh: { … } } }] }
//   · မူရင်း region/township/ward ကော်လံများ လုံးဝ မထိ (ဘာသာပြန်သာ ရေးသည်)
//   · မသိသော ဘာသာ/အကွက် အားလုံး sanitizeI18n က ဖျောက်သည် (mass-assignment ကာကွယ်ရန်)
router.put('/i18n', requirePerm('locations.manage'), async (req, res) => {
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  if (!entries.length) return res.status(400).json({ error: 'ဘာသာပြန် စာရင်း လိုအပ်သည်' });
  let saved = 0;
  for (const e of entries) {
    const id = parseInt(e?.id, 10);
    if (!Number.isInteger(id)) continue;
    const tr = normalizeI18nInput(e?.i18n, 'locations');
    if (!tr.ok) continue;
    const r = await query('UPDATE locations SET i18n = $1::jsonb WHERE id = $2 RETURNING id', [tr.value, id]);
    if (r.rows.length) saved++;
  }
  // website ရဲ့ နေရာနာမည် cache ကို ချက်ချင်း သက်တမ်းတိုး —
  // မဟုတ်ပါက သိမ်းပြီးနောက် ၅ မိနစ်အထိ ဘာသာပြန်အဟောင်း ပေါ်နေမည်
  invalidatePublic('location-names');
  await logActivity(req.user, 'translate_locations', 'locations', null, { saved, requested: entries.length });
  res.json({ ok: true, saved });
});

// DELETE /api/locations — ?id= (ရပ်ကွက် တစ်ခုတည်း) | ?region= | ?township= (&region=)
router.delete('/', requirePerm('locations.manage'), async (req, res) => {
  const { id, region, township } = req.query;
  // နေရာ ဖျက်လျှင် ထို နာမည်ရဲ့ ဘာသာပြန် cache လည်း ဖျက်ရမည်
  invalidatePublic('location-names');
  if (id) {
    const r = await query('DELETE FROM locations WHERE id=$1 RETURNING id', [parseInt(id, 10)]);
    if (r.rows.length) await logActivity(req.user, 'delete_location', 'locations', parseInt(id, 10), { byId: true });
    return res.json({ ok: true, deleted: r.rows.length });
  }
  // township (နှင့် ရွေးချယ်နိုင်သော region) ကို region ထက် အရင်စစ်ပါ —
  // မဟုတ်ပါက township=..&region=.. တောင်းဆိုမှုက region တစ်ခုလုံးကို ဖျက်မိမည်
  if (township) {
    const r = region
      ? await query('DELETE FROM locations WHERE township=$1 AND region=$2', [String(township), String(region)])
      : await query('DELETE FROM locations WHERE township=$1', [String(township)]);
    await logActivity(req.user, 'delete_location', 'locations', null, { township: String(township), region: region ? String(region) : undefined, deleted: r.rowCount });
    return res.json({ ok: true, deleted: r.rowCount });
  }
  if (region) {
    const r = await query('DELETE FROM locations WHERE region=$1', [String(region)]);
    await logActivity(req.user, 'delete_location', 'locations', null, { region: String(region), deleted: r.rowCount });
    return res.json({ ok: true, deleted: r.rowCount });
  }
  return res.status(400).json({ error: 'id, region သို့မဟုတ် township လိုအပ်သည်' });
});

export default router;
