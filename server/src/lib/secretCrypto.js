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
//   · 🔐 H-2 — **fail-closed**: key မရှိ/အားနည်းလျှင် `encryptSecret()` သည် **throw** လုပ်သည် —
//     တိတ်တဆိတ် plaintext သိမ်းတော့မည် မဟုတ်ပါ။ boot ချိန်တွင် production ဖြစ်လျှင်
//     server က လုံးဝ မစတင်ပါ (index.js — H-2 fail-fast)။ ဒီအပြောင်းအလဲ မတိုင်မီ
//     သိမ်းထားပြီးသား (plaintext) secret များကို **ပြန်စာဝှက်** ရမည် —
//     `docs/H2-Secrets-Encryption-Key-Runbook.md` + `npm run secrets:encrypt` (scripts/).
//   · တစ်ကြိမ် စတင် သုံးပြီးလျှင် key ပြောင်း/ပျောက်လျှင် ဟောင်းများ ဖတ်၍ မရတော့ပါ —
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
const KEY_CACHE = { state: null, computed: false };

/** 🔐 H-2 — key မရှိ/အားနည်းသောအခါ စာဝှက်ရန် ငြင်းဆန်သော အမှား (caller က 409/400 ဖြင့် ပြရန်) */
export class SecretsKeyError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SecretsKeyError';
  }
}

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

/**
 * Key အခြေအနေ — { key: Buffer|null, reason: string|null } (boot တစ်ကြိမ်သာ တွက်သည်)။
 * 🔐 H-2 — key မရှိ (သို့) အားနည်းလျှင် `key` က null ဖြစ်ပြီး `reason` တွင် ရှင်းလင်းသော
 * အကြောင်းရင်း ပါသည် — encryptSecret() က ဤ reason ဖြင့် throw လုပ်သည် (plaintext မသိမ်းရ)။
 */
function keyState() {
  if (KEY_CACHE.computed) return KEY_CACHE.state;
  KEY_CACHE.computed = true;
  const secret = String(process.env.SETTINGS_ENCRYPTION_KEY || '').trim();
  if (!secret) {
    return (KEY_CACHE.state = {
      key: null,
      reason: 'SETTINGS_ENCRYPTION_KEY မချိတ်ရသေးပါ (server/.env) — key မပါဘဲ secret ကို စာဝှက်၍ မရပါ',
    });
  }
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return (KEY_CACHE.state = { key: Buffer.from(secret, 'hex'), reason: null });
  }
  if (secret.length < 24) {
    return (KEY_CACHE.state = {
      key: null,
      reason: 'SETTINGS_ENCRYPTION_KEY အတိုလွန်းသည် — hex 64 chars (သို့) ≥ 24 လုံး passphrase ဖြစ်ရမည် (server/.env)',
    });
  }
  return (KEY_CACHE.state = { key: crypto.scryptSync(secret, KDF_SALT, 32), reason: null });
}

/** Encryption key config ဖြစ်/မဖြစ် — boot fail-fast နှင့် tests အတွက် */
export function encryptionKeyConfigured() {
  return keyState().key !== null;
}

/** Key မကောင်းရသည့် အကြောင်းရင်း (ကောင်းလျှင် null) — admin/boot log တွင် ပြရန် */
export function encryptionKeyProblem() {
  return keyState().reason;
}

/** value သည် စာဝှက်ထားသော ciphertext ဖြစ်/မဖြစ် (`enc:v1§§` prefix) */
export function isEncryptedSecret(value) {
  return String(value ?? '').startsWith(PREFIX);
}

/**
 * ဤ rows ထဲတွင် **plaintext အဖြစ် ကျန်နေသေး** သော secret keys (တန်ဖိုး ဗလာ = မပါ)။
 * 🔐 H-2 — key ချိတ်ပြီးနောက် legacy secret များ ပြန်စာဝှက်ရန် (rotation runbook / admin report)
 * ဤစာရင်းကို သုံးသည်။
 * @param {Record<string, any>} obj — { key: value } rows
 * @returns {string[]}
 */
export function plaintextSecretKeys(obj) {
  return SECRET_KEYS.filter((k) => {
    const v = obj?.[k];
    return v !== undefined && v !== null && v !== '' && !isEncryptedSecret(v);
  });
}

// test-only — process.env.SETTINGS_ENCRYPTION_KEY ပြောင်းလဲပြီး ပြန်စမ်းသပ်ရန်
// (production code မခေါ်ပါ — key cache သည် boot တစ်ကြိမ်သာ တွက်သည်)
export function _resetKeyCacheForTests() {
  KEY_CACHE.state = null;
  KEY_CACHE.computed = false;
}

/**
 * Plaintext secret → AES-256-GCM ciphertext string (prefix ပါ)။
 * · ဗလာ → ဗလာပြန် (settings row ဗလာ မစာဝှက်ရ)
 * · ရှိပြီးသား ciphertext (prefix ပါ) → မထိဘဲ ပြန် (double-encrypt ကာကွယ်)
 * · 🔐 H-2 — key မရှိ/အားနည်းလျှင် **throw (SecretsKeyError)** — plaintext သိမ်းခြင်း လုံးဝ မရတော့ပါ
 *   (ယခင်: plaintext မျှပြန်သည် = fail-open → DB dump ပေါက်ကြားလျှင် credential အားလုံး ပေါ်)
 * @param {string} plain
 * @returns {string}
 * @throws {SecretsKeyError} key မကောင်းလျှင် (caller က 409/400 ဖြင့် admin ကို ပြရမည်)
 */
export function encryptSecret(plain) {
  const s = String(plain ?? '');
  if (!s) return s;
  if (s.startsWith(PREFIX)) return s; // စာဝှက်ပြီးသား — ထပ်မစာဝှက်
  const { key, reason } = keyState();
  if (!key) throw new SecretsKeyError(reason);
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
  const { key, reason } = keyState();
  if (!key) {
    throw new SecretsKeyError(`${reason} — သို့သော် DB ထဲတွင် စာဝှက်ထားသော secret ရှိနေသည် (server/.env မှ key ကို ပြန်ထည့်ပါ)`);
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
