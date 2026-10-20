// ============================================================
//  PDF export smoke test — export ၅ ခု (Properties · Reports · Agents · Clients · Market Watch)
//  ကို တကယ့် HTTP endpoint မှတစ်ဆင့် login ဝင်ပြီး ဆွဲကာ branded PDF များ
//  တကယ် render ဖြစ်/မဖြစ် စစ်သည်။
//
//  ဘာကြောင့် လိုအပ်လဲ — PDF builder ၏ branding payload သည် route ၅ ခုတွင်
//  ထပ်နေခဲ့ရာ helper (lib/pdf.js → buildBrandedPdfFile / brandingPdfFields) သို့
//  ရွှေ့ထားသည်။ ထို refactor ကြောင့် logo/company/tagline/font လွတ်သွားလျှင်
//  error မတက်ဘဲ PDF ထဲ ကွက်လပ်ဖြစ်နေတတ်သည် — ဤ script က ဖမ်းသည်။
//
//  Usage (server/ ထဲမှ · API server တစ်ခု run နေရမည်):
//    node scripts/pdf-export-smoke.mjs
//    BASE_URL=http://localhost:3100 node scripts/pdf-export-smoke.mjs
//    OUT=/tmp/pdf-verify ADMIN_USER=admin ADMIN_PASS=admin123 node scripts/pdf-export-smoke.mjs
//
//  စစ်သည့်အချက် (PDF တိုင်း) —
//    · `%PDF-` header · page ≥ 1
//    · ကုမ္ပဏီအမည် (branding) စာသားထဲ တကယ်ပါ — BRANDING_COMPANY env ဖြင့် override
//    · မြန်မာ Unicode (U+1000–U+109F) အနည်းဆုံး MIN_MMY chars — Pyidaungsu + HarfBuzz shaping အလုပ်လုပ်သည်
//    · logo ပုံ (XObject /Image ≥1) ထည့်သွင်းထားသည် — logoUrl → logoDataUri → <img> လမ်းကြောင်း
//      (Chromium သည် logo + alpha mask ကို XObject ၂ ခုအဖြစ် ရေးတတ်သည် — ရေတွက်ရာတွင် ပါနိုင်)
//    · export ၅ ခုလုံး branding တူညီသည် (တစ်နေရာတည်းမှ ရသည့်အတွက်)
//
//  Login — httpOnly session cookie (re_session) ဖြင့်။ CSRF လိုအပ်သော POST အတွက်
//  အရင် GET /api/auth/csrf မှ re_csrf cookie ယူပြီး X-CSRF-Token header ဖြင့် ပို့သည်။
//  ⚠️ DB တွင် otp_enabled=1 ဖြစ်နေလျှင် login က otp_required ပြန်မည် — ထိုအခါ
//     `npm run otp:off` (break-glass) ဖြင့် ခဏပိတ်ပြီး ပြန်ဖွင့်ပါ (`npm run otp:on`)။
//
//  Password မရှိ/မမှန်လျှင် — server က ပံ့ပိုးထားသော API-client လမ်းကြောင်း
//  (`Authorization: Bearer`, middleware/auth.js) ကို ADMIN_TOKEN ဖြင့် သုံးပြီး login ကို ကျော်နိုင်သည်။
//  Token သည် user_sessions row တစ်ခု လိုသည် (မဟုတ်လျှင် SESSION_REVOKED 401) — login က
//  row ကို ဖန်တီးသလိုပဲ:
//     JWT_SECRET=<server ၏ secret> node --input-type=module -e "
//       import pg from 'pg'; import jwt from 'jsonwebtoken'; import crypto from 'crypto';
//       const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
//       const u = (await c.query(\"SELECT id, username, role, full_name FROM users WHERE username='admin' AND active=true\")).rows[0];
//       const jti = crypto.randomBytes(16).toString('hex');
//       await c.query('INSERT INTO user_sessions (user_id, token_jti, user_agent, ip) VALUES (\$1,\$2,\$3,\$4)', [u.id, jti, 'pdf-export-smoke', '127.0.0.1']);
//       console.log(jwt.sign({ ...u, jti }, process.env.JWT_SECRET, { expiresIn: '7d' }));"
//  စမ်းပြီးလျှင် ထို session row ကို ပြန်ဖျက်ပါ (DELETE FROM user_sessions WHERE token_jti = '<jti>')။
// ============================================================
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { PDFDocument, PDFName } from 'pdf-lib';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';

const require = createRequire(import.meta.url);
GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;

const BASE = (process.env.BASE_URL || 'http://localhost:3100').replace(/\/$/, '');
const OUT = process.env.OUT || path.join(os.tmpdir(), 'pdf-export-smoke');
const USER = process.env.ADMIN_USER || 'admin';
const PASS = process.env.ADMIN_PASS || 'admin123';
const EXPECT_COMPANY = process.env.BRANDING_COMPANY || '';
const TOKEN = process.env.ADMIN_TOKEN || ''; // ရှိလျှင် login မလိုဘဲ Bearer ဖြင့်
const MIN_MMY = Number(process.env.MIN_MMY_CHARS || 60);
const TIMEOUT_MS = Number(process.env.PDF_TIMEOUT_MS || 120000);

const MMY = /[\u1000-\u109F\uAA60-\uAA7F]/g;

// ---------------- endpoints (user's list — ၅ ခု) ----------------
const today = new Date().toISOString().slice(0, 10);
const EXPORTS = [
  { name: 'properties', label: 'Properties', url: '/api/properties/export/pdf' },
  { name: 'reports', label: 'Reports', url: `/api/reports/export/pdf?tab=properties&from=2000-01-01&to=${today}` },
  { name: 'agents', label: 'Agents', url: '/api/agents/export/pdf' },
  { name: 'clients', label: 'Clients CRM', url: '/api/clients/export/pdf' },
  { name: 'market-watch', label: 'Market Watch', url: '/api/ads/market/export/pdf' },
];

// ---------------- cookie jar ----------------
const jar = new Map();
function absorb(res) {
  for (const line of res.headers.getSetCookie?.() || []) {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
// Token ရှိလျှင် Bearer ဖြင့် (CSRF check ကျော်သည် — middleware/csrf.js)၊ မဟုတ်လျှင် cookie
const authHeaders = () => (TOKEN ? { authorization: `Bearer ${TOKEN}` } : { cookie: cookieHeader() });

async function login() {
  if (TOKEN) return 'Bearer token (ADMIN_TOKEN — login ကျော်)';
  const csrf = await fetch(`${BASE}/api/auth/csrf`, { headers: { cookie: cookieHeader() } });
  absorb(csrf);
  const token = jar.get('re_csrf') || '';
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: cookieHeader(), 'x-csrf-token': token },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  absorb(res);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`login ${res.status}: ${body.error || JSON.stringify(body)}`);
  if (body.otp_required) {
    throw new Error(`login OTP လိုအပ်နေသည် (${body.method}) — စမ်းသပ်ရန်: cd server && npm run otp:off → run → npm run otp:on`);
  }
  if (!jar.get('re_session')) throw new Error('login အောင်မြင်သော်လည်း re_session cookie မရပါ');
  return `${body.user?.username} (${body.user?.role})`;
}

// ---------------- PDF validation ----------------
async function validatePdf(buf) {
  const problems = [];
  if (buf.slice(0, 5).toString('latin1') !== '%PDF-') problems.push('%PDF- header မရှိ');

  const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
  const pages = doc.getPageCount();
  if (pages < 1) problems.push('page မရှိ');

  let images = 0;
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    const dict = obj?.dict;
    if (!dict?.get) continue;
    const sub = dict.get(PDFName.of('Subtype'));
    if (sub && String(sub) === '/Image') images++;
  }
  if (images < 1) problems.push('logo ပုံ (XObject /Image) မပါ');

  const pdf = await getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    text += content.items.map((it) => it.str).join('') + '\n';
  }
  const mmy = (text.match(MMY) || []).length;
  if (mmy < MIN_MMY) problems.push(`မြန်မာစာ အနည်းလွန်း (${mmy} < ${MIN_MMY}) — ဖောင့်/shaping ပြဿနာ`);
  if (EXPECT_COMPANY && !text.includes(EXPECT_COMPANY)) problems.push(`ကုမ္ပဏီအမည် "${EXPECT_COMPANY}" မပါ`);

  return { pages, images, mmy, problems, text };
}

// ---------------- run ----------------
fs.mkdirSync(OUT, { recursive: true });
console.log(`▶ PDF export smoke — ${BASE} → ${OUT}`);
const who = await login();
console.log(`  login OK: ${who}\n`);

let failed = 0;
const companies = [];
for (const exp of EXPORTS) {
  const file = path.join(OUT, `${exp.name}.pdf`);
  try {
    const res = await fetch(`${BASE}${exp.url}`, {
      headers: authHeaders(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const ct = res.headers.get('content-type') || '';
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(file, buf);
    const v = await validatePdf(buf);
    // buildPdf သည် ကုမ္ပဏီအမည် → tagline → ခေါင်းစဉ် အစီအစဉ်ဖြင့် ရေးသဖြင့် ပထမဆုံး
    // text ၂၅ လုံးသည် **brand prefix** (ကုမ္ပဏီ + tagline အစ) — export တိုင်း တူရမည်
    const brandPrefix = (v.text.replace(/\s+/g, ' ').trim() || '').slice(0, 25);
    companies.push({ name: exp.name, brandPrefix });
    const ok = !v.problems.length && ct.includes('pdf');
    if (!ok) failed++;
    console.log(`${ok ? '✅' : '❌'} ${exp.label.padEnd(13)} ${(buf.length / 1024).toFixed(0).padStart(4)} KB · pages ${v.pages} · logo ${v.images} · မြန်မာ ${v.mmy} chars · ${ct.split(';')[0]}`);
    for (const p of v.problems) console.log(`     ↳ ${p}`);
    if (!ct.includes('pdf')) console.log(`     ↳ content-type မမှန် (${ct})`);
    console.log(`     ${file}`);
  } catch (e) {
    failed++;
    console.log(`❌ ${exp.label.padEnd(13)} — ${e.message}`);
  }
}

// အားလုံး branding တူညီမှုရမည် (တစ်နေရာတည်းမှ ရသည့်အတွက်) — မတူလျှင် route တစ်ခုခုသည်
// buildBrandedPdf/brandingPdfFields ကို မသုံးတော့ဘဲ payload လွဲနေသည်
const distinct = [...new Set(companies.map((c) => c.brandPrefix).filter(Boolean))];
if (companies.length && distinct.length !== 1) {
  failed++;
  console.log('❌ branding မတူညီ — brand prefix များစွာ:');
  for (const c of companies) console.log(`     ${c.name}: ${JSON.stringify(c.brandPrefix)}`);
} else if (distinct[0]) {
  console.log(`\n  brand prefix (၅ ခုလုံး တူ): ${JSON.stringify(distinct[0])}`);
}

console.log(`\n${failed ? `❌ ${failed} ခု ကျရှုံး` : `✅ export ${EXPORTS.length} ခုလုံး OK — branding · မြန်မာစာ · logo အားလုံး မှန်`}`);
process.exit(failed ? 1 : 0);
