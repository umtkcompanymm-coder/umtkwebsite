// ============================================================
//  🔐 PostgreSQL SSL options — certificate verification ON for cloud DB
// ------------------------------------------------------------
//  ပြဿနာ (2026-12-12 audit P1) — ယခင်က `DB_SSL=true` ဆိုလျှင်
//  `{ rejectUnauthorized: false }` ဖြစ်ပြီး server certificate ကို
//  လုံးဝ မစစ်ပါ (အလယ်လူ MITM က cert အတု ပြလည်း လက်ခံသည်)။
//
//  ယခု စံ —
//   · local DB (DB_SSL မ ထည့်ထား / `false`) → `false` (SSL ပိတ် ·
//     ယခင်အတိုင်း — local PostgreSQL ကို လုံးဝ မထိပါ)
//   · cloud DB (`DB_SSL=true`) → certificate chain + hostname စစ်သည်
//     (Node/OS trust store) — verify-full
//   · မိမိ CA လိုလျှင် `DB_SSL_CA_FILE` (path) သို့မဟုတ် `DB_SSL_CA`
//     (PEM တန်ဖိုး) ပေးပါ — စစ်ဆေးမှုဆက်ရှိသည်
//   · CN/hostname စစ်၍မရသော်လည်း chain ကို စစ်ချင်လျှင်
//     `DB_SSL=verify-ca` (hostname မစစ် · chain စစ်)
//   · ⚠️ self-signed legacy DB သို့ ယာယီ ချိတ်ချင်လျှင်
//     `DB_SSL_INSECURE=1` ကိုယ်တိုင် ဖွင့်မှ `rejectUnauthorized: false`
//     (explicit opt-in — default တွင် လုံးဝ မရ)
//
//  Mode ရွေးချယ်ပုံ (ဦးစားပေး အစဉ်လိုက်):
//   DB_SSLMODE → PGSSLMODE (libpq စံ) → DB_SSL (legacy true/false)
//   'verify-full' | 'true' | '1' → စစ်ဆေးပြီး SSL
//   'verify-ca'                  → chain သာ စစ်
//   'require'                    → စစ်ဆေးပြီး SSL နှင့် တူ (လုံခြုံသော default)
//   'disable' | 'false' | 'off'  → SSL ပိတ် (local)
// ============================================================
import fs from 'node:fs';

/**
 * env မှ pg `ssl` option ကို ထုတ်ပေးသည်
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {false | import('tls').ConnectionOptions}
 */
export function pgSslOptions(env = process.env) {
  const mode = String(env.DB_SSLMODE || env.PGSSLMODE || env.DB_SSL || '')
    .trim()
    .toLowerCase();

  // local DB — မ ထည့်ထား/ပိတ်ထား → ယခင်အတိုင်း SSL မသုံး
  if (!mode || ['false', 'off', 'disable', 'disabled', '0', 'no'].includes(mode)) {
    return false;
  }

  const insecure = env.DB_SSL_INSECURE === '1';
  const opts = insecure
    ? { rejectUnauthorized: false }
    : { rejectUnauthorized: true };

  // verify-ca — certificate chain စစ်သည် · hostname (CN/SAN) မစစ်
  if (mode === 'verify-ca' || mode === 'verify_ca') {
    opts.checkServerIdentity = () => undefined;
  }

  // custom CA (self-signed/private CA ရှိသော cloud DB အတွက်)
  const caPem = readCaPem(env);
  if (caPem) opts.ca = caPem;

  return opts;
}

/** boot log အတွက် mode အမည် (တန်ဖိုး/လျှို့ဝှက် မပါ) */
export function describePgSslMode(opts) {
  if (!opts) return 'off (local)';
  if (opts.rejectUnauthorized === false) return '⚠️ insecure opt-in (DB_SSL_INSECURE=1)';
  if (typeof opts.checkServerIdentity === 'function') return 'verify-ca';
  return opts.ca ? 'verify-full (custom CA)' : 'verify-full';
}

function readCaPem(env) {
  const file = String(env.DB_SSL_CA_FILE || '').trim();
  if (file) {
    try {
      return fs.readFileSync(file, 'utf8');
    } catch (e) {
      // fail-closed — CA ဖတ်မရလျှင် insecure သို့ မပြန်ကျ; ရှင်းရှင်းလင်းလင်း ရပ်သည်
      throw new Error(`DB_SSL_CA_FILE ဖိုင်ကို ဖတ်၍မရပါ (${file}): ${e.message}`);
    }
  }
  const inline = String(env.DB_SSL_CA || '').trim();
  if (inline) return inline.replace(/\\n/g, '\n');
  return '';
}
