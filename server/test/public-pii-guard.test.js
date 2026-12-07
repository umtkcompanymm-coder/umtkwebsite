// ============================================================
// 🔐 H-1 guard — login မလိုသော (public) route များမှ PII မယိုစေရန် static guard
//
// နောက်ခံ — 2026-09-29: `GET /api/public/properties/:id` သည် `SELECT p.*` ဖြင့် ဆွဲခဲ့သဖြင့်
// ဝန်ထမ်းထည့်ထားသော owner_phone · agent_phone · agent_phone2 နှင့် စနစ်တွင်းသူ
// (created_by · updated_by → last_editor_name) သည် anonymous visitor ဆီ ရောက်ခဲ့သည် —
// paid-plan direct-contact gate ကိုပါ ကျော်သွားသည်။ ပြင်ဆင်ချက် (ကော်လံ allow-list) ကို
// `api.test.js` က runtime (payload) မှာ စစ်သည် — ဤ test က **static** ဖြစ်၍ endpoint အသစ်
// (သို့) route အသစ်တွင် ထပ်ဖြစ်ခြင်းကို test DB / browser မလိုဘဲ ဖမ်းသည်။
//
// စည်းမျဉ်း (login မလိုသော route တစ်ခုတွင်) —
//   1) SELECT projection / RETURNING တွင် `*` မသုံးရ (`COUNT(*)` ကဲ့သို့ ကွင်းအတွင်း မပါ)
//   2) SELECT projection တွင် PII ကော်လံ (ဖုန်း · စနစ်တွင်းသူ) မဆွဲရ —
//      ဆွဲလျှင် handler ကိုယ်တိုင် ဗလာလုပ်ကြောင်း (`a.phone = ''`) ရှိရမည်
//      (paid-plan contact gate — runtime တွင် ဖုန်း/email မပြခြင်း)
//   3) projection interpolation (`${…}`) သည် ကော်လံ allow-list ဖြစ်ရမည် —
//      ဖြေရှင်း၍ မရလျှင် (သို့) စာရင်းထဲ PII/`*` ပါလျှင် fail (ကော်လံ အသစ် ထည့်မိလျှင် ဖမ်းမိရန်)
//
// ဤ guard ၏ ပြင်ပ (သီးသန့် ခြေရာခံသည်) —
//   · `?sig=` (HMAC) / session ဖြင့် ကာထားသော `authUnlessSigned` route များ (media document — M-2)
//   · helper call interpolation (`${PHOTOS_COL('m')}`) — ဖြေရှင်း၍ မရ — payload ကို api.test.js စစ်သည်
//   · INSERT … RETURNING list ထဲက PII ကော်လံ (မိမိ တင်လိုက်သည့် data ပြန်ပြခြင်း) — wildcard ဖြင့်သာ ပိတ်သည်
//
// မှတ်ချက် — route ဖိုင်များကို regex/brace-matching ဖြင့် ဖတ်သည် (JS parser မဟုတ်) —
// guard ကိုယ်တိုင် အလုပ်လုပ်နေကြောင်း အောက်တွင် စစ်ထားသည် (file/registration/public အရေအတွက်)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRouteSource } from './routeSource.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROUTES_DIR = path.join(__dirname, '../src/routes');

// auth ကို ကာရံပေးသော middleware (chain ထဲ ပါလျှင် route သည် public မဟုတ်)
// 🆕 `requireSuperAdmin` — ဆူပါ အက်ဒမင် သီးသန့် (routes/security.js · lib/permissions.js)။
//    auth ကာသည် (requireAuth ပြီးမှ ခေါ်သည် · မဝင်ထားလျှင် 401) — ထို့ကြောင့် AUTH_MW ထဲ
const AUTH_MW = new Set(['requireAuth', 'requirePerm', 'requireAgent', 'requireAdmin', 'requireSuperAdmin',
  // 🔐 2026-10-23 ownership — requirePerm ပြီးမှ ခေါ်သည် · req.user မရှိလျှင် 403/404 ဖြင့် ပိတ်သည်
  'requireOwnedProperty']);
// route chain ထဲ တွေ့နိုင်သော်လည်း auth မဟုတ်သည့် `require*` — တွေ့လျှင် ဤစာရင်းထဲ ထည့်ရမည်
const NON_AUTH_REQUIRE = new Set([
  'requireStrongSecret',
  // `deletePropertyGuarded(req, res, row, { requireCode: true })` ၏ **option key** —
  // middleware မဟုတ် (handler ကိုယ်ထဲ ပါသော identifier; scanner က အလွန်အကျွံ ဖမ်းသည်)
  'requireCode',
]);
// session မလိုသော်လည်း HMAC signature ဖြင့် ကာထားသည် — ဤ guard အတွက် public မဟုတ် (M-2 တွင် ခြေရာခံ)
const GATED_MW = new Set(['authUnlessSigned']);

// PII ကော်လံ — ဖုန်း/မိုဘိုင်း (phone · phone2 · owner_phone · agent_phone2 …)
const PII_PHONE_RE = /(^|_)(phone|mobile|tel)\d*$/;
// PII ကော်လံ — စနစ်တွင်းသူ ရည်ညွှန်းချက် (public payload တွင် လုံးဝ မလို)
const PII_COLUMNS = new Set([
  'created_by', 'updated_by', 'deleted_by',
  'last_editor_name', 'created_by_name', 'updated_by_name',
  'password_hash', 'reset_token', 'telegram_link_token', 'totp_secret',
]);

// SQL projection မှ ရပ်တန့်ရန် စာလုံးများ (depth 0)
const STOP_WORDS = ['from', 'where', 'group', 'order', 'limit', 'offset', 'returning', 'union', 'having', 'window', 'fetch', 'on'];

/**
 * wildcard ခြွင်းချက် — ဤစာရင်းထဲက SQL သည် `SELECT *` / `RETURNING *` ဖြစ်သော်လည်း တကယ် မယိုပါ။
 * `match` သည် whitespace ညှိပြီးသား (lowercase) SQL စာသားအပေါ် စစ်သည် ·
 * ခြွင်းချက် ဟောင်းသွားလျှင် (match ရှိတော့မည် မဟုတ်လျှင်) test က fail ဖြစ်၍ စာရင်းမှ ဖျက်ရမည်။
 */
const WILDCARD_EXEMPTIONS = [
  {
    // 🧩 auth.js ကို routes/auth/ ဖိုဒါအဖြစ် ခွဲပြီး (2026-12-02) ⇒ scan အမည်က `auth/*` (ဖိုဒါ ပေါင်းစု)
    file: 'auth/*',
    // login · verify-otp · resend-otp · forgot-password · reset-password · register · /me · telegram webhook —
    // ကိုယ်တိုင် ဖော်ထုတ်နေသော/ချိတ်ဆက်နေသော အကောင့်၏ **ကိုယ်ပိုင် row** ကိုသာ ဖတ်သည်
    // (password_hash · otp_code · locked_until … အားလုံး လိုသည်)။ row ကို တိုက်ရိုက် ပြန်မပို့ပါ —
    // response ကို `safeUser(row)` (သို့) field တစ်ခုချင်းဖြင့် သာ တည်ဆောက်သည်။
    // `users` row တိုက်ရိုက် ယိုခြင်းကို api.test.js (login/register/OTP payload) က စစ်သည်။
    // ⚠️ ဤခြွင်းချက်သည် auth ဖိုဒါ (`auth/*` ပေါင်းစု) အတွက်သာ — `SELECT *`/`RETURNING *` အသစ်
    //    တစ်ခု ထပ်ထည့်လျှင် ဤကွက်လပ်က မဖမ်းတော့ပါ (ဖိုင် တစ်ခုချင်း လက်ဖြင့် ပြန်စစ်ပါ)။
    match: /^(select \* from users\b|insert into users [\s\S]*returning \*)/,
    reason: 'မိမိအကောင့် self-lookup (auth/OTP/စကားဝှက် · register · /me · telegram link) — row ကို safeUser() / field တစ်ခုချင်းဖြင့်သာ ပြန်သည်',
  },
];

// ------------------------------------------------------------
//  Scanner အခြေခံများ (string/comment ကို လေးစားသော depth counter)
// ------------------------------------------------------------

/**
 * comment နှင့် regex literal များကို space ဖြင့် အစားထိုးသည် (လိုင်းနံပါတ် တူညီကျန်စေရန်)။
 * နှစ်မျိုးလုံး လိုသည် — (၁) comment ထဲက `router.get(…)` ကဲ့သို့ အရေးသားကို route အဖြစ် မမှတ်ရ။
 * (၂) regex literal ထဲက ကိုးကားလက္ခဏာ (`/[\s'…]+/`) က ကိုးကားဖွင့်/ပိတ် အရေအတွက် မျှမျှတတ
 * ဖြစ်နေလျှင် နောက်ပိုင်း code/comment အားလုံး လွဲသွားပါသည် (2026-09-29 တွင် public.js ၏
 * `queryTokens` regex က comment ၁၂၇ ကြောင်း မဖျောက်နိုင်တော့ဘဲ အလွတ် pass/fail ဖြစ်ခဲ့သည်)။
 */
function blankComments(src) {
  const out = src.split('');
  const blank = (from, to, keepNewlines) => {
    for (let k = from; k < to; k++) if (!keepNewlines || out[k] !== '\n') out[k] = ' ';
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(src, i); continue; }
    if (c === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      const end = nl === -1 ? src.length : nl;
      blank(i, end, false);
      i = end;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2);
      const end = close === -1 ? src.length : close + 2;
      blank(i, end, true);
      i = end;
      continue;
    }
    if (c === '/' && isRegexStart(src, i)) {
      const end = skipRegex(src, i);
      blank(i, end, false);
      i = end;
      continue;
    }
    i++;
  }
  return out.join('');
}

/** `/` သည် regex အစ ဖြစ်နိုင်သလား (အပိုင်းစား `/` နှင့် ခွဲခြားရန်) */
function isRegexStart(src, i) {
  const before = src.slice(0, i);
  const prev = before.replace(/\s+$/, '').slice(-1);
  if (!prev) return true;
  if ('([{,;=:!&|?+-*%<>~^'.includes(prev)) return true;
  const word = (before.match(/([A-Za-z_$][\w$]*)\s*$/) || [])[1];
  return ['return', 'typeof', 'case', 'in', 'of', 'instanceof', 'new', 'delete', 'void', 'do', 'else', 'yield', 'await'].includes(word);
}

/** regex literal တစ်ခုကို ကျော်ပြီး နောက် index (flags အပါ) */
function skipRegex(src, i) {
  let j = i + 1;
  let inClass = false;
  while (j < src.length) {
    const c = src[j];
    if (c === '\\') { j += 2; continue; }
    if (c === '\n') return i + 1; // regex မဟုတ် (တစ်လိုင်းတည်း ဖြစ်ရမည်)
    if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) { j++; break; }
    j++;
  }
  while (j < src.length && /[a-z]/i.test(src[j])) j++; // flags
  return j;
}

/** string/template တစ်ခုကို ကျော်ပြီး နောက်တစ်လုံး၏ index ကို ပြန်ပေးသည် (template ထဲ `${}` nesting ပါ ကိုင်တွယ်သည်) */
function skipQuoted(src, i) {
  const q = src[i];
  if (q === '`') {
    i++;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') return i + 1;
      if (c === '$' && src[i + 1] === '{') { i = skipBalanced(src, i + 2, '{', '}'); continue; }
      i++;
    }
    return i;
  }
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === q) return i + 1;
    i++;
  }
  return i;
}

/** `i` သည် ဖွင့်ကွင်း ပြီးနောက် index — ကိုက်ညီသော ပိတ်ကွင်းပြီးနောက် index ပြန်ပေးသည် */
function skipBalanced(src, i, open, close) {
  let depth = 1;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(src, i); continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return i + 1; }
    i++;
  }
  return i;
}

/** `(` အထိ index — ကိုက်ညီသော `)` ၏ index (inclusive) · မတွေ့လျှင် -1 */
function callEnd(src, openIdx) {
  let depth = 1;
  let i = openIdx + 1;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(src, i); continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
    i++;
  }
  return -1;
}

/** `;` (depth 0) အထိ — statement တစ်ခု၏ အဆုံး index */
function statementEnd(src, from) {
  let depth = 0;
  let i = from;
  while (i < src.length) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(src, i); continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ';' && depth <= 0) return i;
    i++;
  }
  return src.length;
}

/** စာသားထဲက string literal အားလုံး၏ အတွင်းစာသား (template `${}` အပါ) */
function stringLiterals(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`') {
      const end = skipQuoted(text, i);
      out.push(text.slice(i + 1, end - 1));
      i = end;
      continue;
    }
    i++;
  }
  return out;
}

/** string literal များ ဖယ်ပြီး identifier များ (member access `.x` ကို မယူ) */
function identifiers(text) {
  const cleaned = text.replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g, ' ');
  return [...cleaned.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
}

// ------------------------------------------------------------
//  SQL projection ခွဲထုတ်ခြင်း
// ------------------------------------------------------------

/** `from`/`where`/… ကဲ့သို့ depth 0 အထိ — `from` index (သို့) အဆုံး */
function topLevelStop(s, from) {
  let depth = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(s, i) - 1; continue; }
    if (c === '(') { depth++; continue; }
    if (c === ')') { depth--; continue; }
    if (depth !== 0) continue;
    if (!/[A-Za-z_]/.test(c)) continue;
    if (/[\w$.]/.test(s[i - 1] || '')) continue;
    const w = (s.slice(i, i + 24).match(/^[A-Za-z_]+/) || [''])[0].toLowerCase();
    if (!w || !STOP_WORDS.includes(w)) continue;
    if (/[\w$]/.test(s[i + w.length] || '')) continue;
    return i;
  }
  return s.length;
}

/** SQL ထဲက SELECT projection (မရှိလျှင် null) */
function selectProjection(sql) {
  const m = /\bselect\b/i.exec(sql);
  if (!m) return null;
  const start = m.index + 6;
  return sql.slice(start, topLevelStop(sql, start));
}

/** SQL ထဲက RETURNING projection (မရှိလျှင် null) */
function returningProjection(sql) {
  const m = /\breturning\b/i.exec(sql);
  if (!m) return null;
  const start = m.index + 9;
  return sql.slice(start, topLevelStop(sql, start));
}

/** projection ထဲ depth 0 တွင် ရှိသော `*` (COUNT(*) ကဲ့သို့ ကွင်းအတွင်း မပါ) */
function hasTopLevelStar(proj) {
  let depth = 0;
  for (let i = 0; i < proj.length; i++) {
    const c = proj[i];
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(proj, i) - 1; continue; }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '*' && depth === 0) return true;
  }
  return false;
}

/** projection ထဲ depth 0 တွင် ရှိသော ကော်လံ/alias များ */
function topLevelColumns(proj) {
  const out = [];
  let depth = 0;
  let buf = '';
  const flush = () => { if (buf.trim()) out.push(buf.trim()); buf = ''; };
  for (let i = 0; i < proj.length; i++) {
    const c = proj[i];
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(proj, i) - 1; continue; }
    if (c === '(') { depth++; continue; }
    if (c === ')') { depth--; continue; }
    if (depth !== 0) continue;
    if (c === ',') { flush(); continue; }
    buf += c;
  }
  flush();
  return out;
}

/** projection ထဲ depth 0 တွင် ရှိသော `${…}` expression များ */
function topLevelInterpolations(proj) {
  const out = [];
  let depth = 0;
  for (let i = 0; i < proj.length; i++) {
    const c = proj[i];
    if (c === "'" || c === '"') { i = skipQuoted(proj, i) - 1; continue; }
    if (c === '(') { depth++; continue; }
    if (c === ')') { depth--; continue; }
    if (depth === 0 && c === '$' && proj[i + 1] === '{') {
      const end = skipBalanced(proj, i + 2, '{', '}');
      out.push(proj.slice(i + 2, end - 1).trim());
      i = end - 1;
    }
  }
  return out;
}

// ------------------------------------------------------------
//  ကော်လံ allow-list (const) ဖြေရှင်းခြင်း
// ------------------------------------------------------------

/** `const NAME = …;` ၏ ညာဘက် expression (မတွေ့လျှင် null) */
function constExpr(src, name) {
  const re = new RegExp(`(?:^|[\\s;{}])(?:const|let|var)\\s+${name}\\s*=`);
  const m = re.exec(src);
  if (!m) return null;
  const start = m.index + m[0].length;
  return src.slice(start, statementEnd(src, start));
}

/**
 * ကော်လံ စာရင်း const တစ်ခုကို token များအဖြစ် ဖြေရှင်းသည် —
 * array literal (`['id','code']`)၊ `.map(…).join(…)` chain၊ string const (`'a, b'`) အားလုံး ကိုင်တွယ်သည်။
 * ဖြေရှင်း၍ မရလျှင် null (ခေါ်သူက `unresolved` အဖြစ် သတ်မှတ်သည်)။
 */
function resolveTokens(src, name, seen = new Set()) {
  if (seen.has(name)) return [];
  seen.add(name);
  const expr = constExpr(src, name);
  if (!expr) return null;
  const tokens = [];
  for (const lit of stringLiterals(expr)) tokens.push(...lit.split(/[,\s]+/).filter(Boolean));
  for (const id of identifiers(expr)) {
    if (id === name || id.length < 2) continue; // `c` ကဲ့သို့ arrow param များ
    const sub = resolveTokens(src, id, seen);
    if (sub) tokens.push(...sub);
  }
  return tokens;
}

// ------------------------------------------------------------
//  Route တစ်ခုချင်း ခွဲထုတ် + အမျိုးအစားခွဲခြင်း
// ------------------------------------------------------------

// 🧩 R10 (2026-12-01) — `public.js` · `admin.js` · `properties.js` ကို `<name>/` သို့ ခွဲပြီး ⇒
// sub-directory ထဲက route ဖိုင်များကိုပါ စစ်ရသည် (`public/media.js` စသည့် relative path)
// `properties/` · `public/` · `admin/` ကဲ့သို့ ခွဲထားသည့် အစုများကို **မူလ ဖိုင် တစ်ခုအလား**
// ပေါင်းစစ်သည် (`<name>/*` ဟု အမည်တပ်) — projection/interpolation ဖြေရှင်းမှု
// (constant + query က ဖိုင် မတူတော့ဘဲ ကွဲနေလျှင် မဖြေရှင်းနိုင်) မူလအတိုင်း အလုပ်လုပ်ရန်
const FILES = fs.readdirSync(ROUTES_DIR, { withFileTypes: true }).flatMap((e) => {
  if (e.isDirectory()) return [`${e.name}/*`];
  return e.name.endsWith('.js') ? [e.name] : [];
}).sort();

function lineOf(src, idx) {
  return src.slice(0, idx).split('\n').length;
}

function mwNames(text) {
  return identifiers(text.split('(').slice(1).join('('));
}

function analyzeFile(file) {
  const src = blankComments(file.endsWith('/*')
    ? readRouteSource(file.slice(0, -2))
    : fs.readFileSync(path.join(ROUTES_DIR, file), 'utf8'));
  const routers = new Set(['router']);
  for (const m of src.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*Router\s*\(\s*\)/g)) routers.add(m[1]);

  // registration (`router.get('/x', …)` / `serveRoutes.use(…)`) အားလုံး
  const regs = [];
  const re = /([A-Za-z_$][\w$]*)\s*\.\s*(get|post|put|patch|delete|options|all|use)\s*\(/g;
  let m;
  while ((m = re.exec(src))) {
    if (!routers.has(m[1])) continue;
    const openIdx = m.index + m[0].length - 1;
    const end = callEnd(src, openIdx);
    if (end === -1) continue;
    regs.push({ obj: m[1], method: m[2], start: m.index, text: src.slice(m.index, end + 1) });
  }

  // `router.use(requireAuth…)` — ထို index နောက်ပိုင်း route များသာ ကာထားသည်
  const protectedFrom = new Map();
  const gatedFrom = new Map();
  const seenRequire = new Set();
  for (const r of regs) {
    for (const id of mwNames(r.text)) if (/^require[A-Z]/.test(id)) seenRequire.add(id);
    if (r.method !== 'use') continue;
    const names = mwNames(r.text);
    const setMin = (map) => { const cur = map.get(r.obj); if (cur === undefined || r.start < cur) map.set(r.obj, r.start); };
    if (names.some((n) => AUTH_MW.has(n))) setMin(protectedFrom);
    if (names.some((n) => GATED_MW.has(n))) setMin(gatedFrom);
  }

  const pub = [];
  for (const r of regs) {
    if (r.method === 'use') continue;
    if (mwNames(r.text).some((n) => AUTH_MW.has(n))) continue; // route ကိုယ်တိုင် ကာထားသည်
    const pf = protectedFrom.get(r.obj);
    if (pf !== undefined && r.start > pf) continue; // router-level requireAuth အောက်
    const gf = gatedFrom.get(r.obj);
    if (gf !== undefined && r.start > gf) continue; // HMAC `?sig=` gate (M-2 — သီးသန့်)
    pub.push({ ...r, line: lineOf(src, r.start) });
  }

  return { file, src, regs, pub, seenRequire };
}

const ANALYZED = FILES.map(analyzeFile);

// ------------------------------------------------------------
//  violation စုဆောင်းခြင်း
// ------------------------------------------------------------

const violations = [];
const exemptionHits = new Map(WILDCARD_EXEMPTIONS.map((e) => [e, 0]));

const isPiiColumn = (col) => PII_PHONE_RE.test(col) || PII_COLUMNS.has(col);
/** PII ကော်လံ တစ်ခုကို handler ကိုယ်တိုင် ဗလာလုပ်ထားသလား — `a.phone = ''` ကဲ့သို့ */
const isBlanked = (text, col) => new RegExp(`\\.\\s*${col}\\s*=\\s*(''|""|null)`).test(text);
const isExempt = (file, sql) => {
  const norm = sql.replace(/\s+/g, ' ').trim().toLowerCase();
  for (const e of WILDCARD_EXEMPTIONS) {
    if (e.file === file && e.match.test(norm)) { exemptionHits.set(e, exemptionHits.get(e) + 1); return true; }
  }
  return false;
};

for (const { file, src, pub } of ANALYZED) {
  for (const reg of pub) {
    for (const sql of stringLiterals(reg.text)) {
      if (!/\bselect\b/i.test(sql) && !/\breturning\b/i.test(sql)) continue;
      const normSql = sql.replace(/\s+/g, ' ').trim();
      const add = (kind, column, via) => violations.push({
        file, line: reg.line, method: reg.method.toUpperCase(), path: reg.text.slice(0, 60).match(/\((['"`])([^'"`]*)\1/)?.[2] || '',
        kind, column, via, sql: normSql,
      });

      for (const [phase, proj] of [['select', selectProjection(sql)], ['returning', returningProjection(sql)]]) {
        if (!proj) continue;
        if (hasTopLevelStar(proj)) { add('wildcard', null, phase === 'returning' ? 'RETURNING *' : 'SELECT *'); continue; }
        if (phase === 'returning') continue; // RETURNING list ထဲက PII — မိမိ data (အထက်တွင် ရှင်းပြထား)
        for (const col of topLevelColumns(proj)) {
          const base = col.split(/\s+as\s+/i)[0].trim().split('.').pop();
          const alias = (col.split(/\s+as\s+/i)[1] || '').trim();
          for (const name of [base, alias].filter(Boolean)) {
            if (isPiiColumn(name) && !isBlanked(reg.text, name)) add('pii', name, `SELECT ${name}`);
          }
        }
        for (const expr of topLevelInterpolations(proj)) {
          if (/^[A-Za-z_$][\w$]*\s*\(/.test(expr)) continue; // helper call — ဖြေရှင်း၍ မရ (api.test.js စစ်သည်)
          const names = /^[A-Za-z_$][\w$]*$/.test(expr) ? [expr] : identifiers(expr);
          const tokens = [];
          for (const n of names) { const t = resolveTokens(src, n); if (t) tokens.push(...t); }
          if (!tokens.length) { add('unresolved', null, `SELECT \${${expr}}`); continue; }
          for (const t of tokens) {
            if (/\*/.test(t)) add('wildcard', null, `${expr} → ${t}`);
            for (const id of t.match(/[A-Za-z_][\w$]*/g) || []) {
              if (isPiiColumn(id) && !isBlanked(reg.text, id)) add('pii', id, `${expr} → ${id}`);
            }
          }
        }
      }
    }
  }
}

for (const v of violations) if (v.kind === 'wildcard' && isExempt(v.file, v.sql)) v.exempted = true;

const active = violations.filter((v) => !v.exempted);
const byKind = (k) => active.filter((v) => v.kind === k);
const show = (list) => list.map((v) => `${v.file}:${v.line} [${v.method} /api/${v.path}] ${v.via}`).join('\n  ');

// ============================================================
//  Tests
// ============================================================

describe('H-1 — လုံခြုံရေး: login မလိုသော route များမှ PII / wildcard guard (static)', () => {
  it('guard ကိုယ်တိုင် အလုပ်လုပ်နေသည် (scanner ပျက်လျှင် အလွတ် pass မဖြစ်စေရ)', () => {
    assert.ok(FILES.length >= 25, `route ဖိုင် ရှာမတွေ့သလောက် (${FILES.length})`);
    const regs = ANALYZED.reduce((n, a) => n + a.regs.length, 0);
    const pub = ANALYZED.reduce((n, a) => n + a.pub.length, 0);
    assert.ok(regs >= 150, `route registration ရှာမတွေ့သလောက် (${regs})`);
    assert.ok(pub >= 10, `public route ရှာမတွေ့သလောက် (${pub}) — auth အမျိုးအစားခွဲခြင်း ပျက်နေသည်`);
    // public ဖြစ်ရမည့် ဖိုင် (H-1 ၏ အိမ်) — မပါလျှင် အမျိုးအစားခွဲခြင်း လွဲနေသည်
    // 🧩 R10 — `public.js` သည် `public/*.js` များအဖြစ် ခွဲထားသဖြင့် ပေါင်းရေတွက်သည်
    const pubDir = ANALYZED.filter((x) => x.file.startsWith('public/')).reduce((n, a) => n + a.pub.length, 0);
    assert.ok(pubDir >= 3, `public/ တွင် public route နည်းလွန်းသည် (${pubDir})`);
    const authFile = ANALYZED.find((x) => x.file === 'auth/*');
    assert.ok(authFile.pub.length >= 3, `auth.js တွင် public route နည်းလွန်းသည် (${authFile.pub.length})`);
  });

  it('route chain ထဲက `require*` middleware တိုင်း အမျိုးအစား သတ်မှတ်ထားရမည် (guard မျက်စိကွယ် မကျစေရ)', () => {
    const seen = new Set();
    for (const a of ANALYZED) for (const id of a.seenRequire) seen.add(id);
    const unknown = [...seen].filter((id) => !AUTH_MW.has(id) && !NON_AUTH_REQUIRE.has(id));
    assert.deepEqual(unknown, [], `middleware အသစ် — AUTH_MW (auth ကာသည်) သို့မဟုတ် NON_AUTH_REQUIRE တွင် ထည့်ပါ: ${unknown.join(', ')}`);
  });

  it('login မလိုသော route တွင် `SELECT *` / `RETURNING *` မရှိရ (ကော်လံ allow-list သာ)', () => {
    assert.deepEqual(byKind('wildcard'), [], `wildcard projection — ကော်လံ allow-list သုံးပါ (သို့) WILDCARD_EXEMPTIONS တွင် အကြောင်းရင်းနှင့် ထည့်ပါ:\n  ${show(byKind('wildcard'))}`);
  });

  it('login မလိုသော route တွင် PII ကော်လံ မဆွဲရ (handler ကိုယ်တိုင် ဗလာလုပ်ထားလျှင် ခွင့်ပြု)', () => {
    assert.deepEqual(byKind('pii'), [], `PII ကော်လံ public projection ထဲ — ဖျောက်ပါ / contact gate ဖြင့် ဗလာလုပ်ပါ:\n  ${show(byKind('pii'))}`);
  });

  it('ကော်လံ allow-list interpolation များကို ဖြေရှင်းနိုင်ရမည် (ကော်လံ အသစ် ထည့်မိလျှင် ဖမ်းမိရန်)', () => {
    assert.deepEqual(byKind('unresolved'), [], `projection interpolation ကို static ဖြင့် ဖြေရှင်း၍ မရ — ကော်လံ allow-list (array const) သုံးပါ:\n  ${show(byKind('unresolved'))}`);
  });

  it('wildcard ခြွင်းချက် စာရင်း ဟောင်းမသွားရ (match မရှိတော့လျှင် ဖျက်ရမည်)', () => {
    const stale = WILDCARD_EXEMPTIONS.filter((e) => !(exemptionHits.get(e) > 0));
    assert.deepEqual(stale.map((e) => `${e.file} → ${e.match}`), [], 'ခြွင်းချက် စာရင်းထဲက entry များ မည်သည့် `SELECT *` နှင့်မှ မကိုက်တော့ပါ — ဖျက်ပါ');
  });
});
