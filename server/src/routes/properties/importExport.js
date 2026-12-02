// 🧩 properties — IMPORT · EXPORT · TEMPLATE · PDF · EMAIL
// ⚠️ route order ကို မ ပြောင်းရ (`/:id` နှင့် `/:id/...` တိုက်မိမှု)
import { Router } from 'express';
import { query, q1 } from '../../db.js';
import { getSetting } from '../../lib/settings.js';
import { requirePerm } from '../../lib/permissions.js';
import { logActivity } from '../../lib/audit.js';
import { getCodePrefix, formatPropertyCode } from '../../lib/codegen.js';
import { safeUnlink, streamFileAndDelete } from '../../lib/tempArtifacts.js';
import { getSmtpConfig, sendMail, escapeHtml } from '../../lib/mail.js';
import { readSheet, isBlankCell, xlsxBuffer, xlsxFile, XLSX_MIME } from '../../lib/excel.js';
import { verifyUploadContent, verifyUploadSize } from '../../middleware/upload.js';
import { resolvePerSqft, perSqftOf } from '../../lib/importMoney.js';
import { parseAreaCell } from '../../lib/importAreaCell.js';
import { PER_SQFT_ALIASES, buildPropFilter, buildPropertiesPdf, findDuplicateProperty, fmtYmd, importPrice, mapPurpose, mapStatus, mapType, mapUnit, numOrNull, purposeLabel, upload } from './shared.js';
const router = Router();

// ဖိုင်တစ်ခု၏ headers + နမူနာ rows — client မှာ App field ↔ Excel column ရွေးရန်
router.post('/import/preview', requirePerm('properties.import'), upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'File is required' });
  let parsed;
  try {
    parsed = await readSheet(file.buffer);
  } catch (e) {
    return res.status(400).json({ error: 'File could not be read. Use .xlsx or .csv' });
  }
  // header မရှိသော ကော်လံများ (__colN) ကို mapping dropdown မှာ မပေါ်စေရန် ဖယ်ထုတ်သည်
  const headers = (parsed.rows.length ? Object.keys(parsed.rows[0]) : parsed.headerRow.map(String)).filter((h) => !h.startsWith('__col'));
  const clean = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('__col')));
  res.json({ headers, sample: parsed.rows.slice(0, 3).map(clean), totalRows: parsed.rows.length });
});


router.post('/import', requirePerm('properties.import'), upload.single('file'), verifyUploadSize, verifyUploadContent, async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'File is required' });
  // mapping — { AppField: 'ExcelColumn' } JSON (client မှ ပို့သည်) — မပါလျှင် နာမည်မျိုးစုံ auto-detect
  let mapping = null;
  try { mapping = req.body?.mapping ? JSON.parse(req.body.mapping) : null; } catch { mapping = null; }
  let rows = [];
  try {
    rows = (await readSheet(file.buffer)).rows;
  } catch (e) {
    return res.status(400).json({ error: 'File could not be read. Use .xlsx or .csv' });
  }
  const created = [];
  const errors = [];
  const duplicates = []; // ထပ်နေလို့ မတင်ခဲ့သော row များ (result summary တွင် သီးခြား ပြမည်)
  let autoTitleCount = 0; // ခေါင်းစဉ် ဗလာဖြစ်၍ အလိုအလျောက် ဖန်တီးပေးခဲ့သော အရေအတွက်
  let priceLakhRows = 0; // "ဈေးနှုန်း" ကော်လံကို သိန်းအဖြစ် ဖတ်ပြီး ကျပ် ပြောင်းခဲ့သော row အရေအတွက်
  const prefix = await getCodePrefix();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    // mapping ပါလျှင် — App field → Excel column အတိုင်း ဖတ်သည် (မြေပုံဆွဲမထားသော field → ဗလာ)
    // mapping မပါလျှင် — နာမည်မျိုးစုံ (အင်္ဂလိပ်/မြန်မာ) auto-detect
    const pick = (f, aliases) => {
      if (mapping) {
        const col = mapping[f];
        // function (ဥပမာ 'constructor' ကဲ့သို့) သို့မဟုတ် ရှိမရှိ စစ် — cell ဒေတာသာ လက်ခံမည်
        const v = col && typeof r[col] !== 'function' ? r[col] : undefined;
        return v !== undefined && v !== null ? v : '';
      }
      for (const a of aliases) {
        const v = r[a];
        if (v !== undefined && v !== null && v !== '') return v;
      }
      return '';
    };
    const pickNum = (f, aliases) => numOrNull(pick(f, aliases));
    // Date — Excel serial number / JS Date / string (YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY) → 'YYYY-MM-DD'
    const pickDate = (f, aliases) => {
      const v = pick(f, aliases);
      if (v === undefined || v === null || v === '') return null;
      if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
      if (typeof v === 'number' && isFinite(v) && v > 10000 && v < 60000) {
        // Excel serial date (epoch 1899-12-30) → UTC date parts (timezone မပြောင်းရန်)
        const d = new Date(Math.round((v - 25569) * 86400 * 1000));
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
      }
      const s = String(v).trim();
      let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
      if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
      m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
      if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      const d = new Date(s);
      return isNaN(d) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    // Defense-in-depth — readSheet မှာလည်း စစ်ထားပြီးဖြစ်သော်လည်း၊
    // ဒီနေရာတွင်လည်း (၁) ဗလာတန်း နှင့် (၂) header မရှိသော ကော်လံများ၌သာ
    // အကြောင်းအရာ ရှိသော တန်းများကို ကျော်မည်။
    const rowKeys = Object.keys(r); // __excelRow သည် non-enumerable ဖြစ်၍ Object.keys တွင် မပါ
    const hasData = rowKeys.some((k) => !isBlankCell(r[k]));
    if (!hasData) continue; // အကြောင်းအရာ လုံးဝမပါသော တန်း
    if (rowKeys.length > 0 && rowKeys.every((k) => k.startsWith('__col'))) continue; // header မရှိသော ကော်လံ၌သာ အကြောင်းအရာ ရှိသော တန်း
    // title ဗလာဖြစ်နေလျှင် — row ထဲမှ ရှိသော ဒေတာများမှ အလိုအလျောက် ဖန်တီးပေးသည်
    // (ဥပမာ: 'မြောက်ဒဂုံ 3.5 RC အရောင်း' = မြို့နယ် + အမျိုးအစား + ရည်ရွယ်ချက်)
    // ဒါကြောင့် ဒေတာရှိသော်လည်း ခေါင်းစဉ်မထည့်ထားသော စာရင်းများ import လုပ်နိုင်သည်။
    let title = pick('title', ['title', 'Title', 'ခေါင်းစဉ်']);
    const wasAutoTitled = !title;
    if (!title) {
      const rawType = pick('type', ['type', 'အမျိုးအစား']);
      const parts = [
        pick('township', ['township', 'မြို့နယ်']) || pick('region', ['region']),
        rawType,
        purposeLabel(pick('purpose', ['purpose', 'ရည်ရွယ်ချက်'])),
      ].filter(Boolean);
      title = parts.join(' ') || 'အိမ်ခြံမြေ';
    }
    // 🆕 project_status mapping — မြန်မာ/အင်္ဂလိပ် စာလုံးများကို canonical value သို့ ပြောင်း (မသိပါက '' ထား)
    const mapProjectStatus = (v) => {
      const s = String(v || '').trim().toLowerCase();
      if (!s) return '';
      if (['pre_sale', 'pre-sale', 'presale', 'ကြိုတင်အရောင်း'].includes(s)) return 'pre_sale';
      if (['under_construction', 'under construction', 'constructing', 'တည်ဆောက်နေဆဲ'].includes(s)) return 'under_construction';
      if (['completed', 'done', 'finished', 'ပြီးစီးပြီး'].includes(s)) return 'completed';
      return '';
    };
    const currency = (String(pick('currency', ['currency', 'ငွေကြေး']) || 'MMK').toUpperCase()) || 'MMK';
    // ကြေးနှုန်း · ဧရိယာ · ယူနစ် — 1 စတုရန်းပေ ဈေး auto တွက်ရန် အရင် ဆွဲထုတ်သည်
    // 🆕 "ဈေးနှုန်း" ကော်လံသည် သိန်းဖြင့် ရေးထားလျှင် (MMK · 1 သိန်းအောက်) — မှတ်မိပြီး
    // ကျပ် (×100,000) ပြောင်းသည် ⇒ 1sqft ဈေး မှန်ကန်စွာ တွက်နိုင်သည် (lib/importMoney.js)
    const priceRes = importPrice(pick, currency);
    const price = priceRes.price;
    if (priceRes.lakhDetected) priceLakhRows++;
    // 📐 ဧရိယာ — ကော်လံထဲမှာ export စာသား ("40×60 ပေ" · "2,400 စတုရန်းပေ") ပါလျှင်
    // တန်ဖိုး+ယူနစ်+အလျားအနံ အဖြစ် ခွဲထုတ်သည် (ယခင် — "40×60 ပေ" ကို parseFloat
    // လုပ်သည့်အစား 40 ဟု အလိုအလျောက်ယူသွားသဖြင့် ဧရိယာ မှားစားမှု ဖြစ်နိုင်သည်)
    const rawAreaCell = pick('area_value', ['area_value', 'ဧရိယာ']);
    const parsedArea = parseAreaCell(rawAreaCell, mapUnit);
    const areaValue = parsedArea ? parsedArea.value : null;
    // ယူနစ်ကို canonical (acres/sqft/sqm/perches) သို့ ပြောင်း — Excel တွင် 'စတုရန်းပေ' ရေးထားလည် ကိုက်သည်
    // (သီးသန့် 'area_unit' ကော်လံရှိလျှင် အဲဒါက ဦးစွာ — မရှိမှ ဧရိယာစာသားထဲမှ ယူနစ်ကို ယူသည်)
    const areaUnit = mapUnit(pick('area_unit', ['area_unit', 'ယူနစ်'])) || parsedArea?.unit || 'acres';
    const dimLength = pickNum('dim_length', ['dim_length']) ?? parsedArea?.dim_length ?? null;
    const dimWidth = pickNum('dim_width', ['dim_width']) ?? parsedArea?.dim_width ?? null;
    // 🆕 Excel တွင် 1sqft ဈေး ကော်လံ မပါ/ဗလာဖြစ်လျှင် ဈေး ÷ ဧရိယာ ဖြင့် အလိုအလျောက် တွက်သည်
    // (ယခင် — import လုပ်ပြီးလျှင် ဤအကွက် ဗလာကျန်ခဲ့သဖြင့် ဖောင်တွင် ယူနစ်/ဈေး ပြန်ရွေးမှ ပေါ်လာသည်)
    // ကော်လံ ပါလျှင် — ကျပ်/သိန်း ကွာဟမှုကို resolvePerSqft က ဖြေရှင်းသည် (0.94 သိန်း → 94,000 ကျပ်)
    const pricePerSqft = resolvePerSqft({
      explicit: pick('price_per_sqft', PER_SQFT_ALIASES),
      computed: perSqftOf(price, areaValue, areaUnit, mapUnit),
      currency,
    });
    const body = {
      title,
      code: pick('code', ['code', 'ကုဒ်']),
      type: mapType(pick('type', ['type', 'အမျိုးအစား']) || 'land'),
      status: mapStatus(pick('status', ['status', 'အခြေအနေ']) || 'available'),
      purpose: mapPurpose(pick('purpose', ['purpose', 'ရည်ရွယ်ချက်']) || 'sale'),
      price,
      rent_price: pickNum('rent_price', ['rent_price', 'ငှားဈေး']),
      currency,
      area_value: areaValue,
      area_unit: areaUnit,
      description: pick('description', ['description', 'ဖော်ပြချက်']),
      address: pick('address', ['address', 'လိပ်စာ']),
      township: pick('township', ['township', 'မြို့နယ်']),
      region: pick('region', ['region']),
      bedrooms: pickNum('bedrooms', ['bedrooms']),
      bathrooms: pickNum('bathrooms', ['bathrooms']),
      floors: pickNum('floors', ['floors']),
      facing: pick('facing', ['facing']),
      owner_name: pick('owner_name', ['owner_name', 'ပိုင်ရှင်အမည်']),
      owner_phone: pick('owner_phone', ['owner_phone', 'ပိုင်ရှင်ဖုန်း']),
      agent_name: pick('agent_name', ['agent_name', 'အကျိုးဆောင်အမည်']),
      agent_phone: pick('agent_phone', ['agent_phone', 'အကျိုးဆောင်ဖုန်း']),
      // ဒုတိယ ဆက်သွယ်ရန် နံပါတ် — Excel/CSV import တွင်လည်း ပါစေ (Social Post Import နည်းတူ)
      agent_phone2: pick('agent_phone2', ['agent_phone2', 'အကျိုးဆောင်ဖုန်း ၂', 'အကျိုးဆောင်ဖုန်း၂', 'ဖုန်း ၂']),
      building_name: pick('building_name', ['building_name', 'အဆောက်အဦးအမည်']),
      ward_village: pick('ward_village', ['ward_village', 'ရပ်ကွက်/ကျေးရွာ']),
      street: pick('street', ['street', 'လမ်း']),
      lot_no: pick('lot_no', ['lot_no', 'အကွက်အမှတ်']),
      parcel_no: pick('parcel_no', ['parcel_no', 'မြေကွက်အမှတ်']),
      land_type: pick('land_type', ['land_type', 'မြေအမျိုးအစား']),
      doc_type: pick('doc_type', ['doc_type', 'စာရွက်စာတမ်းအမျိုးအစား']),
      owner_status: pick('owner_status', ['owner_status']),
      dim_length: dimLength,
      dim_width: dimWidth,
      frontage_ft: pickNum('frontage_ft', ['frontage_ft']),
      price_per_sqft: pricePerSqft,
      latitude: pickNum('latitude', ['latitude']),
      longitude: pickNum('longitude', ['longitude']),
      tags: String(pick('tags', ['tags']) || '').split(',').map((s) => s.trim()).filter(Boolean),
      entry_date: pickDate('entry_date', ['entry_date', 'entry date', 'Data သွင်းသည့်နေ့', 'နေ့']),
      // 🆕 New Projects — pre_sale / under_construction / completed (မြန်မာလိုလား လင့်ခ် စစ်သည်)
      project_status: mapProjectStatus(pick('project_status', ['project_status', 'Project အခြေအနေ'])),
      payment_plan: pick('payment_plan', ['payment_plan', 'အရစ်ကျ စနစ်', 'အရစ်ကျ']),
    };
    // နေရာတူ စာရင်း ရှိပြီးသားလား — တိုင်း/မြို့နယ်/ရပ်ကွက်/lot_no/ဧရိယာ/လိပ်စာဖြင့် စစ်ပြီး ထပ်နေသော row ကို ကျော်သည်
    const dupRow = await findDuplicateProperty(body);
    if (dupRow) {
      // ⏭️ Duplicate — error မဟုတ် (ဒေတာ အဆင်ပြေသည် — ရှိပြီးသား ဖြစ်နေသည်) — summary တွင် သီးခြား ရေတွက်ပြမည်
      duplicates.push({ row: r.__excelRow ?? i + 2, code: dupRow.code || `#${dupRow.id}`, title: dupRow.title || '' });
      continue;
    }
    // 🔑 Code တူညီပြီးသားလား — code သည် UNIQUE constraint ရှိသဖြင့် အရင်စစ် (duplicate အဖြစ် သတ်မှတ် — error မဖြစ်စေ)
    if (body.code) {
      const codeDup = await q1('SELECT id, code, title FROM properties WHERE LOWER(BTRIM(code)) = LOWER(BTRIM($1))', [body.code]);
      if (codeDup) {
        duplicates.push({ row: r.__excelRow ?? i + 2, code: codeDup.code || `#${codeDup.id}`, title: codeDup.title || '' });
        continue;
      }
    }
    try {
      const ins = await q1(
        `INSERT INTO properties (code, title, type, status, purpose, price, rent_price, currency, area_value, area_unit,
          description, address, township, region, bedrooms, bathrooms, floors, facing, owner_name, owner_phone,
          agent_name, agent_phone, building_name, ward_village, lot_no, parcel_no, land_type, doc_type, owner_status,
          dim_length, dim_width, frontage_ft, price_per_sqft, latitude, longitude,      tags, entry_date, project_status, payment_plan, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40) RETURNING id, code, title, entry_date`,
        [body.code || null, title, body.type, body.status, body.purpose, body.price, body.rent_price, body.currency,
         body.area_value, body.area_unit, body.description, body.address, body.township, body.region,
         body.bedrooms, body.bathrooms, body.floors, body.facing, body.owner_name, body.owner_phone,
         body.agent_name, body.agent_phone,
         body.building_name, body.ward_village, body.lot_no, body.parcel_no, body.land_type, body.doc_type, body.owner_status,
         body.dim_length, body.dim_width, body.frontage_ft, body.price_per_sqft,
         body.latitude, body.longitude, body.tags, body.entry_date, body.project_status, body.payment_plan, req.user.id]
      );
      // Data သွင်းသည့်နေ့ ထည့်လိုက်လျှင် — Last Update ကို ထိုနေ့မှ စတွက်ရန် (form နှင့် တူညီ)
      if (ins.entry_date) {
        // entry_date သည် ယနေ့/အနာဂတ် (မြန်မာစံတော်ချိန်) ဖြစ်လျှင် updated_at = now() — အခုမှ ထည့်လိုက်သော စာရင်း
        // ကို "နာရီအနည်းငယ်ခန့်က" ဟု မပြစေရန် · အတိတ်ရက်ဖြစ်မှသာ ထိုနေ့ သန်းခေါင်ယံမှ စတွက်ရန် (နောက်ကြောင်းပြန် data သွင်းရန်)
        const upd = await q1(
          `UPDATE properties SET updated_at =
             CASE WHEN $1::date < (now() AT TIME ZONE 'Asia/Yangon')::date
                  THEN $1::date AT TIME ZONE 'Asia/Yangon'
                  ELSE now() END
           WHERE id = $2 RETURNING updated_at`,
          [ins.entry_date, ins.id]
        );
        if (upd) ins.updated_at = upd.updated_at;
      }
      // လမ်း — INSERT ပြီးနောက် သီးခြား UPDATE (param နံပါတ်များ မရွေ့စေရန်)
      if (body.street) {
        await q1('UPDATE properties SET street = $1 WHERE id = $2', [body.street, ins.id]);
      }
      if (!ins.code) {
        const code = formatPropertyCode(prefix, ins.id);
        await q1('UPDATE properties SET code=$1 WHERE id=$2', [code, ins.id]);
        ins.code = code;
      }
      created.push(ins);
      if (wasAutoTitled) autoTitleCount++; // အောင်မြင်စွာ ထည့်ပြီးမှသာ အရေအတွက် မြှင့်သည်
    } catch (e) {
      errors.push({ row: r.__excelRow ?? i + 2, message: e.message });
    }
  }
  await logActivity(req.user, 'import_properties', 'property', null, { created: created.length, duplicates: duplicates.length, errors: errors.length, autoTitled: autoTitleCount });
  res.json({ ok: true, created: created.length, duplicates, duplicatesCount: duplicates.length, errors, autoTitled: autoTitleCount, priceLakhRows });
});


router.get('/export', requirePerm('properties.export'), async (req, res) => {
  const { where, params, sortCol, dirSql } = buildPropFilter(req.query);
  const rows = await query(
    `SELECT * FROM properties p WHERE ${where.join(' AND ')} ORDER BY p.${sortCol} ${dirSql}`,
    params
  );
  const data = rows.rows.map((r) => ({
    code: r.code, title: r.title, type: r.type, status: r.status, purpose: r.purpose,
    price: r.price,
    // သိန်းကော်လံကို ပြန်တင်သွင်းရာတွင် ဒေတာမပျက်စေရန် — MMK ဖြစ်ပြီး သိန်းလုံးတန်ဖိုး (100,000 ၏ အဆ) ဖြစ်မှသာ ထည့်သည်
    price_lakh: r.currency === 'MMK' && r.price != null && Number(r.price) % 100000 === 0 ? Number(r.price) / 100000 : '',
    rent_price: r.rent_price, currency: r.currency,
    area_value: r.area_value, area_unit: r.area_unit, polygon_area_acres: r.polygon_area_acres,
    township: r.township, region: r.region, address: r.address, bedrooms: r.bedrooms,
    bathrooms: r.bathrooms, floors: r.floors,    facing: r.facing, owner_name: r.owner_name,
    owner_phone: r.owner_phone, agent_name: r.agent_name, agent_phone: r.agent_phone,
    agent_phone2: r.agent_phone2,
    building_name: r.building_name, ward_village: r.ward_village, street: r.street,
    lot_no: r.lot_no, parcel_no: r.parcel_no, land_type: r.land_type, doc_type: r.doc_type,
    owner_status: r.owner_status, dim_length: r.dim_length, dim_width: r.dim_width,
    frontage_ft: r.frontage_ft, price_per_sqft: r.price_per_sqft,
    latitude: r.latitude, longitude: r.longitude,
    description: r.description, tags: (r.tags || []).join(', '), entry_date: r.entry_date ? fmtYmd(r.entry_date) : '',
    created_at: r.created_at ? fmtYmd(r.created_at) : '', updated_at: r.updated_at ? fmtYmd(r.updated_at) : '',
  }));

  // disk ပေါ် ရေးပြီး stream ပို့သည် — xlsx buffer ကို RAM ထဲ မစု (ပို့ပြီးချင်း ဖျက်သည်)
  const xlsxPath = await xlsxFile({ sheets: [{ name: 'Properties', rows: data }] });
  await streamFileAndDelete(res, xlsxPath, { filename: `properties_export_${Date.now()}.xlsx`, contentType: XLSX_MIME });
});


router.get('/template', requirePerm('properties.import'), async (req, res) => {
  const example = {
    code: 'PR-0001', title: 'ဥပမာ အိမ်', type: 'house', status: 'available', purpose: 'sale',
    price: 500000000, price_lakh: 5000, rent_price: '', currency: 'MMK', area_value: 0.5, area_unit: 'acres',
    township: 'ဗိုလ်တထောင်', region: 'ရန်ကုန်', address: 'လိပ်စာ', bedrooms: 3, bathrooms: 2,
    floors: 2, facing: 'တောင်', owner_name: 'ဦးမောင်မောင်', owner_phone: '09123456789',
    agent_name: 'ဦးကျော်ကျော် (အကျိုးဆောင်)', agent_phone: '09222223333', agent_phone2: '',
    building_name: 'ဥပမာ အဆောက်အဦးအမည်', ward_village: 'ဥပမာ ရပ်ကွက်', street: 'ကျန်စစ်သားလမ်း', lot_no: 'Lot 45',
    parcel_no: 'မြေကွက် 12', land_type: 'မြို့မြေ', doc_type: 'ဂရမ်', owner_status: 'alive',
    dim_length: 40, dim_width: 60, frontage_ft: 40, price_per_sqft: 250000,
    latitude: 16.77, longitude: 96.16, tags: 'ထောင့်ကွက်, ကားပါကင်', description: 'ဖော်ပြချက်',
    entry_date: '2026-08-07',
  };
  // second sheet: field guide (အင်္ဂလိပ် column name + မြန်မာ အဓိပ္ပါယ်)
  const guide = [
    ['ကော်လံအမည် (Column)', 'အဓိပ္ပါယ်', 'ဥပမာ'],
    ['title', 'ခေါင်းစဉ် (မဖြစ်မနေ)', 'ဥပမာ အိမ်'],
    ['code', 'ကုဒ် (မထည့်ပါက အလိုအလျောက်)', 'PR-0001'],
    ['type', 'အမျိုးအစား: house / land / condo / farm / shop / office', 'house'],
    ['status', 'အခြေအနေ: available / sold / rented / withdrawn', 'available'],
    ['purpose', 'ရည်ရွယ်ချက်: sale / rent / both', 'sale'],
    ['price', 'ဈေးနှုန်း (ကျပ်) — သိန်းဖြင့် ရေးထားလျှင် (1 သိန်း = 100,000 အောက်) အလိုအလျောက် ×100,000 ပြောင်းပေးသည်', '500000000'],
    ['price_lakh', 'ဈေးနှုန်း (သိန်း) — ဤကော်လံဖြည့်ပါက price ကို မဖြည့်ပါနှင့်။ သိန်း 1500 = ကျပ် 150,000,000', '5000'],
    ['rent_price', 'ငှားဈေး', '1500000'],
    ['currency', 'ငွေကြေး: MMK / USD / THB / SGD', 'MMK'],
    ['area_value', 'ဧရိယာ ပမာဏ', '0.5'],
    ['area_unit', 'ယူနစ်: acres / sqft / sqm / perches (ဧက / စတုရန်းပေ / စတုရန်းမီတာ — မြန်မာလိုလည် ရသည်)', 'acres'],
    ['township', 'မြို့နယ်', 'ဗိုလ်တထောင်'],
    ['region', 'တိုင်း/ပြည်နယ်', 'ရန်ကုန်'],
    ['address', 'လိပ်စာ', 'လိပ်စာ'],
    ['bedrooms', 'အိပ်ခန်း', '3'],
    ['bathrooms', 'ရေချိုးခန်း', '2'],
    ['floors', 'အထပ်', '2'],
    ['facing', 'မျက်နှာမူ', 'တောင်'],
    ['owner_name', 'ပိုင်ရှင်အမည်', 'ဦးမောင်မောင်'],
    ['owner_phone', 'ပိုင်ရှင်ဖုန်း', '09123456789'],
    ['agent_name', 'အကျိုးဆောင် အမည်', 'ဦးကျော်ကျော်'],
    ['agent_phone', 'အကျိုးဆောင် ဖုန်း', '09222223333'],
    ['building_name', 'အဆောက်အဦး/အိမ်/ကွင်းအမည်', 'ဥပမာ အဆောက်အဦးအမည်'],
    ['ward_village', 'ရပ်ကွက်/ကျေးရွာ', 'ဥပမာ ရပ်ကွက်'],
    ['street', 'လမ်း (Online ကြော်ငြာများ နှိုင်းယှဉ်ရန်)', 'ကျန်စစ်သားလမ်း'],
    ['lot_no', 'အိမ်/ကွင်း/အကွက်အမှတ်', 'Lot 45'],
    ['parcel_no', 'ဦးပိုင်/မြေကွက်အမှတ်', 'မြေကွက် 12'],
    ['land_type', 'မြေအမျိုးအစား', 'မြို့မြေ'],
    ['doc_type', 'စာရွက်စာတမ်းအမျိုးအစား', 'ဂရမ်'],
    ['owner_status', 'ပိုင်ရှင်: alive / deceased', 'alive'],
    ['dim_length', 'အလျား (ပေ)', '40'],
    ['dim_width', 'အနံ (ပေ)', '60'],
    ['frontage_ft', 'မျက်နှာစာ ပေအကျယ်', '40'],
    ['price_per_sqft', '1 sqft ဈေးနှုန်း (ကျပ် · သိန်းဖြင့်လည် ရသည် — ဈေး ÷ ဧရိယာ နှင့် နှိုင်းယှဉ်ပြီး ဆုံးဖြတ်သည်) — မထည့်ပါက ဈေးနှုန်း ÷ ဧရိယာဖြင့် အလိုအလျောက် တွက်ပေးသည်', '250000'],
    ['latitude', 'လတ္တီကျု', '16.77'],
    ['longitude', 'လောင်ဂျီကျု', '96.16'],
    ['tags', 'Tags (ကော်မာ ခြား)', 'ထောင့်ကွက်, ကားပါကင်'],
    ['description', 'ဖော်ပြချက်', 'ဖော်ပြချက်'],
    ['entry_date', 'Data သွင်းသည့်နေ့ (YYYY-MM-DD) — Last Update တွက်ချက်ရာတွင် အသုံးပြုမည်။ မထည့်ပါက ယနေ့နေ့စွဲဖြင့် သတ်မှတ်သည်', '2026-08-07'],
  ];
  const buf = await xlsxBuffer({
    sheets: [
      { name: 'Template', rows: [example] },
      { name: 'လမ်းညွှန်', rows: guide, colWidths: [24, 46, 30] },
    ],
  });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="import_template.xlsx"');
  res.send(buf);
});


// ---------------- EXPORT PDF ----------------
router.get('/export/pdf', requirePerm('properties.export'), async (req, res) => {
  const { path: pdfPath } = await buildPropertiesPdf(req.query, req.user);
  // disk မှ stream ပို့ပြီး ပို့ပြီးချင်း ဖျက်သည် (client ကြားဖြတ်ရပ်လည်း ဖျက်သည်)
  await streamFileAndDelete(res, pdfPath, { filename: `properties_${Date.now()}.pdf`, contentType: 'application/pdf' });
});


// ---------------- EXPORT EMAIL (Properties PDF → email) ----------------
router.post('/email', requirePerm('properties.export'), async (req, res) => {
  const { recipient, to: toParam, ...filters } = req.body || {};
  const cfg = await getSmtpConfig();
  if (!cfg) return res.status(400).json({ error: 'SMTP မဖွင့်ရသေးပါ — Administration → ဆက်တင်မှ အီးမေးလ် ဖွင့်ပါ' });
  const to = String(recipient || toParam || '').trim() || cfg.auth.user;
  if (!to) return res.status(400).json({ error: 'လက်ခံမည့် email ထည့်ပါ' });

  const { path: pdfPath, rows } = await buildPropertiesPdf(filters, req.user);
  const company = (await getSetting('company_name')) || 'အိမ်ခြံမြေစနစ်';
  try {
    await sendMail(cfg, {
      to,
      subject: `🏠 အိမ်ခြံမြေ အစီရင်ခံစာ — ${company} (${rows.rows.length} ခု)`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
        <div style="background:#14532d;color:#fff;padding:16px 22px"><b>🏠 ${escapeHtml(company)} — အိမ်ခြံမြေ အစီရင်ခံစာ</b></div>
        <div style="padding:20px">
          <p style="margin-top:0">အိမ်ခြံမြေ စုစုပေါင်း: <b>${rows.rows.length} ခု</b> · အသေးစိတ် အစီရင်ခံစာကို PDF ဖိုင်တွဲ (attachment) တွင် ပူးတွဲထားပါသည်။</p>
          <p>စာရင်းဝင်အားလုံး — ရွေးထားသော ကော်လံများဖြင့် (မူလ — ကုဒ်၊ ခေါင်းစဉ်၊ အမျိုးအစား၊ အခြေအနေ၊ မြို့နယ်၊ ဧရိယာ၊ ဈေးနှုန်း၊ အကျိုးဆောင်၊ Data သွင်းနေ့၊ Last Update)။</p>
        </div>
        <div style="background:#f8fafc;padding:10px 22px;color:#64748b;font-size:12px">${escapeHtml(req.user.full_name || req.user.username)} မှ ${new Date().toLocaleString()} တွင် ပို့လိုက်ပါသည်။</div>
      </div>`,
      // content (buffer) မဟုတ်တော့ဘဲ path — nodemailer က disk မှ တိုက်ရိုက် stream ဖတ်သည်
      attachments: [{ filename: `properties_${Date.now()}.pdf`, path: pdfPath }],
    });
    res.json({ ok: true, message: `အိမ်ခြံမြေ အစီရင်ခံစာ PDF ကို ${to} သို့ ပို့ပြီးပါပြီ` });
  } catch (e) {
    res.status(400).json({ error: `Email ပို့၍မရပါ: ${e.message}` });
  } finally {
    safeUnlink(pdfPath); // ပို့ပြီး/ကျပြီးချင်း temp PDF ကို ဖျက်သည်
  }
});


export default router;
