#!/usr/bin/env node
// ============================================================
//  R11 — settings key guard (settings key နှစ်နေရာ ကွဲခြင်းကို ဖမ်းသည်)
// ------------------------------------------------------------
//  ပြဿနာ — settings key တစ်ခုကို နေရာ ၅ ခုတွင် သီးခြား စာရင်း ရေးထားသည်:
//    ① `server/src/routes/settings.js` → `DEFAULTS` (key + default တန်ဖိုး)
//    ② ထို ဖိုင်၏ `PUBLIC_SETTINGS` (anonymous ကို ပို့သည့် key)
//    ③ `shared/security-settings.js` → `SECURITY_SETTING_DEFAULTS` (superadmin)
//    ④ `server/src/lib/secretCrypto.js` → `SECRET_KEYS` (စာဝှက်ရမည့် key)
//    ⑤ `client/src/**` → `settings.<key>` (UI က ဖတ်သည့် key)
//  တစ်နေရာ ပြောင်း၍ ကျန်တစ်နေရာ မ လိုက်ပြင်လျှင် **တိတ်ဆိတ် ကွဲ** သည် —
//  ဥပမာ `photo_watermark` သည် ② တွင် ပါသော်လည်း ① တွင် မ ရှိခဲ့သဖြင့်
//  public payload ၏ default သည် “undefined” ဖြစ်နေခဲ့သည် (client က `?? '1'` ဖြင့် ဖုံးထား)။
//
//  ဤ guard က စစ်သည် — ① PUBLIC key အားလုံး DEFAULTS ထဲ ရှိ/မ ရှိ
//  ② SECRET key အားလုံး DEFAULTS ထဲ ရှိ (သို့) `KNOWN_OUTSIDE_DEFAULTS` တွင်
//     **အကြောင်းရင်း ပါ** မှတ်ထား/မ ထား ③ SECURITY key သည် DEFAULTS ထဲ ထပ် မ ပါ
//  ④ PUBLIC ထဲ duplicate ⑤ client က ဖတ်သည့် key အားလုံး စာရင်းထဲ ရှိ/မ ရှိ
//
//  သုံးပုံ — `node scripts/check-settings-keys.mjs [--json]`
//  exit — 0 = အောင် · 1 = ကွဲနေသည် (အထက်ပါ ❌ တစ်ခုခု)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * DEFAULTS/SECURITY defaults ကဲ့သို့ object literal မှ key များ ဆွဲသည်
 * (`const X = {` မှ `};` အထိ · တစ်လိုင်း ၁ key ဟု ဆက်ထားသည့် ပုံစံအတိုင်း)
 * @param {string} src — ဖိုင် အပြည့်
 * @param {string} marker — `const DEFAULTS = {` ကဲ့သို့ စတင်သည့် စာသား
 * @returns {Map<string,string>} key → default တန်ဖိုး (source အတိုင်း)
 */
export function parseObjectKeys(src, marker) {
  const out = new Map();
  const at = src.indexOf(marker);
  if (at < 0) return out;
  for (const line of src.slice(at + marker.length).split('\n')) {
    if (/^\};/.test(line)) break;
    const m = line.match(/^\s{2}([A-Za-z0-9_]+):\s*(.*?),?\s*(?:\/\/.*)?$/);
    if (m) out.set(m[1], m[2].trim());
  }
  return out;
}

/** `const X = [ … ];` ထဲက 'key' string များ */
export function parseStringArray(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return [];
  const end = src.indexOf('];', at);
  const seg = src.slice(at, end < 0 ? undefined : end);
  return [...seg.matchAll(/'([A-Za-z0-9_]+)'/g)].map((m) => m[1]);
}

// DEFAULTS ထဲ မ ထည့်ဘဲ ရှိခြင်းကို **တမင်** လက်ခံသည့် key (အကြောင်းရင်း မဖြစ်မနေ ပါရမည်)
export const KNOWN_OUTSIDE_DEFAULTS = {
  zip_password: 'lib/zipPassword.js + routes/backup.js က သာ သိမ်း (settings ဖောင်မှ မ ရေးရ)',
  tg_webhook_secret: 'Telegram webhook register လုပ်စဉ် code က သာ ရေး (settings ဖောင်မထဲ မ ပါ)',
};

// client ကိုယ်တိုင် ဖတ်သည့် `settings.<key>` မှ ဤ အမည်များကို ချန် (settings key မ ဟုတ်)
const CLIENT_KEY_IGNORE = new Set(['i18n']); // `settings.i18n` — JSONB ကော်လံ

/**
 * index တစ်ခုသည် string literal အတွင်း ရှိ/မ ရှိ — quote အတွဲ (င်/မ င်) ရေတွက်၍ ခန့်မှန်းသည်
 * (escape လုပ်ထားသည့် နောက်ခံကို ချန်)။ ဤ guard သည် AST မ သုံးသဖြင့် ဤ ခန့်မှန်းချက်က လုံလောက်သည် —
 * မိမိတို့ ရှာသည့် ပုံစံက `settings.key` (code) ဖြစ်ပြီး၊ စာသားထဲ ပါသည့် mention (documentation
 * string · permission string · comment) ကို ချန်ရန် သာ လိုသည်။
 */
export function insideString(line, idx) {
  const counts = { "'": 0, '"': 0, '`': 0 };
  for (let i = 0; i < idx; i++) {
    const ch = line[i];
    if (!(ch in counts)) continue;
    let slashes = 0;
    for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) slashes++;
    if (slashes % 2 === 0) counts[ch]++;
  }
  return Object.values(counts).some((n) => n % 2 === 1);
}

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git']);

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(js|jsx|mjs)$/.test(p)) acc.push(p);
  }
  return acc;
}

/**
 * repo တစ်ခုလုံးကို ဖတ်ပြီး key စာရင်းများ + ကွဲမှုများ ပြန်သည် (DB/network မ လို)
 * @param {string} root — repo root
 */
// default root — script တည်နေရာမှ (cwd မ ဟုတ်) ⇒ `cd server && npm run settings:audit` ဖြင့်လည် ရ
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function collect(root = REPO_ROOT) {
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
  const settingsSrc = read('server/src/routes/settings.js');

  const defaults = parseObjectKeys(settingsSrc, 'const DEFAULTS = {');
  const publicKeys = parseStringArray(settingsSrc, 'const PUBLIC_SETTINGS = [');
  const security = parseObjectKeys(read('shared/security-settings.js'), 'export const SECURITY_SETTING_DEFAULTS = {');
  const secretKeys = parseStringArray(read('server/src/lib/secretCrypto.js'), 'export const SECRET_KEYS = [');

  const clientKeys = new Map(); // key → ပထမဆုံး တွေ့သည့် ဖိုင်
  for (const f of walk(path.join(root, 'client/src'))) {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      // မိတ္တူ ချန် — `//` မတိုင်ီ စာသား (comment) ထဲက အ mention များ (ဥပမာ `// … settings.marker_color_*`)
      const commentAt = line.indexOf('//');
      // JSX/block comment `{/* … */}` ထဲက အ mention (ဥပမာ `{/* … settings.manage … */}`)
      const blockAt = line.indexOf('/*');
      const blockEnd = blockAt >= 0 ? line.indexOf('*/', blockAt) : -1;
      for (const m of line.matchAll(/\bsettings\.([a-z][A-Za-z0-9_]*)/g)) {
        const name = m[1];
        const before = line[m.index - 1] || '';
        const after = line[m.index + m[0].length] || '';
        if (commentAt >= 0 && commentAt < m.index) continue;
        if (blockAt >= 0 && blockAt < m.index && (blockEnd < 0 || m.index < blockEnd)) continue;
        if (insideString(line, m.index)) continue;      // 'settings.manage' ကဲ့သို့ စာသား (permission/doc) ထဲက mention
        if (before === "'" || before === '"') continue;
        if (after === '(' || after === '_') continue;   // settings.foo( ) · settings.marker_color_${…}
        if (name.length < 3 || CLIENT_KEY_IGNORE.has(name)) continue;
        if (!clientKeys.has(name)) clientKeys.set(name, rel);
      }
    }
  }

  const known = new Set([...defaults.keys(), ...security.keys(), ...publicKeys, ...secretKeys]);
  const violations = [];
  const warnings = [];

  for (const k of publicKeys) {
    if (!defaults.has(k) && !security.has(k)) violations.push({ code: 'public-no-default', key: k, msg: `PUBLIC_SETTINGS ထဲ '${k}' ပါသော်လည်း DEFAULTS တွင် မ ရှိ` });
  }
  const seen = new Set();
  for (const k of publicKeys) {
    if (seen.has(k)) violations.push({ code: 'public-duplicate', key: k, msg: `PUBLIC_SETTINGS ထဲ '${k}' နှစ်ခါ ပါ` });
    seen.add(k);
  }
  for (const k of secretKeys) {
    if (!defaults.has(k) && !KNOWN_OUTSIDE_DEFAULTS[k]) {
      violations.push({ code: 'secret-unregistered', key: k, msg: `SECRET_KEYS ထဲ '${k}' — DEFAULTS တွင်လည်း မ ရှိ၊ KNOWN_OUTSIDE_DEFAULTS တွင်လည်း မ မှတ်ထား` });
    }
  }
  for (const k of security.keys()) {
    if (defaults.has(k)) violations.push({ code: 'security-double-home', key: k, msg: `'${k}' သည် DEFAULTS နှင့် SECURITY_SETTING_DEFAULTS နှစ်နေရာ ပါ` });
  }
  for (const [k, file] of clientKeys) {
    if (!known.has(k)) violations.push({ code: 'client-unknown', key: k, msg: `client (${file}) က settings.${k} ဖတ်သော်လည်း server စာရင်းထဲ မ ရှိ` });
  }
  for (const k of known) if (!clientKeys.has(k)) warnings.push(k);

  return { defaults, publicKeys, security, secretKeys, clientKeys, violations, warnings };
}

function main() {
  const json = process.argv.includes('--json');
  const { defaults, publicKeys, secretKeys, clientKeys, violations, warnings } = collect(REPO_ROOT);

  if (json) {
    console.log(JSON.stringify({ defaults: defaults.size, public: publicKeys.length, secret: secretKeys.length, client: clientKeys.size, violations, warnings: warnings.length }, null, 2));
    process.exit(violations.length ? 1 : 0);
  }

  console.log('🔑 settings key စစ်ဆေးချက်');
  console.log(`   DEFAULTS ${defaults.size} · PUBLIC ${publicKeys.length} · SECRET ${secretKeys.length} · client ${clientKeys.size}`);
  console.log(`   client မ ဖတ်သည့် key ${warnings.length} (ပြဿနာ မ ဟုတ် — အချက်အလက်)`);
  if (!violations.length) {
    console.log('✅ settings key ကွဲမှု မ တွေ့');
    process.exit(0);
  }
  for (const v of violations) console.log(`  ❌ [${v.code}] ${v.msg}`);
  console.log(`❌ ကွဲမှု ${violations.length} ခု — အထက်ပါ key များကို DEFAULTS/PUBLIC/SECRET/client နေရာမှန် တွင် ညှိပါ`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
