// ============================================================
//  🔐 DB SSL — certificate verification must be ON by default (audit P1 · 2026-12-12)
// ------------------------------------------------------------
//  · local DB (DB_SSL unset / false / off) → false (ယခင်အတိုင်း — local မထိ)
//  · cloud DB (DB_SSL=true / 1 / verify-full / require) →
//    rejectUnauthorized: true (chain + hostname စစ်)
//  · verify-ca → checkServerIdentity no-op (chain စစ် · hostname မစစ်)
//  · custom CA → DB_SSL_CA / DB_SSL_CA_FILE မှ ဖတ်သည်
//  · DB_SSL_INSECURE=1 ကိုယ်တိုင် ဖွင့်မှသာ rejectUnauthorized: false
//  · CA file ဖတ်မရလျှင် throw (fail-closed — insecure သို့ မပြန်ကျ)
//  + source guard — db.js / setup.js / test helpers တွင် ဟောင်း ပုံစံ မကျန်ရ
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pgSslOptions, describePgSslMode } from '../src/lib/dbSsl.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('pgSslOptions — local DB is untouched', () => {
  it('no env → false (local PostgreSQL unchanged)', () => {
    assert.equal(pgSslOptions({}), false);
  });
  it('DB_SSL=false / off / disable → false', () => {
    for (const v of ['false', 'off', 'disable', '0']) {
      assert.equal(pgSslOptions({ DB_SSL: v }), false, `DB_SSL=${v}`);
    }
  });
});

describe('pgSslOptions — cloud DB verifies certificate by default', () => {
  it('DB_SSL=true → rejectUnauthorized: true (no insecure default)', () => {
    const o = pgSslOptions({ DB_SSL: 'true' });
    assert.equal(o.rejectUnauthorized, true);
    assert.equal(o.ca, undefined);
    assert.equal(typeof o.checkServerIdentity, 'undefined');
  });
  it('DB_SSLMODE=verify-full / PGSSLMODE=require → verified SSL', () => {
    assert.equal(pgSslOptions({ DB_SSLMODE: 'verify-full' }).rejectUnauthorized, true);
    assert.equal(pgSslOptions({ PGSSLMODE: 'require' }).rejectUnauthorized, true);
    assert.equal(pgSslOptions({ DB_SSL: '1' }).rejectUnauthorized, true);
  });
  it('DB_SSLMODE has priority over legacy DB_SSL', () => {
    assert.equal(pgSslOptions({ DB_SSL: 'true', DB_SSLMODE: 'disable' }), false);
  });
  it('verify-ca → chain checked, hostname not checked', () => {
    const o = pgSslOptions({ DB_SSLMODE: 'verify-ca' });
    assert.equal(o.rejectUnauthorized, true);
    assert.equal(typeof o.checkServerIdentity, 'function');
    assert.equal(o.checkServerIdentity('anything'), undefined);
  });
  it('custom CA from DB_SSL_CA (escaped) / DB_SSL_CA_FILE', () => {
    const inline = pgSslOptions({ DB_SSL: 'true', DB_SSL_CA: '-----BEGIN X-----\\nLINE2' });
    assert.match(inline.ca, /BEGIN X/);
    assert.match(inline.ca, /LINE2/);

    const tmp = path.join(process.cwd(), 'tmp-db-ssl-ca-test.pem');
    fs.writeFileSync(tmp, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n');
    try {
      const fromFile = pgSslOptions({ DB_SSL: 'true', DB_SSL_CA_FILE: tmp });
      assert.match(fromFile.ca, /TEST/);
    } finally {
      fs.unlinkSync(tmp);
    }
  });
  it('missing CA file → throws (fail-closed, never falls back to insecure)', () => {
    assert.throws(
      () => pgSslOptions({ DB_SSL: 'true', DB_SSL_CA_FILE: 'Z:/__no_such_dir__/ca.pem' }),
      /DB_SSL_CA_FILE/
    );
  });
  it('DB_SSL_INSECURE=1 explicit opt-in → rejectUnauthorized: false', () => {
    const o = pgSslOptions({ DB_SSL: 'true', DB_SSL_INSECURE: '1' });
    assert.equal(o.rejectUnauthorized, false);
    assert.match(describePgSslMode(o), /insecure/);
  });
  it('describePgSslMode labels', () => {
    assert.equal(describePgSslMode(false), 'off (local)');
    assert.equal(describePgSslMode(pgSslOptions({ DB_SSL: 'true' })), 'verify-full');
    assert.equal(describePgSslMode(pgSslOptions({ DB_SSLMODE: 'verify-ca' })), 'verify-ca');
  });
});

describe('source guard — no insecure default remains in app code', () => {
  it('db.js / setup.js / helpers.js use pgSslOptions and contain no rejectUnauthorized: false', () => {
    for (const rel of ['server/src/db.js', 'server/src/setup.js', 'server/test/helpers.js']) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(src, /pgSslOptions\(/, `${rel} must use pgSslOptions`);
      assert.ok(!/rejectUnauthorized:\s*false/.test(src), `${rel} must not contain insecure default`);
    }
  });
});
