// ============================================================
// 🔐 M-5 — Secrets encryption-at-rest unit tests (lib/secretCrypto.js)
// ============================================================
// · round-trip (hex key + passphrase key)
// · legacy plaintext passthrough (backward compat)
// · double-encrypt guard
// · unique IV per call
// · wrong key → decrypt throws (auth tag)
// · 🔐 H-2 — key absent/weak → encryptSecret **ငြင်း** (fail-closed · plaintext မသိမ်း)
// · legacy plaintext ဖတ်ခြင်း (prefix မပါ) ကို မဖျက်ပစ်ရ (migration)
// · decryptSecretsInPlace — error key → '' (service degrade)
// ============================================================
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  encryptSecret, decryptSecret, decryptSecretsInPlace,
  encryptionKeyConfigured, encryptionKeyProblem, isEncryptedSecret, plaintextSecretKeys,
  SECRET_KEYS, SecretsKeyError, _resetKeyCacheForTests,
} from '../src/lib/secretCrypto.js';

const HEX_KEY = crypto.randomBytes(32).toString('hex');
const PASSPHRASE = 'a-very-long-passphrase-over-24-chars';

describe('M-5 — secretCrypto (AES-256-GCM at rest)', () => {
  it('round-trips with hex key', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = HEX_KEY;
    const enc = encryptSecret('smtp-app-password-123');
    assert.notEqual(enc, 'smtp-app-password-123');
    assert.match(enc, /^enc:v1§§[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/, 'ciphertext must use enc:v1§§ prefix format');
    assert.equal(decryptSecret(enc), 'smtp-app-password-123');
  });

  it('round-trips with passphrase (scrypt) key', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = PASSPHRASE;
    const enc = encryptSecret('myanmar-စကားဝှက်-secret');
    assert.equal(decryptSecret(enc), 'myanmar-စကားဝှက်-secret');
  });

  it('passes through legacy plaintext unchanged (backward compat)', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = HEX_KEY;
    assert.equal(decryptSecret('old-plain-token'), 'old-plain-token');
    assert.equal(decryptSecret(''), '');
    assert.equal(decryptSecret(undefined), '');
  });

  it('does not double-encrypt already-encrypted values', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = HEX_KEY;
    const once = encryptSecret('value');
    const twice = encryptSecret(once);
    assert.equal(twice, once, 'prefix-guard must prevent double encryption');
    assert.equal(decryptSecret(twice), 'value');
  });

  it('uses a unique IV per encryption (same input → different ciphertext)', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = HEX_KEY;
    assert.notEqual(encryptSecret('same-input'), encryptSecret('same-input'));
  });

  it('throws on decrypt with the wrong key (auth-tag mismatch)', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = HEX_KEY;
    const enc = encryptSecret('secret');
    process.env.SETTINGS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    _resetKeyCacheForTests(); // env key အသစ်ကို derive မှ မြင်ရအောင်
    assert.throws(() => decryptSecret(enc), /decrypt မရ|auth tag/i);
  });

  // 🔐 H-2 — fail-closed: key မရှိလျှင် plaintext **မသိမ်း** (ယခင်: plaintext မျှပြန် = fail-open)
  it('H-2 — key မရှိလျှင် encryptSecret ငြင်းသည် · legacy plaintext ဖတ်ခြင်း ဆက်လုပ်နိုင်ဆဲ', () => {
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    assert.equal(encryptionKeyConfigured(), false);
    assert.match(String(encryptionKeyProblem()), /SETTINGS_ENCRYPTION_KEY/, 'key အခြေအနေ အကြောင်းရင်း ပြန်ရမည်');
    assert.throws(
      () => encryptSecret('plain-secret'),
      (e) => e instanceof SecretsKeyError && /SETTINGS_ENCRYPTION_KEY/.test(e.message),
      'key မရှိဘဲ secret သိမ်းခြင်း (plaintext) ကို ငြင်းရမည်',
    );
    // legacy plaintext (prefix မပါ) ကို ဖတ်/ပြန်ပေးခြင်း ဆက်လုပ်နိုင်ဆဲ — migration မဖျက်ရ
    assert.equal(decryptSecret('plain-secret'), 'plain-secret');
    // စာဝှက်ထားသော value ကို key မရှိဘဲ ဖြည်ရန် ကြိုးစားလျှင် ငြင်း (silent wrong-credential မဖြစ်ရ)
    assert.throws(() => decryptSecret('enc:v1§§aabb:ccdd:eeff'), SecretsKeyError);
  });

  it('H-2 — အားနည်းသော key (< 24 လုံး) လည်း fail-closed (encryption ကို တိတ်တဆိတ် မပိတ်ထားရ)', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = 'too-short';
    assert.equal(encryptionKeyConfigured(), false);
    assert.match(String(encryptionKeyProblem()), /အတိုလွန်း|short|24/);
    assert.throws(() => encryptSecret('x'), SecretsKeyError);
  });

  it('isEncryptedSecret / plaintextSecretKeys — ဟောင်း plaintext row များကို ရှာဖွေသည်', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = HEX_KEY;
    const rows = {
      tg_token: encryptSecret('bot-token'),
      smtp_pass: 'legacy-plain-pass',
      mega_password: '',
      gemini_api_key: undefined,
      company_name: 'Test Co',
    };
    assert.equal(isEncryptedSecret(rows.tg_token), true);
    assert.equal(isEncryptedSecret(rows.smtp_pass), false);
    assert.equal(isEncryptedSecret(''), false);
    assert.deepEqual(plaintextSecretKeys(rows), ['smtp_pass'], 'plaintext ကျန်နေသော secret သာ ပြန်ရမည်');
    assert.deepEqual(plaintextSecretKeys({ tg_token: encryptSecret('x') }), []);
  });

  it('decryptSecretsInPlace decrypts and degrades unreadable keys to empty string', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = HEX_KEY;
    const rows = {
      tg_token: encryptSecret('bot-token'),
      smtp_pass: 'legacy-plain-pass',
      mega_password: '',
      gemini_api_key: undefined,
      company_name: 'Test Co',
    };
    decryptSecretsInPlace(rows);
    assert.equal(rows.tg_token, 'bot-token');
    assert.equal(rows.smtp_pass, 'legacy-plain-pass');
    assert.equal(rows.mega_password, '');
    assert.equal(rows.company_name, 'Test Co', 'non-secret keys untouched');

    // key ပြောင်းပြီး — ဟော် key ဖြင့် စာဝှက်ထားသော value ဖြည်၍ မရ → '' (service degrade, no throw)
    const encWithOldKey = encryptSecret('x');
    process.env.SETTINGS_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    _resetKeyCacheForTests();
    const broken = { tg_token: encWithOldKey };
    decryptSecretsInPlace(broken);
    assert.equal(broken.tg_token, '', 'unreadable secret must degrade to empty string');
  });

  // 🔐 H-2 — "encrypt-on-write" ကို ကွက်လပ် မကျန်စေရ။ settings ထဲ secret key တစ်ခုကို
  // **literal key အမည်ဖြင့်** ရေးသော SQL နေရာတိုင်း `encryptSecret(` ဖြင့် စာဝှက်ရမည်
  // (telegram.js ၏ tg_webhook_secret auto-generate သည် ယခင် raw ရေးခဲ့သည် — 2026-09-29 တွင် ဖမ်းမိ)
  it('H-2 — settings ထဲ secret key ရေးသော နေရာတိုင်း encryptSecret ဖြတ်ရမည်', () => {
    const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
    const files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.name.endsWith('.js')) files.push(full);
      }
    };
    walk(SRC);
    const offenders = [];
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const key of SECRET_KEYS) {
        const re = new RegExp(`VALUES\\s*\\(\\s*'${key}'`, 'g');
        let m;
        while ((m = re.exec(src))) {
          // import line နှင့် comment များကို မရေတွက်ရ — မဟုတ်လျှင် `import { encryptSecret }`
          // (သို့) `encryptSecret()` ကို ရှင်းပြထားသော comment ဖြင့်ပင် pass ဖြစ်နေမည်
          // (mutation test ဖြင့် နှစ်ခါ ဖမ်းခဲ့သည် — 2026-09-29)
          const window = src.slice(Math.max(0, m.index - 700), m.index + 400)
            .split('\n').filter((l) => !/^\s*(import\b|\/\/|\*|\/\*)/.test(l)).join('\n');
          if (!/encryptSecret\s*\(/.test(window)) offenders.push(`${path.relative(SRC, f)} → ${key}`);
        }
      }
    }
    assert.deepEqual(offenders, [], `plaintext ဖြင့် ရေးမိမည့် နေရာ — encryptSecret() ဖြတ်ပါ: ${offenders.join(', ')}`);
  });

  it('SECRET_KEYS covers every settings-table secret (M-5 scope)', () => {
    for (const k of ['smtp_pass', 'mail_api_key', 'tg_token', 'mega_password', 'gemini_api_key', 'zip_password', 'tg_webhook_secret']) {
      assert.ok(SECRET_KEYS.includes(k), `${k} must be encrypted at rest`);
    }
  });

  beforeEach(() => {
    // env key ပြောင်းလဲမှုကို နောက် test မှ မြင်ရအောင် — derive cache reset (test-only hook)
    _resetKeyCacheForTests();
  });
});
