// ============================================================
//  settings — `settings` (key/value singleton) ဇယား၏ **တစ်ခုတည်းသော** repository
//
//  ဘာကြောင့် ဤဖိုင် ရှိသလဲ — ယခင် route ဖိုင် ၁၆ ခုက `SELECT … FROM settings`
//  နှင့် `INSERT INTO settings … ON CONFLICT` ကို တိုက်ရိုက် ရေးထားသဖြင့်
//  key အသစ် တစ်ခု ထည့်တိုင်း / key တစ်ခု၏ အမည် ပြောင်းတိုင်း ရှာရသည့်
//  နေရာ ၁၆ ခု ဖြစ်နေသည်။ ယခု SQL အားလုံး ဤဖိုင် တစ်ခုတည်းတွင် စု ⇒
//  key အသစ် ထည့်လျှင် ဤဖိုင် (နှင့် key ကို သုံးသည့် နေရာ) သာ ပြင်ရသည်။
//
//  ⚠️ ဤဖိုင် သည် `lib/` အလွှာ — routes/middleware/index ကို လုံးဝ မ import ရ
//     (`scripts/check-import-boundaries.mjs` က စစ်သည်)။
//
//  🔐 secret key များ (smtp_pass · tg_token · gemini_api_key …) ကို ဤနေရာတွင်
//     မ ဖြည် / မ စာဝှက် — `lib/secretCrypto.js` က ခေါ်သည့် နေရာတွင် ကိုင်သည်
//     (encryption ကို repository ထဲ ထည့်လျှင် key မရှိချိန် boot ကျနိုင်သည်)။
//
//  📦 transaction — `opts.exec` ဖြင့် `client.query` ကို ပေးနိုင်သည်
//     (backup/restore ကဲ့သို့ COMMIT/ROLLBACK အတွင်း settings ဖတ်ရန်)။
// ============================================================
import { query } from '../db.js';

const defaultExec = (sql, params) => query(sql, params);
const execOf = (opts) => (opts && opts.exec) || defaultExec;

/** key တစ်ခု၏ တန်ဖိုး — မရှိလျှင် `null` (ဗလာ string မ ဟုတ်) */
export async function getSetting(key, opts) {
  const { rows } = await execOf(opts)('SELECT value FROM settings WHERE key = $1', [key]);
  return rows[0]?.value ?? null;
}

/** key များစွာ → `{ key: value }` (မရှိသည့် key မပါ · query ၁ ခုတည်း) */
export async function getSettings(keys, opts) {
  const list = (keys || []).map(String);
  if (!list.length) return {};
  const { rows } = await execOf(opts)(
    'SELECT key, value FROM settings WHERE key = ANY($1::text[])',
    [list]
  );
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

/**
 * ဇယား တစ်ခုလုံး — `{ values, i18nByKey }`
 * `i18nByKey` တွင် per-key ဘာသာပြန် (`{ en: { value }, zh: { value } }`) သာ ပါသည်
 * (array/အခြား type ကို ချန်ထား — `localizeSettings` က object ကိုသာ မျှော်သည်)။
 */
export async function getAllSettings(opts) {
  const { rows } = await execOf(opts)('SELECT key, value, i18n FROM settings');
  const values = {};
  const i18nByKey = {};
  for (const r of rows) {
    values[r.key] = r.value;
    if (r.i18n && typeof r.i18n === 'object' && !Array.isArray(r.i18n)) i18nByKey[r.key] = r.i18n;
  }
  return { values, i18nByKey };
}

/**
 * prefix ဖြင့် ဖတ်ခြင်း (`smtp_*` · `mail_*` ကဲ့သို့ အုပ်စု key များ) +
 * ရွေးထားသည့် key များ — SQL ကို အပြင်မှ မ ပေးရအောင် ဤနေရာတွင် သတ်မှတ်ထားသည်။
 */
export async function getSettingsByPrefix(prefixes = [], extraKeys = [], opts) {
  const where = [];
  const params = [];
  for (const p of prefixes) {
    params.push(`${p}%`);
    where.push(`key LIKE $${params.length}`);
  }
  if (extraKeys.length) {
    params.push(extraKeys.map(String));
    where.push(`key = ANY($${params.length}::text[])`);
  }
  if (!where.length) return {};
  const { rows } = await execOf(opts)(
    `SELECT key, value FROM settings WHERE ${where.join(' OR ')}`,
    params
  );
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

/** key တစ်ခု သိမ်း/ပြောင်း (upsert) */
export async function setSetting(key, value, opts) {
  await execOf(opts)(
    `INSERT INTO settings (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [String(key), String(value ?? '')]
  );
}

/**
 * key များစွာ တစ်ကြိမ်တည်း upsert — `{ key: value }` သို့မဟုတ် `[[key, value], …]`
 * (settings PUT ကဲ့သို့ key ၄၀+ ကို query ၄၀ ခု မ ပြေးစေရန်)
 */
export async function setSettings(entries, opts) {
  const list = Array.isArray(entries) ? entries : Object.entries(entries || {});
  if (!list.length) return 0;
  const params = [];
  const values = list.map(([key, value], i) => {
    params.push(String(key), String(value ?? ''));
    return `($${i * 2 + 1}, $${i * 2 + 2})`;
  });
  await execOf(opts)(
    `INSERT INTO settings (key, value) VALUES ${values.join(', ')}
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    params
  );
  return list.length;
}

/** i18n ကော်လံ သာ ပြောင်း — မြန်မာ `value` ကော်လံ ကို မ ထိ */
export async function setSettingI18n(key, i18n, opts) {
  await execOf(opts)(
    'UPDATE settings SET i18n = $2::jsonb WHERE key = $1',
    [String(key).slice(0, 80), JSON.stringify(i18n || {})]
  );
}
