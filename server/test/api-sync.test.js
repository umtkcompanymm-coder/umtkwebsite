// ============================================================
//  API sync guard — client ခေါ်သော `/api/...` path ↔ server mount ထားသော route
//
//  Client တွင် `/api/foo` လို့ ရေးထားပြီး server က မရှိတော့လျှင် (အမည်ပြောင်း / ဖျက် /
//  mount လုပ်ဖို့ မေ့) browser တွင် **404** ဖြစ်သည် — စာမျက်နှာတစ်ခုကို လက်ဖြင့် နှိပ်
//  စမ်းမှသာ ပေါ်တတ်သည်။ ဤ test က static ဖြင့် ဖမ်းသည် —
//    (၁) client ရဲ့ /api path တိုင်း server တွင် တကယ်ရှိရမည် (path level)
//    (၂) method ကို တိကျစွာ သိနိုင်သည့် call (`api.get/post/put/patch/del/upload` ·
//        `downloadWithAuth`) တွင် method လည်း ကိုက်ရမည် (ဥပမာ client PUT · server POST → 404)
//
//  ဘယ်လို ရှာသလဲ —
//   · server: index.js ၏ `app.use('/api/x', binding)` မှ mount prefix ရယူပြီး
//     route ဖိုင်တိုင်း၏ `Router()` variable (default/named export အလိုက်) ကို ချိတ်ကာ
//     `<router>.<method>('<path>')` များကို prefix ဖြင့် ပေါင်းသည် (nested mount မရှိပါ)
//   · client: quote/template literal တိုင်းကို mini-lexer ဖြင့် ဖတ်သည် (`${...}` အတွင်း
//     nested template/string ပါ ကျော်နိုင်ရန်) — `?query` ကို ဖြတ်၊ segment ဖြစ်သော
//     `${...}` ကို wildcard၊ segment အလယ်တွင် ကပ်နေသော `${...}` (query suffix) ကို ဖယ်
//
//  မစစ်သော အရာများ (ရည်ရွယ်ချက်ရှိစွာ) —
//   · client ရဲ့ test/mock ဖိုင်များ (`*.test.jsx`, `__tests__/`, `src/test/`) — MSW mock များ
//     တွင် `/api/properties/:id` ကဲ့သို့ mock-param syntax ရှိသဖြင့် false positive ဖြစ်စေသည်
//   · server route ကို client မခေါ်ခြင်း (webhook · email link · မည့်သည့်) — မှားမှားဖြစ်စရာ
//
//  သိထားရမည့် ကန့်သတ်ချက် —
//   · `/api/favorites/merge` ကဲ့သို့ call တစ်ခုတွင် **param တူ** (`/api/favorites/:id`)
//     ရှိလျှင် path အဆင့်စစ်ဆေးချက် (wildcard) က ဖြတ်သွားနိုင်သည် — method တူလျှင်
//     မမိတော့ပါ။ ၎င်းကို method test က အများအားဖြင့် ဖမ်းသည် (အမည်ပြောင်းလျှင်
//     method မတူတတ်)။ တိကျမှုလိုလျှင် route ကို မဖျက်ဘဲ mount ကို ဖျက်စစ်ပါ —
//     ထိုအခါ `wiring-sync.test.js` က ဖမ်းသည်။
//   · nested mount (`app.use('/api/a', r)` အတွင်းမှ `r.use('/b', …)`) ကို မလိုက်ပါ
//     (လက်ရှိ codebase တွင် မရှိ — ၎င်းတို့ ပေါ်လာလျှင် route များ လွတ်မည်)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_SRC = path.join(__dirname, '../../client/src');
const SERVER_SRC = path.join(__dirname, '../src');
const ID = '[A-Za-z0-9_$]+';
const BS = '\\';

function walkJs(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules') continue;
      walkJs(full, out);
    } else if (/\.(js|jsx|mjs)$/.test(e.name)) {
      out.push(full);
    }
  }
  return out;
}

// ============================================================
//  Comment ဖယ်ရှားခြင်း — string/template literal ကို မထိခိုက်ဘဲ
//
//  နှစ်ဖက်လုံးအတွက် မရှိမဖြစ် —
//   · client: `// '/api/old'` ကဲ့သို့ comment ထဲက path ကို "call" ထင်လျှင်
//     guard က အလွယ်တကူ မှားသည် (false positive)
//   · server: comment ချထားသော `// app.use('/api/x', …)` ကို mount ထင်လျှင်
//     client ရဲ့ 404 ကို ဖုံးကွယ်သည် (false negative — ပို အန္တရာယ်များ)
//
//  `readLiteral` ဖြင့် string ကို ကျော်သဖြင့် `'https://…'` ထဲက `//` မဖျက်ခံရပါ၊
//  regex literal (`/https?:\/\//`) ကိုပါ backslash-heuristic ဖြင့် ခွဲထုတ်သည်။
//  Comment ကို whitespace ဖြင့် အစားထိုးသဖြင့် offset/line မပြောင်း။
// ============================================================
function stripCommentsStrict(src) {
  const chars = src.split('');
  const blank = (from, to) => {
    for (let k = from; k < to && k < chars.length; k++) chars[k] = ' ';
  };
  let i = 0;
  let prev = '';
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'" || c === '`') {
      i = readLiteral(src, i).end + 1;
      prev = 'v';
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      let j = i;
      while (j < src.length && src[j] !== '\n') j++;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const j = end === -1 ? src.length : end + 2;
      blank(i, j);
      i = j;
      continue;
    }
    // regex literal (`/…/`) — `=` `(` `,` စသည့် အရှေ့က ``//`` ဖြင့် မှားမဖျက်ရန်
    if (c === '/' && /[([{,;:!&|?=+\-*%~^<>]/.test(prev) && src[i + 1] !== ' ') {
      let j = i + 1;
      let inClass = false;
      while (j < src.length) {
        const d = src[j];
        if (d === BS) { j += 2; continue; }
        if (d === '\n') break;
        if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) break;
        j++;
      }
      i = j + 1;
      prev = 'v';
      continue;
    }
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return chars.join('');
}

// ============================================================
//  Server — mount ထားသော route များ
// ============================================================
function serverRoutes() {
  const idx = stripCommentsStrict(fs.readFileSync(path.join(SERVER_SRC, 'index.js'), 'utf8'));

  // app.use('/api/x', localBinding) → localBinding ၏ prefix
  const prefixByLocal = new Map();
  for (const m of idx.matchAll(/app\.use\(\s*['"](\/api[^'"]*)['"]\s*,\s*([A-Za-z0-9_$]+)/g)) {
    prefixByLocal.set(m[2], m[1]);
  }

  // route ဖိုင် → (exported name → prefix)
  const exportsByFile = new Map();
  for (const m of idx.matchAll(/import\s+([^;]*?)\s+from\s*['"](\.\/routes\/[^'"]+)['"]/g)) {
    const file = m[2].replace('./', '');
    const clause = m[1];
    const named = /\{([^}]*)\}/.exec(clause);
    const defPart = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
    const set = exportsByFile.get(file) || new Map();
    const add = (exported, local) => {
      if (prefixByLocal.has(local)) set.set(exported, prefixByLocal.get(local));
    };
    if (defPart) add('default', defPart);
    if (named) {
      for (const part of named[1].split(',')) {
        const t = part.trim();
        if (!t) continue;
        const as = new RegExp(`^(${ID})\\s+as\\s+(${ID})$`).exec(t);
        if (as) add(as[1], as[2]);
        else add(t, t);
      }
    }
    exportsByFile.set(file, set);
  }

  // 🧩 R9 (2026-12-01) — nested mount: `routes/properties/index.js` က sub-router များကို
  // တူညီေသာ prefix ဖြင့် `router.use(x)` လုပ်သည်။ မူလ scanner က index.js မှ တိုက်ရိုက်
  // mount များသာ သိသဖြင့် — ဖိုင် တစ်ခုချင်းစီ၏ prefix ကို အထပ်လိုက် ဖြန့်ပေးသည်။
  const prefixByFile = new Map();
  for (const [file, set] of exportsByFile) for (const p of set.values()) prefixByFile.set(file, p);
  const routeFiles = walkJs(path.join(SERVER_SRC, 'routes'));
  for (let depth = 0; depth < 5; depth++) {
    let changed = false;
    for (const full of routeFiles) {
      const rel = path.relative(SERVER_SRC, full).split(path.sep).join('/');
      const parentPrefix = prefixByFile.get(rel);
      if (!parentPrefix) continue;
      const src = stripCommentsStrict(fs.readFileSync(full, 'utf8'));
      // shim/re-export ဖိုင် (`export { default } from './properties/index.js'`) — Router မရှိလျှင်
      // ေပြာင်းထားသည့် ဖိုင်ကို တူညီေသာ prefix ဖြင့် ဆက်တပ်သည်ဟု မှတ်သည်
      if (!/Router\s*\(\s*\)/.test(src)) {
        for (const m of src.matchAll(new RegExp(`from\\s+['"](\\.[^'"]+)['"]`, 'g'))) {
          const childRel = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
          if (prefixByFile.has(childRel)) continue;
          prefixByFile.set(childRel, parentPrefix);
          changed = true;
        }
        continue;
      }
      const localToRel = new Map();
      for (const m of src.matchAll(new RegExp(`import\\s+(${ID})\\s+from\\s+['"](\\.[^'"]+)['"]`, 'g'))) {
        localToRel.set(m[1], path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[2])));
      }
      for (const m of src.matchAll(new RegExp(`router\\s*\\.\\s*use\\(\\s*(${ID})`, 'g'))) {
        const childRel = localToRel.get(m[1]);
        if (!childRel || prefixByFile.has(childRel)) continue;
        prefixByFile.set(childRel, parentPrefix);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // route ဖိုင် တိုင်း — export လုပ်ထားသည့် Router variable မှ methods/paths စုသည်
  const entries = [];
  const filesWithRoutes = new Set();
  for (const full of walkJs(path.join(SERVER_SRC, 'routes'))) {
    const rel = path.relative(SERVER_SRC, full).split(path.sep).join('/');
    const src = stripCommentsStrict(fs.readFileSync(full, 'utf8'));
    const routerVars = new Set();
    for (const m of src.matchAll(new RegExp(`(?:export\\s+)?const\\s+(${ID})\\s*=\\s*(?:express\\.)?Router\\(\\)`, 'g'))) {
      routerVars.add(m[1]);
    }
    if (!routerVars.size) continue;
    const defVar = (new RegExp(`export\\s+default\\s+(${ID})`).exec(src) || [])[1];
    const namedVars = new Set();
    for (const m of src.matchAll(new RegExp(`export\\s+const\\s+(${ID})\\s*=\\s*(?:express\\.)?Router\\(\\)`, 'g'))) {
      namedVars.add(m[1]);
    }
    // တစ်ဖိုင်လုံးတွင် router variable ၂ ခု (ဥပမာ `liveChat.js` — default + publicChatRoutes)
    // ရှိနိုင်သဖြင့် export တစ်ခုချင်းစီ → (variable, prefix) တွဲများ ဖြင့် စစ်သည်
    const pairs = [];
    for (const [exported, prefix] of exportsByFile.get(rel) || new Map()) {
      pairs.push({ v: exported === 'default' ? (defVar || 'router') : (namedVars.has(exported) ? exported : null), prefix });
    }
    // nested mount ဖြင့် prefix ရသည့် ဖိုင် (properties/ sub-router) — export မဖြစ်လျှင်လည်း စစ်သည်
    const nestedPrefix = prefixByFile.get(rel);
    if (!pairs.length && nestedPrefix) for (const v of routerVars) pairs.push({ v, prefix: nestedPrefix });
    if (!pairs.length) continue;
    for (const { v, prefix } of pairs) {
      if (!v || !routerVars.has(v)) continue;
      const re = new RegExp(`${v}\\s*\\.\\s*(get|post|put|patch|delete|all)\\(\\s*['"\`]([^'"\`]*)`, 'g');
      for (const m of src.matchAll(re)) {
        entries.push({
          method: m[1].toUpperCase(),
          path: (prefix + m[2]).replace(/\/$/, ''),
          file: rel,
        });
      }
      filesWithRoutes.add(rel);
    }
  }

  // `index.js` ထဲ တိုက်ရိုက် သတ်မှတ်သည့် route (`app.get('/api/health', …)`) — မူလ scanner က
  // `routes/` သာ ဖတ်သဖြင့် လွတ်ခဲ့သည် (2026-12-01 တွင် ဖမ်းမိ) ⇒ ဤနေရာတွင် ထည့်သည်
  for (const m of idx.matchAll(/app\.\s*(get|post|put|patch|delete|all)\(\s*['"](\/api[^'"]*)['"]/g)) {
    entries.push({ method: m[1].toUpperCase(), path: m[2].replace(/\/$/, ''), file: 'index.js' });
  }
  return { entries, filesWithRoutes };
}

// ============================================================
//  Client — ခေါ်သော `/api/...` path များ
// ============================================================
/** quote/template literal တစ်ခုကို ဖတ် — `${...}` အတွင်း nested literal များကို ကျော်နိုင်သည် */
function readLiteral(src, i) {
  const quote = src[i];
  let j = i + 1;
  let raw = '';
  while (j < src.length) {
    const c = src[j];
    if (c === BS) {
      raw += src[j + 1] || '';
      j += 2;
      continue;
    }
    if (c === quote) return { raw, end: j };
    if (quote === '`' && c === '$' && src[j + 1] === '{') {
      let depth = 1;
      let k = j + 2;
      while (k < src.length && depth > 0) {
        const ch = src[k];
        if (ch === BS) { k += 2; continue; }
        if (ch === '{') depth++;
        else if (ch === '}') depth--;
        else if (ch === '\'' || ch === '"' || ch === '`') k = readLiteral(src, k).end;
        k++;
      }
      raw += '${*}';
      j = k;
      continue;
    }
    raw += c;
    j++;
  }
  return { raw, end: j };
}

/** template interpolation ကို ဖယ်/အစားထိုးပြီး နှိုင်းယှဉ်နိုင်သော path ဖန်တီးသည် */
function normalizePath(raw) {
  let out = '';
  let i = 0;
  while (i < raw.length) {
    if (raw[i] === '$' && raw[i + 1] === '{') {
      // segment အလယ်တွင် ကပ်နေလျှင် (query string suffix ဖြစ်နိုင်သည်) → ဖယ်၊
      // '/' နောက်တွင် ရှိလျှင် → wildcard segment
      out += out.endsWith('/') ? '\u0000W\u0000' : '';
      i += 4; // ${*}
      continue;
    }
    if (raw[i] === '?') break; // query string — ထို​နောက် အားလုံး ဖြတ်
    out += raw[i];
    i++;
  }
  return out.replace(/\/+$/, '') || '/';
}

/** call context — method ကို တိကျစွာ သိနိုင်သည့် wrapper များ */
const METHOD_BY_WRAPPER = { get: 'GET', post: 'POST', put: 'PUT', patch: 'PATCH', del: 'DELETE', upload: 'POST', uploadProgress: 'POST' };

function clientCalls() {
  const calls = [];
  const seen = new Set();
  for (const full of walkJs(CLIENT_SRC)) {
    const rel = path.relative(path.join(CLIENT_SRC, '..'), full).split(path.sep).join('/');
    // test/mock ဖိုင်များ — MSW mock syntax (:param) နှင့် stale mock များ ရှိသဖြင့် ချန်သည်
    if (rel.includes('/__tests__/') || /\.test\.(js|jsx)$/.test(rel) || rel.startsWith('src/test/')) continue;
    const src = stripCommentsStrict(fs.readFileSync(full, 'utf8'));
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (c !== '"' && c !== '\'' && c !== '`') continue;
      if (src.slice(i + 1, i + 5) !== '/api') continue;
      const lit = readLiteral(src, i);
      if (!lit.raw.startsWith('/api/')) continue;

      const before = src.slice(Math.max(0, i - 60), i);
      const wrap = new RegExp(`(?:([A-Za-z0-9_$]+)\\.)?([A-Za-z0-9_$]+)\\s*\\(\\s*$`).exec(before);
      const method = wrap
        ? (wrap[1] === 'api' ? METHOD_BY_WRAPPER[wrap[2]] || null : (wrap[2] === 'downloadWithAuth' ? 'GET' : null))
        : null;
      const viaFetch = wrap && wrap[2] === 'fetch'
        ? (/^\s*,\s*\{[^}]*method:\s*['"](\w+)['"]/.exec(src.slice(lit.end + 1, lit.end + 160)) || [])[1] || 'GET'
        : null;

      const key = `${normalizePath(lit.raw)}|${method || viaFetch || '-'}`;
      if (seen.has(key)) { i = lit.end; continue; }
      seen.add(key);
      calls.push({ path: normalizePath(lit.raw), method: method || viaFetch, file: rel });
      i = lit.end;
    }
  }
  return calls;
}

const seg = (s) => s.split('/').filter(Boolean);
const wildcard = '\u0000W\u0000';
function pathMatches(routePath, clientPath) {
  const rs = seg(routePath);
  const cs = seg(clientPath);
  if (rs.length !== cs.length) return false;
  for (let i = 0; i < rs.length; i++) {
    if (rs[i].startsWith(':')) continue;      // server param
    if (cs[i] === wildcard) continue;          // client interpolation
    if (rs[i] !== cs[i]) return false;
  }
  return true;
}

const { entries: ROUTES, filesWithRoutes } = serverRoutes();
const CALLS = clientCalls();

describe('API sync — client ခေါ်သော /api path ↔ server route', () => {
  it('comment sanitizer — string ထဲက // မဖျက်၊ comment ထဲက route/call မရေတွက်', () => {
    const sample = [
      "const a = 'https://ex.com/api/keep'; // api.get('/api/drop-me')",
      "/* router.get('/api/also-drop') */",
      'const re = /https?:\\/\\//;',
      "const b = '/api/keep2';",
    ].join('\n');
    const out = stripCommentsStrict(sample);
    assert.ok(out.includes("'https://ex.com/api/keep'"), 'string အတွင်းရှိ // ကို မဖျက်ရ');
    assert.ok(out.includes("'/api/keep2'"), 'string literal ကို မထိခိုက်ရ');
    assert.ok(!out.includes('drop-me') && !out.includes('also-drop'), 'comment ထဲက path ဖျက်ရမည်');
    assert.equal(out.length, sample.length, 'offset မပြောင်းရ (line အလိုက် အစားထိုး)');
  });

  it('guard ကိုယ်တိုင် အလုပ်လုပ်နေသည် (parse ပျက်လျှင် အလွတ် pass မဖြစ်စေရ)', () => {
    assert.ok(ROUTES.length > 200, `server route parse မမှန် (${ROUTES.length})`);
    assert.ok(filesWithRoutes.size >= 25, `route ဖိုင် mount မတွေ့သလောက် (${filesWithRoutes.size})`);
    assert.ok(CALLS.length > 180, `client path parse မမှန် (${CALLS.length})`);

    // အရေအတွက် အလုံအတလုံးထွက်ရုံနှင့် မလုံလောက် — mount prefix ပေါင်းခြင်း
    // ပျက်လျှင် `/api/adminundefined` ကဲ့သို့ ဖြစ်သည် (capture group မှား)
    const malformed = ROUTES.filter((r) => r.path.includes('undefined') || !/^\/api\/[A-Za-z0-9/_\-.:]*$/.test(r.path));
    assert.deepEqual(
      malformed.slice(0, 10).map((r) => `  ${r.method} ${r.path}   ← routes/${r.file}`),
      [],
      'route path parse မှား (prefix ပေါင်းခြင်း/capture group ပျက်):',
    );

    // sentinel — အမှန် mount ဖြစ်နေသော route တစ်ခုကို အတိအကျ ရှာသည်
    for (const [method, p] of [['POST', '/api/auth/login'], ['GET', '/api/settings']]) {
      assert.ok(
        ROUTES.some((r) => r.method === method && r.path === p),
        `sentinel route ${method} ${p} မတွေ့ — route parse သို့ mount စာရင်း ပျက်နေသည်`,
      );
    }
  });

  it('client ရဲ့ /api path တိုင်း server တွင် ရှိရမည် (မရှိလျှင် browser တွင် 404)', () => {
    const missing = CALLS.filter((c) => !ROUTES.some((r) => pathMatches(r.path, c.path)));
    assert.deepEqual(
      missing.map((m) => `  ${m.path}   ← ${m.file}`),
      [],
      'Server တွင် မရှိသော API path (အမည်ပြောင်း/ဖျက်/မ mount ဖြစ်နိုင်သည်) — client သို့ route ကို ပြန်ညှိပါ:\n',
    );
  });

  it('method ကိုပါ တိကျစွာ သိနိုင်သည့် call များတွင် method ကိုက်ရမည်', () => {
    const bad = [];
    for (const c of CALLS) {
      if (!c.method) continue;
      const hits = ROUTES.filter((r) => pathMatches(r.path, c.path));
      if (!hits.length) continue; // အထက်က test က ဖမ်းပြီးသား
      if (!hits.some((r) => r.method === c.method || r.method === 'ALL')) {
        bad.push(`  ${c.method} ${c.path}  — server တွင်: ${[...new Set(hits.map((h) => h.method))].join('/')}   ← ${c.file}`);
      }
    }
    assert.deepEqual(bad, [], 'Method မကိုက်သော call (404/405 ဖြစ်မည်):\n');
  });
});
