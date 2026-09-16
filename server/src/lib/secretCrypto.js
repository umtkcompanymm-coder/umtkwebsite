// ============================================================
// 🔐 M-5 — Secrets encryption-at-rest (settings table)
// ============================================================
// smtp_pass / mail_api_key / tg_token / mega_password / gemini_api_key /
// zip_password / tg_webhook_secret ကို settings table ထဲ plaintext အစား
// AES-256-GCM (Node crypto) ဖြင့် စာဝှက် သိမ်းသည် — DB dump ပေါက်ကြားလျှင်လည်း
// key မပါဘဲ ဖတ်၍ မရ။
//
// Key — env SETTINGS_ENCRYPTION_KEY
//   · hex 64 chars (32 bytes — အကြံပြု) သို့မဟုတ် passphrase ≥ 24 chars (scrypt ဖြင့် derive)
//   · ဖန်တီးရန်: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
//   · ထားမထား — server က ရပ်မနေပါ (backward compatible)။ မထားလျှင် ယခုအတိုင်း
//     plaintext သိမ်းပြီး boot ချိန်တွင် သတိပေးချက် ထုတ်သည် (settings.js/index.js)။
//   · တစ်ကြိမ် စတင် သုံးပြီးလျှင် key ပြောင်းလျှင် ဟောင်းများ ဖတ်၍ မရတော့ပါ —
//     admin ဆက်တင်များကို ပြန်ရိုက်ရမည် (backup → restore ဖြင့် ပြန်ဖြည့်နိုင်)။
//
// ပုံစံ — စာဝှက်ထားသော value တိုင်း prefix တစ်ခုတည်း ပါသည်:
//   enc:v1§§<iv hex>:<auth-tag hex>:<cipher hex>
// prefix မပါသော value = legacy plaintext → decryptSecret က မထိဘဲ ပြန်ပေးသည်
// (မော်ဂျူး တပ်ဆင်မီ သိမ်းထားသော ဆက်တင်များ ဆက်လက် အလုပ်လုပ်နိုင်ရန် — admin
// ထိုဆက်တင်ကို နောက်တစ်ကြိမ် သိမ်းသည့်အခါ အလိုအလျောက် စာဝှက်ပြီးသား ဖြစ်သွားသည်)။
// ============================================================

import crypto from 'crypto';

const PREFIX = 'enc:v1§§';
const KEY_CACHE = { key: null, computed: false };

/** settings table ထဲ plaintext အစား စာဝှက် သိမ်းမည့် keys */
export const SECRET_KEYS = [
  'smtp_pass', 'mail_api_key', 'tg_token', 'mega_password', 'gemini_api_key',
  'zip_password', 'tg_webhook_secret',
  // Admin ဆက်တင်မှ ထည့်နိုင်သော map key (အသုံးမပြုသေးသော်လည်း credential အဖြစ် သိမ်း —
  // non-admin ကို ဖျောက်ပြီးသား · စာဝှက်ထားလျှင် DB dump ပေါက်ကြားလည်း ဖတ်မရ)
  'google_maps_api_key',
];

// scrypt salt — တစ်ခုတည်း ပုံသေ (per-value salt မဟုတ်) · GCM IV က per-value random ဖြစ်သည်
const KDF_SALT = 're-app:m-5:settings:v1';

function deriveKey() {
  if (KEY_CACHE.computed) return KEY_CACHE.key;
  KEY_CACHE.computed = true;
  const secret = String(process.env.SETTINGS_ENCRYPTION_KEY || '').trim();
  if (!secret) return (KEY_CACHE.key = null);
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    KEY_CACHE.key = Buffer.from(secret, 'hex');
  } else {
    if (secret.length < 24) {
      console.error('[secretCrypto] SETTINGS_ENCRYPTION_KEY too short — အနည်းဆုံး 24 လုံး (သို့) hex 64 chars ရှိရမည် — encryption disabled');
      return (KEY_CACHE.key = null);
    }
    KEY_CACHE.key = crypto.scryptSync(secret, KDF_SALT, 32);
  }
  return KEY_CACHE.key;
}

/** Encryption key config ဖြစ်/မဖြစ် — boot warning နှင့် tests အတွက် */
export function encryptionKeyConfigured() {
  return deriveKey() !== null;
}

// test-only — process.env.SETTINGS_ENCRYPTION_KEY ပြောင်းလဲပြီး ပြန်စမ်းသပ်ရန်
// (production code မခေါ်ပါ — key cache သည် boot တစ်ကြိမ်သာ derive လုပ်သည်)
export function _resetKeyCacheForTests() {
  KEY_CACHE.key = null;
  KEY_CACHE.computed = false;
}

/**
 * Plaintext secret → AES-256-GCM ciphertext string (prefix ပါ)။
 * · ဗလာ → ဗလာပြန် (settings row ဗလာ မစာဝှက်ရ)
 * · ရှိပြီးသား ciphertext (prefix ပါ) → မထိဘဲ ပြန် (double-encrypt ကာကွယ်)
 * · key မချိတ်ရသေးလျှင် → plaintext မျှပြန် (backward compatible)
 * @param {string} plain
 * @returns {string}
 */
export function encryptSecret(plain) {
  const s = String(plain ?? '');
  if (!s) return s;
  if (s.startsWith(PREFIX)) return s; // စာဝှက်ပြီးသား — ထပ်မစာဝှက်
  const key = deriveKey();
  if (!key) return s; // key မရှိ — plaintext ဆက်သိမ်း (M-5 migration မချိတ်ရသေးသော deploy)
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  return PREFIX + iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + ct.toString('hex');
}

/**
 * သိမ်းထားသော value → plaintext secret။
 * · prefix မပါ = legacy plaintext → မထိဘဲ ပြန် (backward compatible)
 * · prefix ပါ = စာဝှက်ထားသည် → decrypt (key မှန်/auth-tag မှန်မှသာ)
 * · decrypt မရ (key ပြောင်းနေ / data ပျက်) → throw — caller က secret အလွတ်
 *   သုံးပြီး အမှား log ရန် (silent wrong-credential ထက် ပိုကောင်း)
 * @param {string} stored
 * @returns {string}
 */
export function decryptSecret(stored) {
  const s = String(stored ?? '');
  if (!s || !s.startsWith(PREFIX)) return s; // legacy plaintext / ဗလာ
  const key = deriveKey();
  if (!key) {
    throw new Error('secret: SETTINGS_ENCRYPTION_KEY မချိတ်ရသေးသော်လည်း DB ထဲတွင် စာဝှက်ထားသော secret ရှိနေသည် — server/.env မှ key ကို ပြန်ထည့်ပါ');
  }
  const [ivHex, tagHex, ctHex] = s.slice(PREFIX.length).split(':');
  if (!ivHex || !tagHex || !ctHex) throw new Error('secret: ciphertext format မမှန်ပါ');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  try {
    return Buffer.concat([decipher.update(Buffer.from(ctHex, 'hex')), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('secret: decrypt မရပါ (auth tag mismatch) — key ပြောင်းနေပါလျှက်? DB value ပျက်နေပါလျှက်?');
  }
}

/**
 * Settings rows (SELECT ရလဒ်) ထဲရှိ secret keys ကို decrypt ပြုပြင် —
 * lib consumers (telegram / gemini / mail / cloudBackup) မှ သုံးသည်။
 * Decrypt မရလျှင် ထို key ကို '' ထားပြီး console.error (service က "configured မဟုတ်"
 * အနေဖြင့် ဆက်လည်ပတ် — throw မလုပ်ဘဲ request တစ်ခုလုံး မပျက်စေရန်)။
 * @param {Record<string, any>} obj — { key: value } rows မှ တည်ဆောက်ထားသော object
 * @returns {Record<string, any>} — same object (mutated)
 */
export function decryptSecretsInPlace(obj) {
  for (const k of SECRET_KEYS) {
    if (obj[k] === undefined || obj[k] === null || obj[k] === '') continue;
    try {
      obj[k] = decryptSecret(obj[k]);
    } catch (e) {
      console.error(`[secretCrypto] settings['${k}'] decrypt မရ — '' ထားသည်:`, e.message);
      obj[k] = '';
    }
  }
  return obj;
}
