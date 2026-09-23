// ============================================================
//  Data i18n — content ဘာသာပြန် (မြန်မာ မထိဘဲ English/中文 သိမ်း)
// ------------------------------------------------------------
//  မူ (အရေးကြီး):
//   · ဇယား၏ မူရင်း ကော်လံများ (title/description/…) သည် **မြန်မာ မူရင်း** — ဘယ်တော့မှ
//     မပြောင်းလဲပါ။ English/中文 ဘာသာပြန်များကို `i18n` JSONB ကော်လံထဲ သီးသန့် သိမ်းသည်။
//       i18n = { "en": { "title": "…" }, "zh": { "title": "…" } }
//   · ထို့ကြောင့် English ဘာသာပြန် ဖြည့်လိုက်ခြင်းက မြန်မာစာ (သို့) မြန်မာ UI ကို လုံးဝ
//     မထိခိုက်ပါ — ဘာသာပြန် မဖြည့်ထားသော အကွက်များတွင် မြန်မာ မူရင်း ပြန်ပြသည် (ဗလာ မဖြစ်)။
//   · fallback အစီအစဉ်: တောင်းသည့် ဘာသာ → en → မြန်မာမူရင်း
//     (中文 ဘာသာပြန် မရှိသေးလျှင် English ပြသည် — မြန်မာစာ ပြန်မပြခြင်းဖြင့် ဘာသာလွဲမှု ရှောင်)
// ============================================================

/** မူရင်း ဘာသာစကား (ဇယား၏ ကော်လံများထဲ ရှိပြီးသား) */
export const BASE_LANG = 'my';
/** i18n JSONB ထဲ သိမ်းခွင့်ပြုထားသော ဘာသာစကားများ */
export const CONTENT_LANGS = ['en', 'zh'];
export const ALL_LANGS = [BASE_LANG, ...CONTENT_LANGS];

/** ဇယား တစ်ခုစီမှာ ဘာသာပြန်လို့ရသည့် အကွက်များ (ကျန် အကွက်များ — code/price/ပုံ — မပြန်ပါ) */
export const TRANSLATABLE = {
  properties: ['title', 'description', 'address', 'township', 'region', 'ward_village', 'project_status', 'building_name'],
  knowledge: ['title', 'body', 'category'],
  announcements: ['title', 'message'],
  testimonials: ['name', 'role', 'content'],
  chatbot_faqs: ['question', 'answer'],
  plans: ['label', 'description'],
  settings: ['value'],
  // 🌐 နေရာနာမည် — တိုင်း/မြို့မယ်/ရပ်ကွက် (migration 023)။ ဒေတာတန်ဖိုးများ (region ￫ township ￫ ward
  // ကော်လံများ) က မြန်မာမူရင်း — ဘာသာပြန်များကသာ i18n JSONB ထဲ ရောက်သည်
  locations: ['region', 'township', 'ward'],
};

/**
 * ဘာသာပြန် **မလို**သော settings keys — တန်ဖိုးသည် "ပြသရန် စာသား" မဟုတ်ဘဲ **ဒေတာ key** ဖြစ်သည်။
 *
 * `dropdown_options` — value သည် JSON ဖြစ်ပြီး ထဲက တန်ဖိုးများ (`လယ်မြေ` · `ထောင့်ကွက်` · `ဂရမ်` …) သည်
 * `properties.land_type` / `features` / `doc_types` ကဲ့သို့ **ကော်လံများထဲ တိုက်ရိုက် သိမ်းသည့်
 * မြန်မာမူရင်း key** များ။ ၎င်းတို့ကို i18n ဖြင့် ပြောင်းလိုက်လျှင် — `/api/settings` တွင် `?lang=` ပါသဖြင့်
 * English mode က တန်ဖိုးများကို အင်္ဂလိပ်လို ရမည် ⇒ admin က သိမ်းလျှင် **အင်္ဂလိပ်စာ ဒေတာ** ထဲ ရောက်ပြီး
 * မြန်မာ website တွင် အင်္ဂလိပ် ပေါ်မည် (labelLookup လည်း မကိုက်တော့)။
 * ပြသရန် ဘာသာပြန်မှုကို client (`Labels.jsx` · `labelMap`) က ကိုင်ပြီးသား — ထို့ကြောင့် ဤ key သည်
 * "ဘာသာပြန် လွတ်" မဟုတ်ပါ (audit မှ ချန် — `scripts/i18n-data-audit.mjs`)။
 * label/value ခွဲခြင်း (ဒီဇိုင်း ပြောင်းလဲမှု) လုပ်မှသာ ဘာသာပြန်၍ ရမည်။
 */
export const CANONICAL_SETTINGS = new Set(['dropdown_options']);

/** value တစ်ခုစီ၏ အများဆုံး အလျား (XSS/DB ဖောင်းပွမှု ကာကွယ်ရန်) */
const MAX_VALUE = 8000;

/**
 * တောင်းဆိုမှုမှ ဘာသာစကား — **?lang= သာ** (မပါလျှင် မြန်မာမူရင်း)။
 * ⚠️ Accept-Language ကို မသုံးပါ — website ၏ ဘာသာစကားက localStorage (site_lang) က
 * ဆုံးဖြတ်သည်။ Browser ၏ Accept-Language (chrome=en-US) ကို လိုက်လျှင် မြန်မာ
 * website ကြည့်နေသူပါ English data ရမည် — site setting နှင့် data ဘာသာ ကွဲသွားသည်။
 * ။ client ၏ api.js က မြန်မာ မဟုတ်လျှင် ?lang= ကို အမြဲ ထည့်ပေးသည်။
 */
export function normalizeLang(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return BASE_LANG;
  const short = s.split(/[-_,;]/)[0];
  return ALL_LANGS.includes(short) ? short : BASE_LANG;
}

export function langOf(req) {
  if (req?.query?.lang !== undefined) return normalizeLang(req.query.lang);
  return BASE_LANG;
}

/**
 * လက်ခံရရှိသည့် i18n payload ကို လုံခြုံသော shape သို့ ပြောင်းသည် (DB မထိ · pure).
 *  · မသိသော ဘာသာစကား/အကွက် အားလုံး ဖျောက်သည် (mass-assignment ကာကွယ်ရန်)
 *  · တန်ဖိုး ဗလာ/ကွက်လပ် → ထို ဘာသာပြန် မရှိဟု ယူသည် (entry မထည့် — fallback ပြန်လုပ်မည်)
 *  · object မဟုတ်လျှင် {} (ဘာသာပြန် မရှိ) — request ကို မချိုးပါ
 */
export function sanitizeI18n(input, fields) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const allowed = new Set(fields || []);
  const out = {};
  for (const lang of CONTENT_LANGS) {
    const block = input[lang];
    if (!block || typeof block !== 'object' || Array.isArray(block)) continue;
    const translated = {};
    for (const [key, raw] of Object.entries(block)) {
      if (!allowed.has(key)) continue;
      if (raw === null || raw === undefined) continue;
      const v = String(raw).trim();
      if (!v) continue;
      translated[key] = v.slice(0, MAX_VALUE);
    }
    if (Object.keys(translated).length) out[lang] = translated;
  }
  return out;
}

/**
 * request body မှ လာသော i18n တန်ဖိုးကို စစ်သည် — DB တွင် သိမ်းရန် JSON string ပြန်ပေးသည်။
 *  · undefined → { ok:false } (ဘာသာပြန် မထိ — အဟောင်း အတိုင်း ကျန်သည်)
 *  · မမှန်သော shape (array/string မဖြစ်နိုင်/null) → { ok:false } (ဘာသာပြန် ဖျက်မပစ်ရ)
 *  · မှန်လျှင် sanitize လုပ်ပြီး သိမ်း — မသိသော ဘာသာ/အကွက် အားလုံး ကျ
 */
export function normalizeI18nInput(raw, table) {
  if (raw === undefined) return { ok: false };
  let v = raw;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return { ok: false }; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return { ok: false };
  return { ok: true, value: JSON.stringify(sanitizeI18n(v, TRANSLATABLE[table] || [])) };
}

/**
 * FIELDS-loop UPDATE pattern (knowledge/announcements/chatbot_faqs/testimonials) —
 * `sets`/`params` ထဲ i18n ကော်လံကို ထည့်ရန် (တူညီသော SQL ကို ထပ်မရေးစေရ).
 * i18n မပါလာလျှင် တစ်ခုမှ မထည့်ပါ (ဘာသာပြန် အဟောင်း အတိုင်း ကျန်သည်)။
 */
export function pushI18nUpdate(sets, params, raw, table) {
  const n = normalizeI18nInput(raw, table);
  if (!n.ok) return false;
  params.push(n.value);
  sets.push(`i18n = $${params.length}::jsonb`);
  return true;
}

/** ဘာသာပြန် ပြည့်နေသလား (admin UI တွင် "ဘာသာပြန် မပြည့်သေး" ပြရန်) */
export function translationState(row, fields) {
  const i18n = (row && typeof row.i18n === 'object' && row.i18n) || {};
  const missing = {};
  for (const lang of CONTENT_LANGS) {
    const block = i18n[lang] || {};
    missing[lang] = fields.filter((f) => {
      const base = row?.[f];
      if (base === null || base === undefined || String(base).trim() === '') return false; // base ဗလာ → ဘာသာပြန် မလိုပါ
      return !block[f];
    });
  }
  return missing;
}

/**
 * ဘာသာစကား အစဉ်လိုက် block များကို **အကွက် တစ်ခုချင်းစီ** အလိုက် ပေါင်းသည်။
 * ဥပမာ zh အတွက် ['en','zh'] → en ရှိသော အကွက်များ ရပြီး zh က ထပ်လွှမ်းသည်။
 * ⚠️ block တစ်ခုလုံးကို ရွေးခြင်း (pick-first) သည် မှားသည် — 中文 ဘာသာပြန် တစ်ပိုင်းတစ်စ
 * ရှိလျှင် ကျန် အကွက်များ မြန်မာစာ ဖြစ်နေမည် (ဘာသာလွဲမှု ဖြစ်သည်)။
 */
function mergeTranslations(i18n, fallbackLangs) {
  if (!i18n || typeof i18n !== 'object') return null;
  let merged = null;
  for (const l of fallbackLangs) {
    const block = i18n[l];
    if (block && typeof block === 'object' && !Array.isArray(block)) {
      merged = { ...(merged || {}), ...block };
    }
  }
  return merged;
}

/**
 * row တစ်ခုကို ဘာသာစကား အလိုက် ပြန်သည် — **မူရင်း row ကို မထိပါ** (copy အသစ် ပြန်).
 *  · lang === 'my' → row အတိုင်း (copy)
 *  · `i18n` ကော်လံကို response ထဲ ထည့်မထား (admin path က raw row ကို သီးခြား ရယူသည်)
 */
export function localizeRow(row, lang, table) {
  if (!row || typeof row !== 'object') return row;
  const out = { ...row };
  const fields = TRANSLATABLE[table] || [];
  const target = normalizeLang(lang);
  if (target !== BASE_LANG && fields.length) {
    // en ကို အရင် ထားပြီး zh က လွှမ်းသည် — အကွက် တစ်ခုချင်းစီ အလိုက် fallback
    const order = target === 'zh' ? ['en', 'zh'] : ['en'];
    const block = mergeTranslations(row.i18n, order);
    if (block) {
      for (const f of fields) {
        const v = block[f];
        if (v !== undefined && v !== null && String(v).trim() !== '') out[f] = v;
      }
    }
  }
  delete out.i18n;
  return out;
}

export function localizeRows(rows, lang, table) {
  if (!Array.isArray(rows)) return rows;
  return rows.map((r) => localizeRow(r, lang, table));
}

/**
 * 🌐 နေရာနာမည် ဇယား — locations row များမှ **{ မြန်မာနာမည် → ဘာသာပြန် }** map ကို ဖန်တီးသည်။
 *
 * နာမည်များ (တိုင်း/မြို့နယ်/ရပ်ကွက်) သည် ဒေတာဖြစ်သဖြင့် တန်ဖိုးအဖြစ်လည်း သုံးသည် (စစ်ထုတ်မှု · link)။
 * ထို့ကြောင့် တန်ဖိုးများကို **မထိ** — ပြသရာတွင်သာ ပြောင်းလဲနိုင်ရန် map ဖြင့် ပြန်ပေးသည်
 * (client က `labels[raw] || raw` ဟု လက်ခံသည် → ဘာသာပြန် မရှိသေးလျှင် မြန်မာမူရင်း ပေါ်သည်)။
 */
export function locationLabels(rows, lang) {
  const target = normalizeLang(lang);
  const out = {};
  if (target === BASE_LANG || !Array.isArray(rows)) return out;
  const order = target === 'zh' ? ['en', 'zh'] : ['en'];
  for (const r of rows) {
    const block = mergeTranslations(r && r.i18n, order);
    if (!block) continue;
    for (const f of TRANSLATABLE.locations) {
      const name = r[f];
      const v = block[f];
      if (name && v !== undefined && v !== null && String(v).trim() !== '') out[name] = String(v).trim();
    }
  }
  return out;
}

/**
 * settings (key → value map) ကို ဘာသာပြန် — settings ဇယားတွင် i18n ကော်လံ (per key) ရှိသည်။
 * `i18nByKey` = { key: { en: { value: '…' }, zh: { value: '…' } } }
 */
export function localizeSettings(map, i18nByKey, lang) {
  const target = normalizeLang(lang);
  if (target === BASE_LANG || !i18nByKey) return { ...map };
  const out = { ...map };
  const order = target === 'zh' ? ['en', 'zh'] : ['en'];
  for (const [key, i18n] of Object.entries(i18nByKey)) {
    const block = mergeTranslations(i18n, order);
    const v = block && block.value;
    if (v !== undefined && v !== null && String(v).trim() !== '') out[key] = v;
  }
  return out;
}
