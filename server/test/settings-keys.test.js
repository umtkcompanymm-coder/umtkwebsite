// ============================================================
//  R11 — settings key guard ၏ ကိုယ်တိုင် စမ်းသပ်ချက် (DB မ လို)
// ------------------------------------------------------------
//  ① repo တကယ် အောင်ရမည် (ကွဲမှု 0)
//  ② guard က တကယ် ဖမ်းနိုင်/မ နိုင် — fixture repo တစ်ခု ဖန်တီး၍ ကွဲမှု ၅ မျိုးလုံး ထွက်/မ ထွက် စစ်
//     (ဤ ② မရှိလျှင် guard က “အလွတ် pass” ဖြစ်နေသည်ကို မ သိနိုင်)
// ============================================================
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect, parseObjectKeys, parseStringArray, KNOWN_OUTSIDE_DEFAULTS } from '../../scripts/check-settings-keys.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** fixture repo ဖန်တီး — ကွဲမှု ငါးမျိုးလုံး ပါသည် */
function makeFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settings-keys-'));
  const write = (rel, body) => {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, body);
  };
  write('server/src/routes/settings.js', [
    'const DEFAULTS = {',
    "  a_key: '1',  // comment",
    "  b_key: 'x',",
    '};',
    'const PUBLIC_SETTINGS = [',
    "  'a_key', 'ghost_public', 'a_key',",
    '];',
  ].join('\n'));
  write('shared/security-settings.js', [
    'export const SECURITY_SETTING_DEFAULTS = {',
    "  a_key: '1',",
    "  sec_key: '2',",
    '};',
  ].join('\n'));
  write('server/src/lib/secretCrypto.js', [
    'export const SECRET_KEYS = [',
    "  'b_key', 'hidden_secret',",
    '];',
  ].join('\n'));
  write('client/src/App.jsx', [
    "const s = settings.a_key;",
    "const t = settings.ghost_client;",
    "const perm = 'settings.manage';", // permission string — settings key မ ဟုတ်
    "const ui = <div>{/* settings.manage ခွင့် လိုသည် */}</div>;", // JSX comment — ချန်ရမည်
  ].join('\n'));
  return dir;
}

test('① repo — settings key ကွဲမှု မရှိ', () => {
  const r = collect(ROOT);
  assert.deepEqual(r.violations, [], 'ကွဲမှု တွေ့သည်: ' + JSON.stringify(r.violations, null, 2));
  assert.ok(r.defaults.size >= 90, `DEFAULTS key ${r.defaults.size} — နည်းလွန်း (parse ကျ?)`);
  assert.ok(r.publicKeys.length >= 40, `PUBLIC key ${r.publicKeys.length} — နည်းလွန်း`);
  assert.ok(r.clientKeys.size >= 30, `client key ${r.clientKeys.size} — နည်းလွန်း`);
});

test('① repo — secret အားလုံး DEFAULTS သို့မဟုတ် KNOWN_OUTSIDE_DEFAULTS တွင် ရှိ', () => {
  const r = collect(ROOT);
  for (const k of r.secretKeys) {
    assert.ok(r.defaults.has(k) || KNOWN_OUTSIDE_DEFAULTS[k], `SECRET_KEYS '${k}' သည် မည်သည့် စာရင်းတွင်မှ မ ရှိ`);
  }
  for (const [k, why] of Object.entries(KNOWN_OUTSIDE_DEFAULTS)) {
    assert.ok(typeof why === 'string' && why.length > 10, `KNOWN_OUTSIDE_DEFAULTS['${k}'] တွင် အကြောင်းရင်း မ ရှိ`);
  }
});

test('② fixture — guard က ကွဲမှု ၅ မျိုးလုံး ဖမ်းသည်', () => {
  const dir = makeFixture();
  const r = collect(dir);
  const codes = r.violations.map((v) => v.code).sort();
  assert.deepEqual(codes, ['client-unknown', 'public-duplicate', 'public-no-default', 'secret-unregistered', 'security-double-home'].sort());
  assert.ok(r.violations.some((v) => v.key === 'ghost_public'));
  assert.ok(r.violations.some((v) => v.key === 'ghost_client'));
  // 'settings.manage' (permission string) သည် client key အဖြစ် မ ရေတွက်ရ
  assert.ok(!r.clientKeys.has('manage'), "permission string 'settings.manage' ကို settings key အဖြစ် မှားဖမ်းနေသည်");
  fs.rmSync(dir, { recursive: true, force: true });
});

test('parse — object literal key များ နှင့် array string များ', () => {
  const src = "const DEFAULTS = {\n  k1: 'v',  // c\n  k2: 2,\n};\nconst L = [\n  'a', 'b',\n];\n";
  const o = parseObjectKeys(src, 'const DEFAULTS = {');
  assert.deepEqual([...o.keys()], ['k1', 'k2']);
  assert.deepEqual(parseStringArray(src, 'const L = ['), ['a', 'b']);
});
