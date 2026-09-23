// ============================================================
//  🌐 Data i18n fill — အဘိဓာန် (glossary) မှ ဒေတာ ဘာသာပြန် ဖြည့်ခြင်း
// ------------------------------------------------------------
//  `scripts/i18n-fill.mjs` (`npm run i18n:fill`) ၏ **pure** အပိုင်း — DB မထိ၊
//  test လုပ်နိုင်သည် (`test/i18n-fill.test.js`)။
//
//  လုပ်ဆောင်ပုံ —
//    ၁။ ဇယား တစ်ခုစီ၏ row များကို ဖတ်သည် (`ref` + မြန်မာမူရင်း ကော်လံများ + `i18n`)
//    ၂။ `i18n-translations.json` (glossary) ထဲမှ ဘာသာပြန် ရှာသည် — key သည်
//       **မြန်မာမူရင်း စာသား** ဖြစ်သဖြင့် ဇယား အသီးသီး/DB အသီးသီးတွင် ပြန်သုံးနိုင်သည်
//    ၃။ ရှိပြီးသား ဘာသာပြန် (en/zh) ကို **ဘယ်တော့မှ မဖျက်** — လွတ်နေသည့် အကွက်သာ ဖြည့်သည်
//
//  ⚠️ မြန်မာမူရင်း ကော်လံများ (title/description/…) ကို လုံးဝ မ UPDATE — `i18n` JSONB သာ ရေးသည်။
//  ⚠️ Admin CRUD endpoint များတွင် `?lang=` မပါသဖြင့် admin ဖောင်သည် မြန်မာမူရင်း ကိုသာ ဖတ်သည် —
//     ဤ ဖြည့်ခြင်းသည် admin ၏ တည်းဖြတ်မှုကို မထိခိုက်ပါ (website `?lang=` သာ ဘာသာပြန် မြင်သည်)။
// ============================================================

/** ဖြည့်မည့် ဘာသာစကားများ (မြန်မာ = မူရင်း — ဖြည့်ရန် မလို) */
export const FILL_LANGS = ['en', 'zh'];

const MYANMAR = /[\u1000-\u109F]/;

/** မြန်မာစာ ပါသလား — မပါလျှင် "ဘာသာပြန် လိုသည်" ဟု မ မှတ်ပါ */
export function hasMyanmar(v) {
  return v != null && MYANMAR.test(String(v));
}

/**
 * စာသား တူညီမှု နှိုင်းယှဉ်ရန် ပုံစံညှိခြင်း — မမြင်ရသည့် အက္ခရာ (ZWSP/ZWJ/BOM) ဖြုတ်၊
 * line break/space အားလုံးကို space တစ်လုံးသို့ ချုံ့၊ အစ/အဆုံး ဖြတ်။
 * (DB ထဲက စာသားနှင့် glossary key သည် ရေးထုံး ကွာလျှင်လည်း ကိုက်စေရန်)
 */
export function normalizeSource(value) {
  return String(value ?? '')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** glossary ဖိုင် တစ်ခုလုံး မှန်ကန်မှုကို စစ်သည် (မမှန်လျှင် ဖတ်သူ လမ်းလွဲမည် — အမြန် ကျစေရ) */
export function validateGlossary(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('i18n-translations.json — root သည် object ဖြစ်ရမည် ({ table: { field: { "မြန်မာ": { en, zh } } } })');
  }
  const problems = [];
  let entries = 0;
  for (const [table, fields] of Object.entries(raw)) {
    if (table.startsWith('_')) continue; // `_note`/`_meta` — မှတ်ချက် အကွက် (ဒေတာ မဟုတ်)
    if (!fields || typeof fields !== 'object') { problems.push(`${table}: object မဟုတ်`); continue; }
    for (const [field, texts] of Object.entries(fields)) {
      if (!texts || typeof texts !== 'object') { problems.push(`${table}.${field}: object မဟုတ်`); continue; }
      for (const [source, tr] of Object.entries(texts)) {
        entries += 1;
        if (!hasMyanmar(source)) problems.push(`${table}.${field} key မြန်မာစာ မပါ: ${JSON.stringify(source)}`);
        if (!tr || typeof tr !== 'object') { problems.push(`${table}.${field} ${JSON.stringify(source)}: object မဟုတ်`); continue; }
        for (const lang of FILL_LANGS) {
          if (typeof tr[lang] !== 'string' || !tr[lang].trim()) {
            problems.push(`${table}.${field} ${JSON.stringify(source.slice(0, 24))}: ${lang} လွတ်/မမှန်`);
          }
        }
      }
    }
  }
  return { ok: problems.length === 0, entries, problems };
}

/**
 * ဇယား+ကော်လံ တစ်ခုစီအတွက် စာသား → ဘာသာပြန် lookup။
 * key နှစ်မျိုး ထည့်သည် — (က) normalize လုပ်ထားသည့် စာသား (ခ) **space အားလုံး ဖြုတ်ထားသည့်**
 * စာသား။ မြန်မာစာတွင် စကားလုံးကြား space မထည့်သည့် ထုံးစံရှိသဖြင့် DB ထဲက စာသားနှင့်
 * အဘိဓာန် key သည် space တစ်လုံး ကွာလျှင်လည်း ကိုက်စေရန် (production ဒေတာတွင် အဖြစ်များသည်)။
 */
export function buildLookup(glossary, table, field) {
  const texts = glossary?.[table]?.[field];
  const map = new Map();
  if (!texts) return map;
  for (const [source, tr] of Object.entries(texts)) {
    const exact = normalizeSource(source);
    if (!map.has(exact)) map.set(exact, tr);
    const loose = exact.replace(/\s+/g, '');
    if (!map.has(loose)) map.set(loose, tr);
  }
  return map;
}

/** lookup ထဲမှ ဘာသာပြန် ရှာသည် — အတိအကျ → space မပါသည့် ပုံစံ (fallback) */
export function lookupTranslation(map, text) {
  const exact = normalizeSource(text);
  return map.get(exact) || map.get(exact.replace(/\s+/g, '')) || null;
}

/** ရှိပြီးသား i18n ပေါ် patch ကို ပေါင်းသည် — ရှိပြီးသား တန်ဖိုးကို မဖျက် (idempotent) */
export function mergeTranslations(existing, patch) {
  const out = (existing && typeof existing === 'object' && !Array.isArray(existing)) ? { ...existing } : {};
  for (const [lang, fields] of Object.entries(patch || {})) {
    const block = (out[lang] && typeof out[lang] === 'object') ? { ...out[lang] } : {};
    for (const [field, value] of Object.entries(fields)) {
      if (!value) continue;
      if (typeof block[field] === 'string' && block[field].trim()) continue; // ရှိပြီးသား — မထိ
      block[field] = value;
    }
    if (Object.keys(block).length) out[lang] = block;
  }
  return out;
}

/**
 * ဖြည့်ရန် အစီအစဉ် — row များမှ လွတ်နေသည့် ဘာသာပြန် အကွက်များကို ရှာသည် (DB မထိ)။
 * @param rows   `[{ ref, i18n, <field>: <မြန်မာမူရင်း> }]`
 * @param fields ဇယား၏ ဘာသာပြန်နိုင်သည့် ကော်လံများ
 * @param glossary ဖတ်ပြီးသား glossary object
 * @returns `{ updates, unmatched, skipped }`
 *   · `updates`   — `[{ ref, i18n, applied: [{field, langs}] }]`  (i18n = ပေါင်းပြီးသား အသစ်)
 *   · `unmatched` — glossary ထဲ မရှိသေးသည့် မြန်မာစာ (glossary ဖြည့်ရန်)
 *   · `skipped`   — ဖြည့်စရာ မလို (မူရင်း ဗလာ / မြန်မာစာ မဟုတ် / ဘာသာပြန် ပြည့်ပြီး)
 */
export function planFills(rows, fields, glossary, table) {
  const updates = [];
  const unmatched = [];
  let skipped = 0;

  for (const row of rows) {
    const existing = (row.i18n && typeof row.i18n === 'object' && !Array.isArray(row.i18n)) ? row.i18n : {};
    const patch = {};
    const applied = [];

    for (const field of fields) {
      const base = row[field];
      if (!hasMyanmar(base)) { skipped += 1; continue; }
      const need = FILL_LANGS.filter((lang) => {
        const v = existing?.[lang]?.[field];
        return !(typeof v === 'string' && v.trim());
      });
      if (!need.length) { skipped += 1; continue; }

      const tr = lookupTranslation(buildLookup(glossary, table, field), base);
      if (!tr) { unmatched.push({ ref: row.ref, field, value: String(base) }); continue; }

      for (const lang of need) {
        if (!tr[lang]) continue;
        patch[lang] = { ...(patch[lang] || {}), [field]: tr[lang] };
      }
      if (need.some((l) => tr[l])) applied.push({ field, langs: need.filter((l) => tr[l]) });
    }

    if (Object.keys(patch).length) {
      updates.push({ ref: row.ref, i18n: mergeTranslations(existing, patch), applied });
    }
  }

  return { updates, unmatched, skipped };
}

/** အစီအစဉ် အကျဉ်းချုပ် (report/JSON အတွက်) */
export function summarizePlan(plan) {
  const fields = new Set();
  let langs = 0;
  for (const u of plan.updates) {
    for (const a of u.applied) { fields.add(a.field); langs += a.langs.length; }
  }
  return {
    rows: plan.updates.length,
    values: langs,
    fields: [...fields].sort(),
    unmatched: plan.unmatched.length,
    skipped: plan.skipped,
  };
}
