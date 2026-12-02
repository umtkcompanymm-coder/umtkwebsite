// ============================================================
//  📐 ဧရိယာ ပြသမှု guard — src/lib/areaDisplay.js
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည့် bug (2026-10-01): PDF/Report/Excel ထုတ်လုပ်ချက်များတွင် ဧရိယာကို
//  `${area_value} ${area_unit}` raw DB key ('sqft' · 'acres') ဖြင့် ပြခဲ့သည်။
//
//  စည်းမျဉ်း (test များ ဤအတိုင်း pin လုပ်ထားသည်):
//   ① dim_length × dim_width ရှိလျှင် — စာရင်းသွင်းတုန်း ရိုက်ထားသည့် ပုံစံအတိအကျ "40×60 ပေ"
//      (အလျား = dim_length ဘယ်ဘက် · အနံ = dim_width ညာဘက် — client `areaText` နှင့် တစ်ပြေးညီ)
//   ② မရှိလျှင် — area_value + စာရင်းသွင်းတုန်း ရွေးထားသည့် ယူနစ် အတိုင်း ("2,400 စတုရန်းပေ")
//   ③ ထိုးနှင်လျှင် — မြေပုံတွက်ချက်တန်ဖိုး (ဧက)
//   ④ ဘာမှ မရှိလျှင် — fallback
//   ⛔ ယူနစ် ပြောင်းတွက်ချက်ခြင်း (sqft → ဧက) လုံးဝ မလုပ်ပါ — dim 40×60 ဖြင့်
//      တွက်ထားသည့် 2,400 ကို ဧကသို့ ပြောင်းသွားမည်ကို တားမြစ်ထားသည်။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readRouteSource } from './routeSource.js';
import { areaDisplay, areaUnitLabel } from '../src/lib/areaDisplay.js';
import { parseAreaCell } from '../src/lib/importAreaCell.js';

// routes/properties.js ရဲ့ mapUnit နည်းစနစ်နဲ့ တူညီသော ယူနစ်ပြောင်းပေးသည့် function (စမ်းသပ်ရန် လျှပ်စစ်)
const mapUnit = (u) => {
  const k = String(u ?? '').trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
  if (k === 'ဧက' || k.includes('acre')) return 'acres';
  if (k.includes('စတုရန်းပေ') || k.includes('sqft') || k.includes('sq ft')) return 'sqft';
  if (k.includes('စတုရန်းမီတာ') || k.includes('sqm')) return 'sqm';
  return String(u ?? '').trim();
};

// Export route files — ဧရိယာ ပြသမှုတွင် areaDisplay သုံးရမည့်နေရာများ
// 🧩 R9 (2026-12-01) — `properties.js` ကို `properties/` သို့ ခွဲပြီး ⇒ PDF/Excel export ကုဒ်က
// `properties/shared.js` ထဲ ရောက်သည် (shim ဖြစ်သည့် `properties.js` တွင် ကုဒ် မ ရှိတော့)။
const EXPORT_ROUTES = ['properties/shared.js', 'ads.js', 'reports.js'];
// properties/ ထဲ ရောက်သဖြင့် `../lib/` → `../../lib/` — depth ကို ခွင့်ပြု (ဖိုင် တူမတူ စစ်ဆဲ)
const AREA_DISPLAY_IMPORT = /import \{ areaDisplay \} from '(?:\.\.\/)+lib\/areaDisplay\.js'/;

describe('areaUnitLabel — DB key → မြန်မာ ယူနစ်အမည်', () => {
  it('canonical keys များ ဘာသာပြန်ပေးသည်', () => {
    assert.equal(areaUnitLabel('sqft'), 'စတုရန်းပေ');
    assert.equal(areaUnitLabel('acres'), 'ဧက');
    assert.equal(areaUnitLabel('sqm'), 'စတုရန်းမီတာ');
    assert.equal(areaUnitLabel('perches'), 'ပေစတုရန်း');
  });
  it('raw key မပြောင်း — မသိသော key ကို အတိုင်းအတိ ပြန်ပေးသည် (ဒေတာ မဖျောက်ရ)', () => {
    assert.equal(areaUnitLabel('sqyd'), 'sqyd');
    assert.equal(areaUnitLabel(null), '');
    assert.equal(areaUnitLabel(''), '');
  });
});

describe('areaDisplay — ① စာရင်းသွင်းတုန်း အလျား×အနံ အတိုင်း ဦးစွာ', () => {
  it('dim 40×60 ထည့်ထားလျှင် "40×60 ပေ" (60×40 မဟုတ်စေ) — area_value ကို မသုံးပါ', () => {
    const r = { dim_length: 40, dim_width: 60, area_value: 2400, area_unit: 'sqft' };
    assert.equal(areaDisplay(r), '40×60 ပေ');
  });
  it('DB က string ပေးလျှင်လည်း အတူအတယ်', () => {
    assert.equal(areaDisplay({ dim_length: '40', dim_width: '60' }), '40×60 ပေ');
  });
  it('တစ်ဖက်တည်းရှိလျှင် area_value + ယူနစ်သို့ ကျဆင်းသွားမည် (0 ကို အရှိဟု မသတ်မှတ်)', () => {
    assert.equal(areaDisplay({ dim_length: 40, dim_width: 0, area_value: 2400, area_unit: 'sqft' }), '2,400 စတုရန်းပေ');
  });
});

describe('areaDisplay — ② area_value + စာရင်းသွင်းတုန်း ယူနစ် အတိုင်း', () => {
  it('2400 sqft → "2,400 စတုရန်းပေ" (raw "sqft" မဟုတ်စေ)', () => {
    const out = areaDisplay({ area_value: 2400, area_unit: 'sqft' });
    assert.equal(out, '2,400 စတုရန်းပေ');
    assert.ok(!/sqft/i.test(out), 'raw DB key ပျောက်နေသည်');
  });
  it('0.5 acres → "0.5 ဧက" · 850 sqm → စတုရန်းမီတာ', () => {
    assert.equal(areaDisplay({ area_value: 0.5, area_unit: 'acres' }), '0.5 ဧက');
    assert.equal(areaDisplay({ area_value: 850, area_unit: 'sqm' }), '850 စတုရန်းမီတာ');
  });
  it('ယူနစ် မရှိလျှင် ကိန်းဂဏန်းသာ', () => {
    assert.equal(areaDisplay({ area_value: 2400 }), '2,400');
  });
  it('ဒဿမ ၃ နေရာအထိ ပြသည် (client areaText နှင့် တူညီ)', () => {
    assert.equal(areaDisplay({ area_value: 2400.5678, area_unit: 'sqft' }), '2,400.568 စတုရန်းပေ');
  });
  it('ပြောင်းလဲတွက်ချက်ခြင်း မလုပ် — dim ပေးထားသော 2,400 sqft ကို 0.055 ဧက မဖြစ်စေ', () => {
    const out = areaDisplay({ area_value: 2400, area_unit: 'sqft' });
    assert.ok(!/ဧက/.test(out), `ယူနစ် ပြောင်းထားသည်: ${out}`);
  });
});

describe('areaDisplay — ③ မြေပုံတွက်ချက် + ④ fallback', () => {
  it('မြေပုံတွက်ချက်တန်ဖိုးသာ', () => {
    assert.equal(areaDisplay({ polygon_area_acres: 0.027 }), '0.027 ဧက');
    assert.equal(areaDisplay({ polygon_area_acres: 0.027 }, ''), '0.027 ဧက (မြေပုံတွက်ချက်)');
  });
  it('ဘာမှ မရှိလျှင် fallback', () => {
    assert.equal(areaDisplay({}), '—');
    assert.equal(areaDisplay({}, ''), '');
    assert.equal(areaDisplay(null), '—');
  });
  it('0 / null / စာလုံးရှင်း တန်ဖိုးများကို မရှိသောအဖြစ် သတ်မှတ်သည်', () => {
    assert.equal(areaDisplay({ area_value: 0, area_unit: 'sqft' }), '—');
    assert.equal(areaDisplay({ area_value: null, area_unit: 'sqft' }), '—');
    assert.equal(areaDisplay({ area_value: '', area_unit: 'sqft' }), '—');
  });
});

describe('parseAreaCell — export ဖိုင် ပြန်သွင်းတင်သည့်အခါ ဧရိယာ မပျောက်စေ', () => {
  it('"40×60 ပေ" → value 2400 · sqft · အလျားအနံ 40×60 (parseFloat ၄၀ မဟုတ်ဘဲ)', () => {
    assert.deepEqual(parseAreaCell('40×60 ပေ', mapUnit), { value: 2400, unit: 'sqft', dim_length: 40, dim_width: 60 });
    assert.deepEqual(parseAreaCell('40x60 ပေ', mapUnit), { value: 2400, unit: 'sqft', dim_length: 40, dim_width: 60 });
    assert.deepEqual(parseAreaCell('40*60 ft', mapUnit), { value: 2400, unit: 'sqft', dim_length: 40, dim_width: 60 });
  });
  it('"2,400 စတုရန်းပေ" → 2400 sqft · "0.5 ဧက" → 0.5 acres', () => {
    assert.deepEqual(parseAreaCell('2,400 စတုရန်းပေ', mapUnit), { value: 2400, unit: 'sqft', dim_length: null, dim_width: null });
    assert.deepEqual(parseAreaCell('0.5 ဧက', mapUnit), { value: 0.5, unit: 'acres', dim_length: null, dim_width: null });
  });
  it('ကိန်းဂဏန်းသာ (ယခင်ပုံစံ) မှားမကျဆင်း — ယူနစ်မရှိလျှင် ဗလာ (caller က ယူနစ်ကော်လံမှ ယူသည်)', () => {
    assert.deepEqual(parseAreaCell('2400', mapUnit), { value: 2400, unit: '', dim_length: null, dim_width: null });
    assert.deepEqual(parseAreaCell(2400, mapUnit), { value: 2400, unit: '', dim_length: null, dim_width: null });
  });
  it('ဗလာ/မသိ စာသား → null (area မထည့်)', () => {
    for (const bad of ['', '—', null, undefined, 'မရှိ']) assert.equal(parseAreaCell(bad, mapUnit), null);
  });
});

describe('wiring guard — export route များတွင် raw DB key ပြန်မပေါ်စေ', () => {
  it("area_unit ကို template string ထဲသို့ တိုက်ရိုက် မထည့်ရ", () => {
    for (const f of EXPORT_ROUTES) {
      const src = readFileSync(new URL(`../src/routes/${f}`, import.meta.url), 'utf8');
      const bad = src.split('\n').map((l) => l.replace(/\/\/.*$/, '')).filter((l) => /\$\{[^}]*\barea_unit\b/.test(l));
      assert.equal(bad.length, 0, `${f} — raw unit key ပြန်ပြနေသည်:\n${bad.join('\n')}`);
    }
  });
  it('properties / ads / reports — areaDisplay ကို သုံးထားသည်', () => {
    for (const f of EXPORT_ROUTES) {
      const src = readFileSync(new URL(`../src/routes/${f}`, import.meta.url), 'utf8');
      assert.match(src, AREA_DISPLAY_IMPORT, `${f} — areaDisplay import မရှိ`);
    }
  });
  it('reports PDF တွင် ဧရိယာ ကော်လံ ထည့်ထားသည်', () => {
    const src = readFileSync(new URL('../src/routes/reports.js', import.meta.url), 'utf8');
    assert.match(src, /header: 'ဧရိယာ', width: \d+, key: 'area'/);
  });
  it('public list / similar / agent listings — dim columns ပို့ပေးသည် (card တွင် "40×60 ပေ" ပြရန်)', () => {
    // 🧩 R10 — `public.js` ကို `public/` သို့ ခွဲပြီး ⇒ စာသား အားလုံးကို ပေါင်းဖတ်သည်
    const src = readRouteSource('public');
    // ပြသမည့် query များ (1 စတုရန်းပေ ဈေး တွက်ချက် query များမှလွဲ) — ဧရိယာပါတဲ့တိုင်းး dim လိုသည်
    const lines = src.split('\n').filter((l) => /p\.area_value/.test(l) && !/toSqft|psf/i.test(l));
    assert.ok(lines.length >= 3, `public query များ မပါသေး (${lines.length})`);
    for (const l of lines) {
      assert.match(l, /p\.dim_length/, `dim column ပျောက်နေသည်: ${l.trim()}`);
    }
  });
});

// ⚠️ ဧရိယာ မကိုက်ညီ (dim_length×dim_width ≠ area_value) — စာရင်းတွင် အမှတ်အသား ပြရန် +
// filter ဖြင့် ရှာနိုင်ရန် ချိတ်ထားသည်။ server SQL နှင့် client helper ကိန်းဂဏန်း ကွဲ (drift) မဖြစ်ရ။
describe('⚠️ ဧရိယာ မကိုက်ညီ filter — server SQL ↔ client helper', () => {
  // 🧩 R9 — `properties/` ခွဲပြီးနောက် AREA_MISMATCH_SQL က `shared.js`၊ list filter က `list.js` တွင်
  // ⇒ ဖိုင်များအားလုံးကို ပေါင်းဖတ်သည် (ခွဲမထားသည့် အတိုင်း တင်းကျပ်မှု အတူ)
  const PROPS_DIR = fileURLToPath(new URL('../src/routes/properties/', import.meta.url));
  const serverSrc = readdirSync(PROPS_DIR).filter((f) => f.endsWith('.js')).sort()
    .map((f) => readFileSync(new URL(`../src/routes/properties/${f}`, import.meta.url), 'utf8')).join('\n');
  const clientSrc = readFileSync(new URL('../../client/src/lib/areaMismatch.js', import.meta.url), 'utf8');

  it('ကိန်းဂဏန်းများ (sqft အချိုး · ခွင့်လွှတ်မှု 1% / 1 စတုရန်းပေ) နှစ်ဖက်လုံးတွင် တူညီသည်', () => {
    for (const lit of ['43560', '10.763910416709722', '272.25', '107639.10416709722', '0.01']) {
      assert.ok(serverSrc.includes(lit), `server SQL တွင် ${lit} ပျောက်နေသည်`);
      assert.ok(clientSrc.includes(lit), `client helper တွင် ${lit} ပျောက်နေသည်`);
    }
    assert.ok(serverSrc.includes('GREATEST(p.dim_length * p.dim_width * 0.01, 1)'), 'SQL ခွင့်လွှတ်မှု (1% / 1 sqft) ပျောက်နေသည်');
    assert.match(clientSrc, /AREA_MISMATCH_MIN_SQFT = 1;/);
    assert.match(clientSrc, /AREA_MISMATCH_TOLERANCE = 0\.01;/);
  });

  it('list (GET /api/properties) နှင့် export filter — နှစ်နေရာလုံး ချိတ်ထားသည်', () => {
    const hits = serverSrc.split('\n').filter((l) => /area_mismatch === '1'/.test(l));
    assert.equal(hits.length, 2, 'list + buildPropFilter (Excel/PDF export) နှစ်နေရာ လိုသည်');
    assert.ok(serverSrc.includes('const AREA_MISMATCH_SQL'), 'AREA_MISMATCH_SQL သတ်မှတ်ချက် မရှိ');
    // ယူနစ် မသိ (hectares အပါ) — ELSE NULL → မစစ်နိုင် (မှား အဖြစ် မမှတ်)
    assert.ok(serverSrc.includes("ELSE NULL END"), 'မသိ ယူနစ် ELSE NULL ပျောက်နေသည်');
  });
});
