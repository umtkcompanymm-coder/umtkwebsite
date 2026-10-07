// ============================================================
//  📐 ဧရိယာ ပြသမှု — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း ပြသမှု (wiring) guard
//
//  တောင်းဆိုချက် (2026-10-01):
//   "40×60" ထည့်ထားလျှင် PDF/Report/စာမျက်နှာတိုင်းတွင် "40×60 ပေ" ပြရမည် —
//   raw DB key ('sqft') ကို တိုက်ရိုက် မပြသရ၊ ယူနစ် ပြောင်းတွက်ချက်ခြင်းလည်း မရှိရ။
//   (server ဘကာယျဉ် → lib/areaDisplay.js · test/area-display.test.js)
//
//  ဤ test သည် client ဘကာယျဉ်ကို ကာကွယ်သည် —
//   ① ရောင်းပြသမည့် ဖိုင်များတွင် area_unit ကို template string ထဲသို့ မထည့်ရ
//     (UNIT_LABELS အတိုင်း ပြောင်းပြသခြင်းမှလွဲပြီး raw key မပေါ်)
//   ② အဓိက ပြသမည့်ဖိုင်များသည် တူညီသော `areaText` helper ကိုသာ သုံးကြောင်း
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(SRC, p), 'utf8');

// src အောက်ရှိ .js/.jsx အားလုံး (test ဖိုင်များမှလွဲ)
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(js|jsx)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(full);
  }
  return out;
}
const ALL_FILES = walk(SRC);

// ဧရိယာ ပြသမည့် အဓိက ဖိုင်များ — တစ်နေရာတည်းတွင် ပြန်ပြသရန် လိုသည်
const AREA_VIEWS = [
  'pages/admin/Reports.jsx',
  'pages/admin/MarketWatch.jsx',
  'pages/admin/AiPage.jsx',
  'pages/admin/AdminSocialImport.jsx',
  'pages/portal/PortalSocialImport.jsx',
  'pages/public/SitePropertyDetail.jsx',
  'pages/admin/Properties.jsx',
];

describe('📐 ဧရိယာ — စာရင်းသွင်းတုန်း တန်ဖိုးအတိုင်း ပြသမှု (wiring)', () => {
  test("🚫 raw area_unit ကို template string ထဲသို့ တိုက်ရိုက် မထည့်ရ ('sqft' ပြန်မပေါ်စေရ)", () => {
    const bad = [];
    for (const f of ALL_FILES) {
      const rel = path.relative(SRC, f).replace(/\\/g, '/');
      fs.readFileSync(f, 'utf8')
        .split('\n')
        .map((l) => l.replace(/\/\/.*$/, ''))
        .forEach((l, i) => {
          if (!/\$\{[^}]*\barea_unit\b/.test(l)) return;
          // UNIT_LABELS အတိုင်း ဘာသာပြန်ထားသောနေရာများမှလွဲ (မသိသော key သာ raw ပြန်ရ)
          if (/UNIT_LABELS\[/.test(l)) return;
          bad.push(`${rel}:${i + 1}  ${l.trim()}`);
        });
    }
    expect(bad, `raw area_unit ပြန်ပြန်နေသည်:\n${bad.join('\n')}`).toEqual([]);
  });

  test('📐 အဓိက ဧရိယာ ပြသမည့် ဖိုင်များတိုင်း — areaText helper ကိုသာ သုံးသည်', () => {
    for (const f of AREA_VIEWS) {
      const src = read(f);
      expect(src, `${f} — areaText ကို import မလုပ်ပါ`).toMatch(/import \{[^}]*\bareaText\b[^}]*\} from '[^']*Labels\.jsx';/);
      expect(src, `${f} — areaText ကို မခေါ်သုံးပါ`).toMatch(/areaText\(/);
    }
  });

  test('📏 areaText — အလျား×အနံ (dim_length × dim_width) ဦးစွာ · ယူနစ် မပြောင်းပါ', () => {
    const src = read('components/Labels.jsx');
    // စာရင်းသွင်းစဉ် အလျား → ဘယ် · အနံ → ညာ (40×60 ဟု ရိုက်ထားလျှင် 40×60 ပြရမည်)
    expect(src).toMatch(/const l = pos\(p\.dim_length\), w = pos\(p\.dim_width\);/);
    expect(src).toMatch(/if \(l && w\) return `\$\{l\}×\$\{w\} \$\{T\('ပေ'\)\}`;/);
    // dim မရှိလျှင် area_value + စာရင်းသွင်းတုန်း ယူနစ် — ပြောင်းတွက်ချက်ခြင်း မရှိရ
    expect(src).toMatch(/UNIT_LABELS\[p\.area_unit\] \|\| p\.area_unit/);
    expect(src).not.toMatch(/43560/); // sqft → ဧက ပြောင်းတွက်ချက်ခြင်း မရှိရ
    // 0 / "0.0000" တန်ဖိုးများကို မရှိသောအဖြစ် သတ်မှတ် ("0 ဧက" ပေါ်မည်ကို တားမြစ်)
    expect(src).toMatch(/function pos\(v\)/);
    expect(src).toMatch(/n <= 0 \? null : n/);
  });
});
