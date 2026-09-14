// ============================================================
// 🔐 M-5 — Secrets encryption-at-rest unit tests (lib/secretCrypto.js)
// ============================================================
// · round-trip (hex key + passphrase key)
// · legacy plaintext passthrough (backward compat)
// · double-encrypt guard
// · unique IV per call
// · wrong key → decrypt throws (auth tag)
// · key absent → plaintext passthrough
// · decryptSecretsInPlace — error key → '' (service degrade)
// ============================================================
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  encryptSecret, decryptSecret, decryptSecretsInPlace,
  encryptionKeyConfigured, SECRET_KEYS, _resetKeyCacheForTests,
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

  it('stays backward compatible without a key (plaintext passthrough)', () => {
    delete process.env.SETTINGS_ENCRYPTION_KEY;
    assert.equal(encryptionKeyConfigured(), false);
    assert.equal(encryptSecret('plain-secret'), 'plain-secret', 'no key → plaintext stored');
    assert.equal(decryptSecret('plain-secret'), 'plain-secret');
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
