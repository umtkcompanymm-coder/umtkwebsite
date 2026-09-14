import { Router } from 'express';
import multer from 'multer';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requirePerm } from '../lib/permissions.js';
import { logActivity } from '../lib/audit.js';
import { readSheet, isBlankCell, xlsxBuffer } from '../lib/excel.js';
import { verifyUploadContent, verifyUploadSize } from '../middleware/upload.js';

const router = Router();
router.use(requireAuth, requirePerm('reports.manage'));

// ဈေးကွက်စာရင်း chart အတွက် ဒေသစာရင်း (dropdown) — sales_stats ထဲက distinct regions
router.get('/regions', async (req, res) => {
  const r = await query("SELECT DISTINCT region FROM sales_stats WHERE region <> '' ORDER BY region");
  res.json({ regions: r.rows.map((x) => x.region) });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// လ နာမည် — မြန်မာ/အင်္ဂလိပ် နှစ်မျိုးလုံး လက်ခံသည် (ဥပမာ 6 / 06 / ဇွန် / June / jun)
const MM_MONTHS = ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'];
const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function parseMonth(v) {
  if (isBlankCell(v)) return 0;
  const n = parseInt(v, 10);
  if (n >= 1 && n <= 12) return n;
  const raw = String(v).trim();
  const mi = MM_MONTHS.indexOf(raw);
  if (mi >= 0) return mi + 1;
  const s = raw.toLowerCase();
  const ei = EN_MONTHS.findIndex((m) => m.startsWith(s));
  if (ei >= 0) return ei + 1;
  return 0;
}

const CURRENCIES = ['MMK', 'USD', 'THB', 'SGD', 'EUR', 'JPY'];

// တန်ဖိုး စစ်ဆေး — year (2000–2100), month (1–12), region မဖြစ်မနေ, count >= 0, amount optional
// ငွေကြေး (currency) + ယူနစ် (amount_unit: lakh/kyat) — PropertyForm နှင့် ကိုက်ညီအောင်
// MMK + သိန်း → ကျပ် (×100,000) အဖြစ် သိမ်းသည် · အခြားငွေကြေးများ → တန်ဖိုးအတိုင်း
function validate(body) {
  const year = parseInt(body.year, 10);
  const month = parseInt(body.month, 10);
  const region = String(body.region || '').trim();
  if (!year || year < 2000 || year > 2100) return { error: 'ခုနှစ် (2000–2100) ထည့်ပါ' };
  if (!month || month < 1 || month > 12) return { error: 'လ (1–12) ထည့်ပါ' };
  if (!region) return { error: 'တိုင်း/ပြည်နယ် ထည့်ပါ' };
  // အကွက်အရေအတွက် — မထည့်ပါက ၁ ကွက်အဖြစ် သိမ်းသည် (တစ်ကွက်ဈေးနှုန်း အကြမ်းဖျဉ်း ထည့်သည့်အခါ များသောအားဖြင့် ၁ သာ)
  const rawCount = parseInt(body.count, 10);
  const count = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 1;
  const currency = String(body.currency || 'MMK').trim().toUpperCase() || 'MMK';
  if (!CURRENCIES.includes(currency)) {
    return { error: `ငွေကြေး မမှန်ပါ — ${CURRENCIES.join(' / ')} သုံးပါ` };
  }
  // unit မပါပါက MMK → သိန်း (အသုံးအများဆုံး) · အခြားငွေကြေး → တန်ဖိုးအတိုင်း
  // (Excel မှ လာနိုင်သော KYAT / Lakh စသည့် case ကွဲများကိုပါ လက်ခံရန် toLowerCase)
  const unit = currency === 'MMK' ? (String(body.amount_unit || 'lakh').toLowerCase() === 'kyat' ? 'kyat' : 'lakh') : 'kyat';
  let amount = null;
  if (body.amount !== undefined && body.amount !== null && String(body.amount).trim() !== '') {
    const n = parseFloat(body.amount);
    if (Number.isNaN(n) || n < 0) return { error: 'ငွေပမာဏ မှန်ကန်စွာ ထည့်ပါ' };
    amount = (currency === 'MMK' && unit === 'lakh') ? n * 100000 : n;
  }
  return {
    data: {
      year, month,
      region,
      township: String(body.township || '').trim(),
      count,
      amount,
      currency,
      amount_unit: unit,
    },
  };
}

router.get('/', async (req, res) => {
  const year = parseInt(req.query.year, 10) || null;
  const where = year ? 'WHERE year = $1' : '';
  const params = year ? [year] : [];
  const rows = await query(
    `SELECT id, year, month, region, township, count, amount, currency, created_at, updated_at
     FROM sales_stats ${where} ORDER BY year DESC, month DESC, region, township`, params);
  res.json({ items: rows.rows });
});

// ---------------- SAMPLE EXCEL (Template) ----------------
router.get('/template', async (req, res) => {
  const example = { year: 2024, month: 6, region: 'ရန်ကုန်', township: 'ဗဟန်း', count: 5, currency: 'MMK', amount_unit: 'kyat', amount: 50000000 };
  const guide = [
    ['ကော်လံအမည် (Column)', 'အဓိပ္ပါယ်', 'ဥပမာ'],
    ['year', 'ခုနှစ် (2000–2100) *', '2024'],
    ['month', 'လ — 1–12 နံပါတ် (သို့) မြန်မာလအမည် (ဥပမာ ဇွန်) *', '6'],
    ['region', 'တိုင်း/ပြည်နယ် *', 'ရန်ကုန်'],
    ['township', 'မြို့နယ် (မထည့်ပါက ဒေသတစ်ခုလုံး)', 'ဗဟန်း'],
    ['count', 'အကွက်အရေအတွက် (မထည့်ပါက ၁)', '1'],
    ['currency', 'ငွေကြေး (optional — MMK / USD / THB / SGD / EUR / JPY)', 'MMK'],
    ['amount_unit', 'ယူနစ် (optional — MMK: lakh(သိန်း)/kyat(ကျပ်) · အခြားငွေကြေး: kyat)', 'kyat'],
    ['amount', 'ငွေပမာဏ (optional — သိမ်းတန်ဖိုး။ MMK+သိန်း ဆိုလျှင် သိန်း × 100,000 = ကျပ်)', '50000000'],
  ];
  const buf = await xlsxBuffer({
    sheets: [
      { name: 'စာရင်းများ', rows: [example] },
      { name: 'လမ်းညွှန်', rows: guide, colWidths: [20, 56, 24] },
    ],
  });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="sales_stats_template.xlsx"');
  res.send(buf);
});

// ---------------- IMPORT PREVIEW (column mapping အတွက် headers + နမူနာ) ----------------
router.post('/import/preview', upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Excel/CSV ဖိုင် လိုအပ်ပါသည်' });
  let parsed;
  try {
    parsed = await readSheet(req.file.buffer);
  } catch (e) {
    return res.status(400).json({ error: 'ဖိုင် ဖတ်၍မရပါ — .xlsx / .csv သုံးပါ' });
  }
  const headers = (parsed.rows.length ? Object.keys(parsed.rows[0]) : parsed.headerRow.map(String)).filter((h) => !h.startsWith('__col'));
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('__col')));
  res.json({ headers, sample: parsed.rows.slice(0, 3).map(clean), totalRows: parsed.rows.length });
});

// ---------------- EXCEL/CSV BATCH IMPORT ----------------
router.post('/import', upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Excel/CSV ဖိုင် လိုအပ်ပါသည်' });
  // mapping — { AppField: 'ExcelColumn' } JSON (client မှ ပို့သည်) — မပါလျှင် နာမည်မျိုးစုံ auto-detect
  let mapping = null;
  try { mapping = req.body?.mapping ? JSON.parse(req.body.mapping) : null; } catch { mapping = null; }
  let rows;
  try {
    rows = (await readSheet(req.file.buffer)).rows;
  } catch (e) {
    return res.status(400).json({ error: 'ဖိုင် ဖတ်၍မရပါ — .xlsx / .csv သုံးပါ' });
  }
  // App field → Excel column ဖတ်ရန် — mapping ပါလျှင် မြေပုံဆွဲထားသော ကော်လံအတိုင်း၊ မပါလျှင် နာမည်မျိုးစုံ auto-detect
  const FIELDS = {
    year: ['year', 'ခုနှစ်'],
    month: ['month', 'လ'],
    region: ['region', 'တိုင်း', 'တိုင်းပြည်နယ်', 'ဒေသ'],
    township: ['township', 'မြို့နယ်'],
    count: ['count', 'အကွက်', 'အရေအတွက်', 'အကွက်အရေအတွက်'],
    currency: ['currency', 'ငွေကြေး'],
    amount_unit: ['amount_unit', 'ယူနစ်', 'ငွေကြေးယူနစ်'],
    amount: ['amount', 'ငွေပမာဏ', 'ပမာဏ'],
  };
  const pick = (f, r) => {
    if (mapping) {
      const col = mapping[f];
      const v = col && typeof r[col] !== 'function' ? r[col] : undefined;
      return v !== undefined && v !== null ? v : '';
    }
    for (const a of FIELDS[f]) {
      const v = r[a];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return '';
  };
  let created = 0;
  let updated = 0;
  const errors = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const rowNo = r.__excelRow || (i + 2);
    // mapping မပါပါက (auto-detect) — မြေပုံဆွဲမထားသော ကော်လံအသစ်များကို ဗလာတန်းအဖြစ် မှတ်သည်
    const pickables = mapping ? Object.keys(FIELDS) : [];
    const hasData = mapping
      ? pickables.some((f) => !isBlankCell(pick(f, r)))
      : Object.keys(r).some((k) => !isBlankCell(r[k]));
    if (!hasData) continue;
    const month = parseMonth(pick('month', r));
    const v = validate({
      year: pick('year', r),
      month: month || pick('month', r),
      region: pick('region', r),
      township: pick('township', r),
      count: pick('count', r),
      currency: pick('currency', r),
      amount_unit: pick('amount_unit', r),
      amount: pick('amount', r),
    });
    if (v.error) { errors.push({ row: rowNo, message: v.error }); continue; }
    try {
      const d = v.data;
      const row = await q1(
        `INSERT INTO sales_stats (year, month, region, township, count, amount, currency, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (year, month, region, township)
         DO UPDATE SET count = EXCLUDED.count, amount = EXCLUDED.amount, currency = EXCLUDED.currency, updated_at = now()
         RETURNING id, (xmax = 0) AS inserted`,
        [d.year, d.month, d.region, d.township, d.count, d.amount, d.currency, req.user.id]
      );
      if (row.inserted) created++; else updated++;
    } catch (e) {
      errors.push({ row: rowNo, message: e.message });
    }
  }
  await logActivity(req.user, 'import_sales_stats', 'sales_stats', null, { created, updated, errors: errors.length });
  res.json({ ok: true, created, updated, errors });
});

// တူညီသော (year, month, region, township) ထည့်လျှင် အဟောင်းကို မွမ်းမံသည် (upsert)
router.post('/', async (req, res) => {
  const v = validate(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.data;
  const row = await q1(
    `INSERT INTO sales_stats (year, month, region, township, count, amount, currency, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (year, month, region, township)
     DO UPDATE SET count = EXCLUDED.count, amount = EXCLUDED.amount, currency = EXCLUDED.currency, updated_at = now()
     RETURNING *`,
    [d.year, d.month, d.region, d.township, d.count, d.amount, d.currency, req.user.id]
  );
  await logActivity(req.user, 'create_sales_stat', 'sales_stats', row.id,
    { period: `${d.year}-${String(d.month).padStart(2, '0')}`, region: d.region, count: d.count });
  res.status(201).json({ item: row });
});

router.put('/:id', async (req, res) => {
  const v = validate(req.body || {});
  if (v.error) return res.status(400).json({ error: v.error });
  const d = v.data;
  let row;
  try {
    row = await q1(
      `UPDATE sales_stats SET year=$1, month=$2, region=$3, township=$4, count=$5, amount=$6, currency=$7, updated_at=now()
       WHERE id=$8 RETURNING *`,
      [d.year, d.month, d.region, d.township, d.count, d.amount, d.currency, parseInt(req.params.id, 10)]
    );
  } catch (e) {
    // တူညီသော (ခုနှစ်+လ+ဒေသ+မြို့နယ်) ရှိပြီးသား ဖြစ်နေလျှင်
    if (e.code === '23505') return res.status(400).json({ error: 'ဤ (ခုနှစ်+လ+ဒေသ+မြို့နယ်) အတွက် စာရင်း ရှိပြီးသားဖြစ်သည် — အဟောင်းကို ပြင်ပါ သို့မဟုတ် အခြားမြို့နယ် သုံးပါ' });
    throw e;
  }
  if (!row) return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' });
  await logActivity(req.user, 'update_sales_stat', 'sales_stats', row.id,
    { period: `${d.year}-${String(d.month).padStart(2, '0')}`, region: d.region, count: d.count });
  res.json({ item: row });
});

router.delete('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const old = await q1('SELECT * FROM sales_stats WHERE id = $1', [id]);
  if (!old) return res.status(404).json({ error: 'စာရင်း မတွေ့ပါ' });
  await q1('DELETE FROM sales_stats WHERE id = $1', [id]);
  await logActivity(req.user, 'delete_sales_stat', 'sales_stats', id,
    { period: `${old.year}-${String(old.month).padStart(2, '0')}`, region: old.region });
  res.json({ ok: true });
});

export default router;
