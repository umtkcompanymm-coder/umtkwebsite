import { Router } from 'express';
import { query, q1 } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { getEffectivePermissions } from '../lib/permissions.js';
import { isAdminRole } from '../../../shared/roles.js';
import { logActivity } from '../lib/audit.js';
import { CONTENT_LANGS, TRANSLATABLE, normalizeI18nInput, translationState } from '../lib/i18n.js';
import { invalidatePublic } from '../lib/publicCache.js';
import { SECRET_KEYS } from '../lib/secretCrypto.js';
import { geminiEnabled } from '../lib/gemini.js';
import { translateItems } from '../lib/translate.js';

// ============================================================
//  🌐 ဘာသာပြန် လုပ်ငန်းခွင် (Translation workbench)
// ------------------------------------------------------------
//  ပြဿနာ — ဘာသာပြန် စနစ် (i18n JSONB) ရှိပြီးသားဖြစ်သော်လည်း ဘာသာပြန် မဖြည့်ရသေးသည့်
//  ဒေတာ (ကြော်ငြာ ခေါင်းစဉ် · အိမ်ခြံမြေ ခေါင်းစဉ်/အသေးစိတ် · နေရာနာမည် · settings …) က
//  English/中文 ရွေးထားလျှင်ပင် မြန်မာလိုပဲ ပြနေသည်။ ဖြည့်ရန် စာမျက်နှာ ၈ ခု လိုက်ရှာရသည်။
//
//  ဤ route က **တစ်နေရာတည်း** တွင် —
//    (၁) GET  /coverage → ဇယား တစ်ခုစီမှ ဘာသာပြန် **မပြည့်သေးသည့်** အတန်းများ + လက်ရှိ တန်ဖိုး
//    (၂) PUT  /bulk     → ဘာသာပြန် အများအပြား တစ်ခါတည်း သိမ်း (မြန်မာမူရင်း လုံးဝ မထိ)
//    (၃) POST /ai       → Gemini ဖြင့် အကြံပြု ဘာသာပြန် (DB မထိ — Admin စစ်ပြီးမှ Save)
//
//  လုံခြုံရေး —
//   · ဇယား တစ်ခုစီအတွက် permission ကို သီးခြား စစ်သည် (properties.edit · announcements.manage …)
//   · `settings` ဇယားထဲ ရှိသည့် SECRET_KEYS (API key/စကားဝှက်) ကို **လုံးဝ** မပြပါ
//   · normalizeI18nInput က မသိသော ဘာသာ/အကွက် အားလုံး ဖျောက်သည် (mass-assignment ကာကွယ်ရန်)
// ============================================================

const router = Router();
router.use(requireAuth);

// ဇယား တစ်ခုစီ — permission · primary key · ပြသ ခေါင်းစဉ် · အစဉ် · အများဆုံး အတန်း
//  ⚠️ `fields` ကို lib/i18n.js ၏ TRANSLATABLE မှ ရယူသည် (တစ်နေရာတည်း သတ်မှတ်ချက်) —
//     ဤနေရာတွင် ထပ်ရေးလျှင် နှစ်နေရာ ကွဲသွားနိုင်သည်။
//  ⚠️ properties ၏ township/region/ward_village ကို **မထည့်** — ၎င်းတို့ကို
//     နေရာနာမည် လုပ်ငန်းခွင် (Admin → နေရာစာရင်း) က map ဖြင့် ဘာသာပြန်ပြီးသား။
const TABLES = {
  properties: {
    label: 'အိမ်ခြံမြေ စာရင်း',
    perm: 'properties.edit',
    pk: 'id',
    titleField: 'title',
    order: 'id DESC',
    limit: 400,
    fields: ['title', 'description', 'address', 'project_status', 'building_name'],
  },
  announcements: {
    label: 'ကြော်ငြာ/သတင်း (Banner)',
    perm: 'announcements.manage',
    pk: 'id',
    titleField: 'title',
    order: 'sort_order, id DESC',
    limit: 200,
    fields: TRANSLATABLE.announcements,
  },
  knowledge: {
    label: 'အသိပညာ ဆောင်းပါး',
    perm: 'knowledge.manage',
    pk: 'id',
    titleField: 'title',
    order: 'id DESC',
    limit: 200,
    fields: TRANSLATABLE.knowledge,
  },
  testimonials: {
    label: 'ထောက်ခံစကား',
    perm: 'testimonials.manage',
    pk: 'id',
    titleField: 'name',
    order: 'id DESC',
    limit: 200,
    fields: TRANSLATABLE.testimonials,
  },
  chatbot_faqs: {
    label: 'Chatbot မေးခွန်း',
    perm: 'chatbot.manage',
    pk: 'id',
    titleField: 'question',
    order: 'id DESC',
    limit: 200,
    fields: TRANSLATABLE.chatbot_faqs,
  },
  plans: {
    label: 'အစီအစဉ် (Plans)',
    perm: 'users.manage',
    pk: 'id',
    titleField: 'label',
    order: 'sort_order, id',
    limit: 50,
    fields: TRANSLATABLE.plans,
  },
  settings: {
    label: 'ဆိုက် ဆက်တင် စာသား',
    perm: 'settings.manage',
    pk: 'key',
    titleField: 'key',
    order: 'key',
    limit: 300,
    fields: TRANSLATABLE.settings,
  },
  locations: {
    label: 'နေရာနာမည် (တိုင်း/မြို့နယ်/ရပ်ကွက်)',
    perm: 'locations.manage',
    pk: 'id',
    titleField: 'ward',
    order: 'region NULLS LAST, township NULLS LAST, ward NULLS LAST',
    limit: 400,
    fields: TRANSLATABLE.locations,
    // အတန်း တစ်ခုစီကို လူဖတ်ရလွယ်သော အမည်အဖြစ် ပြရန် (ရန်ကုန် › တောင်ဒဂုံ › (၁၅၄) ရပ်ကွက်)
    ref: (r) => [r.region, r.township, r.ward].filter(Boolean).join(' › '),
  },
};

const TABLE_KEYS = Object.keys(TABLES);

/**
 * ဇယား တစ်ခုစီ၏ ဘာသာပြန် ပြောင်းလျှင် ဖျက်ရမည့် public cache prefix များ।
 * မဖျက်လျှင် website တွင် **၅ မိနစ်အထိ** ဘာသာပြန်အဟောင်း (မြန်မာမူရင်း) ပြနေမည်။
 */
const CACHE_PREFIX = {
  properties: ['stats', 'summary', 'regions', 'trend'],
  announcements: ['announcements'],
  knowledge: ['knowledge'],
  testimonials: ['testimonials'],
  chatbot_faqs: ['chatbot-faqs'],
  plans: [],
  settings: ['settings'],
  locations: ['location-names', 'regions'],
};

/** settings ဇယားထဲ ဘာသာပြန် **မလိုသော** key များ (secret + နည်းပညာ တန်ဖိုး) */
function settingsTranslatable(row) {
  if (!row) return false;
  if (SECRET_KEYS.includes(row.key)) return false;
  // မြန်မာစာ မပါသော တန်ဖိုး (ဥပမာ '#0f766e' · 'true' · phone) ကို ဘာသာပြန်ရန် မလိုပါ
  return /[\u1000-\u109F]/.test(String(row.value || ''));
}

/** settings key တစ်ခုကို ဘာသာပြန် ရေးခွင့် ရှိ/မရှိ (bulk + AI နှစ်ခုလုံးတွင် သုံးသည်) */
function settingsKeyAllowed(key) {
  return !SECRET_KEYS.includes(String(key));
}

/** row တစ်ခုမှ အခြေခံ (မြန်မာ) အကွက်များကို ဆွဲထုတ်သည် */
function baseFields(row, fields) {
  const out = {};
  for (const f of fields) {
    const v = row[f];
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s) out[f] = s;
  }
  return out;
}

/** လက်ရှိ ဘာသာပြန် (i18n JSONB) ကို client ပေးရန် shape ညှိသည် */
function currentI18n(row, fields) {
  const src = (row && typeof row.i18n === 'object' && row.i18n) || {};
  const out = {};
  for (const lang of CONTENT_LANGS) {
    const block = src[lang];
    if (!block || typeof block !== 'object') continue;
    const picked = {};
    for (const f of fields) {
      if (typeof block[f] === 'string' && block[f].trim()) picked[f] = block[f];
    }
    if (Object.keys(picked).length) out[lang] = picked;
  }
  return out;
}

/** request user ရဲ့ ထိရောက်သော permission များ (တစ်ကြိမ် တွက်ပြီး ဇယားများစွာအတွက် ပြန်သုံး) */
async function permsOf(req) {
  if (isAdminRole(req.user?.role)) return null; // null = အားလုံး
  return new Set(await getEffectivePermissions(req.user.id));
}

const canTable = (perms, table) => !perms || perms.has(TABLES[table].perm);

/**
 * ADMIN — ဘာသာပြန် လိုအပ်ချက် စာရင်း
 * GET /api/translations/coverage?only=missing|all&tables=properties,announcements
 */
router.get('/coverage', async (req, res) => {
  const perms = await permsOf(req);
  const only = req.query.only === 'all' ? 'all' : 'missing';
  const wantedRaw = String(req.query.tables || '').split(',').map((s) => s.trim()).filter(Boolean);
  const wanted = wantedRaw.length ? wantedRaw.filter((t) => TABLES[t]) : TABLE_KEYS;

  const groups = [];
  for (const table of wanted) {
    const meta = TABLES[table];
    if (!canTable(perms, table)) continue;
    let rows;
    try {
      rows = (await query(
        `SELECT * FROM ${table} ORDER BY ${meta.order} LIMIT ${meta.limit}`
      )).rows;
    } catch {
      continue; // ဇယား မရှိသေးလျှင် (migration မရ) ကျော်
    }
    const items = [];
    let missing = { en: 0, zh: 0 };
    for (const row of rows) {
      if (table === 'settings' && !settingsTranslatable(row)) continue;
      const base = baseFields(row, meta.fields);
      if (!Object.keys(base).length) continue;
      const miss = translationState({ ...row, ...base }, meta.fields);
      const missEn = miss.en.length;
      const missZh = miss.zh.length;
      if (only === 'missing' && !missEn && !missZh) continue;
      missing = { en: missing.en + missEn, zh: missing.zh + missZh };
      items.push({
        id: row[meta.pk],
        ref: meta.ref ? meta.ref(row) : (row[meta.titleField] || String(row[meta.pk])),
        base,
        i18n: currentI18n(row, meta.fields),
        missing: miss,
      });
      if (items.length >= 200) break; // payload အလွန်ကြီး မဖြစ်စေရ
    }
    groups.push({
      table,
      label: meta.label,
      permission: meta.perm,
      fields: meta.fields,
      total: rows.length,
      items,
      missing,
    });
  }

  res.json({
    langs: CONTENT_LANGS,
    ai: { enabled: await geminiEnabled() },
    groups,
  });
});

/**
 * ADMIN — ဘာသာပြန် သိမ်း (bulk)
 * PUT /api/translations/bulk
 *   body: { entries: [{ table, id, i18n: { en: { field: '…' }, zh: { … } } }] }
 * မြန်မာမူရင်း ကော်လံများကို လုံးဝ မထိ — `i18n` JSONB သာ ရေးသည်။
 */
router.put('/bulk', async (req, res) => {
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  if (!entries.length) return res.status(400).json({ error: 'ဘာသာပြန် စာရင်း လိုအပ်သည်' });
  const perms = await permsOf(req);

  let saved = 0;
  const skipped = [];
  const touchedTables = new Set();
  for (const e of entries) {
    const table = String(e?.table || '');
    const meta = TABLES[table];
    if (!meta) { skipped.push({ table, id: e?.id, reason: 'unknown-table' }); continue; }
    if (!canTable(perms, table)) { skipped.push({ table, id: e?.id, reason: 'forbidden' }); continue; }
    const tr = normalizeI18nInput(e?.i18n, table);
    if (!tr.ok) { skipped.push({ table, id: e?.id, reason: 'bad-payload' }); continue; }

    // id အမျိုးမျိုး — integer PK (id) နှင့် string PK (settings.key)
    const keyCol = meta.pk === 'key' ? 'key' : 'id';
    // 🔐 settings ၏ secret key (API key/စကားဝှက်) ကို ဘာသာပြန် ရေးခွင့် မရှိ —
    // မဟုတ်က `i18n` JSONB ထဲ အတင်းအကျပ် ထည့်၍ secrets ကို မဖျက်နိုင်သော်လည်း
    // key တစ်ခုစီ စစ်ဆေးခြင်းက လုံခြုံရေး သေချာစေသည် (coverage မပြသော key ကို အတင်းရေးမရ)
    if (meta.pk === 'key' && !settingsKeyAllowed(e.id)) { skipped.push({ table, id: e.id, reason: 'forbidden' }); continue; }
    const value = meta.pk === 'key' ? String(e.id).slice(0, 80) : parseInt(e.id, 10);
    if (meta.pk !== 'key' && !Number.isInteger(value)) { skipped.push({ table, id: e.id, reason: 'bad-id' }); continue; }
    if (!value) { skipped.push({ table, id: e.id, reason: 'bad-id' }); continue; }

    const r = await query(
      `UPDATE ${table} SET i18n = $1::jsonb${table === 'plans' ? ', updated_at = now()' : ''} WHERE ${keyCol} = $2 RETURNING ${keyCol}`,
      [tr.value, value]
    );
    if (r.rows.length) { saved++; touchedTables.add(table); }
  }

  for (const table of touchedTables) {
    for (const prefix of CACHE_PREFIX[table] || []) invalidatePublic(prefix);
  }
  await logActivity(req.user, 'translate_content', 'translations', null, {
    saved, requested: entries.length, tables: [...touchedTables],
  });
  res.json({ ok: true, saved, skipped });
});

/**
 * ADMIN — AI ဘာသာပြန် အကြံပြုချက် (DB မထိ)
 * POST /api/translations/ai
 *   body: { items: [{ table, id }], langs: ['en','zh'], apply?: boolean }
 * Gemini key မရှိလျှင် { ai: { enabled: false }, suggestions: {} } ပြန်သည် —
 * Admin က လက်ဖြင့် ရိုက်ထည့်နိုင်သည် (AI သည် အပိုဆောင်း အဆင်ပြေမှုသာ)။
 */
router.post('/ai', async (req, res) => {
  const perms = await permsOf(req);
  const reqItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 12) : [];
  const langs = (Array.isArray(req.body?.langs) ? req.body.langs : CONTENT_LANGS)
    .filter((l) => CONTENT_LANGS.includes(l));
  if (!reqItems.length) return res.status(400).json({ error: 'ဘာသာပြန်ရန် အတန်း လိုအပ်သည်' });
  if (!langs.length) return res.status(400).json({ error: 'ဘာသာစကား ရွေးပါ' });

  const enabled = await geminiEnabled();
  const suggestions = {};
  const errors = [];

  // (table,id) အတန်း များကို server မှ ပြန်ဖတ်သည် — client ပေးသည့် စာသားကို မယုံ (prompt injection
  // ကာကွယ်ခြင်းနှင့် ပြင်ဆင်ပြီးသား တန်ဖိုး ဖြစ်စေရန်)
  const loaded = [];
  for (const it of reqItems) {
    const table = String(it?.table || '');
    const meta = TABLES[table];
    if (!meta || !canTable(perms, table)) { errors.push({ table, id: it?.id, reason: 'forbidden' }); continue; }
    const keyCol = meta.pk === 'key' ? 'key' : 'id';
    // 🔐 settings ၏ secret key ကို AI ဘာသာပြန် တောင်းခွင့် မရှိ (coverage မပြသော key ကို အတင်းတောင်းမရ)
    if (meta.pk === 'key' && !settingsKeyAllowed(it.id)) { errors.push({ table, id: it.id, reason: 'forbidden' }); continue; }
    const value = meta.pk === 'key' ? String(it.id) : parseInt(it.id, 10);
    if (!value) continue;
    const row = await q1(`SELECT * FROM ${table} WHERE ${keyCol} = $1`, [value]);
    if (!row) { errors.push({ table, id: it?.id, reason: 'not-found' }); continue; }
    const base = baseFields(row, meta.fields);
    if (!Object.keys(base).length) continue;
    loaded.push({ table, id: row[meta.pk], meta, base, i18n: currentI18n(row, meta.fields) });
  }

  if (enabled) {
    for (const lang of langs) {
      const items = loaded.map((l) => ({ key: `${l.table}:${l.id}`, fields: l.base }));
      const out = await translateItems(items, lang);
      for (const [key, fields] of Object.entries(out)) {
        suggestions[key] = { ...(suggestions[key] || {}), [lang]: fields };
      }
    }
  }

  res.json({
    ai: { enabled },
    langs,
    suggestions,
    errors,
    note: enabled
      ? 'AI အကြံပြုချက် — စစ်ဆေးပြီးမှ သိမ်းပါ (မှားနိုင်သည်)'
      : 'Gemini API key မရှိသေးပါ — Admin → ဆက်တင် တွင် ထည့်ပါ (လက်ဖြင့် ရိုက်ထည့်လည်း ရသည်)',
  });
});

export default router;
