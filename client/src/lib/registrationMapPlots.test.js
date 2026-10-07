// ============================================================
//  🗺 စာရင်းသွင်းသည့် မြေပုံများတွင် QGIS မှ သွင်းထားသည့် အကွက် (plot) layer ပါရမည်
//
//  ပြဿနာ (2026-10-01): အိမ်ခြံမြေ/အကွက် စာရင်းသွင်းသည့် မြေပုံ (MapDrawer) များတွင်
//  QGIS အကွက် layer လုံးဝ မပါသဖြင့် — နေရာရွေး/ခြံကွက်ဆွဲစဉ် အကွက် နံပါတ်များကို
//  မမြင်ရပါ ("QGIS Data အကွက် ပြတာတွေ မပေါ်ဘူး")။ QGIS import panel ၏ ညွှန်ကြားချက်ကလည်း
//  "စာရင်းကြည့်ရန် (map page) သို့ ပြန်သွားမှ အကွက် ခလုတ် နှိပ်ပါ" ဟု ဆိုသဖြင့် စာရင်းသွင်း
//  ဖောင်များတွင် လုံးဝ မမြင်ရခဲ့ပါ။
//
//  ဤ test က: (၁) MapDrawer တွင် **opt-in** (`plots` prop · default false) အဖြစ် ရှိရမည် ·
//  (၂) ကြည့်ရှုရန် အလွှာ (`interactive={false}`) ဖြစ်ရမည် (နေရာရွေး/ဆွဲခြင်းကို မနှောင့်ယှက်ရ —
//  click များသည် မြေပုံသို့ တိုက်ရိုက် ရောက်သည်) · (၃) စာရင်းသွင်း နှစ်နေရာ
//  (အိမ်ခြံမြေဖောင် · ဧရိယာတွက်/အကွက်ဆွဲ map) တွင် ဖွင့်ထားရမည် — ပြန်ဖျက်မိလျှင် ဖမ်းရန်။
//  (galleryTouchCss.test.js · qgisLayerTableCss.test.js နည်းတူ — source ကို text အဖြစ် စစ်သည်။)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

const MAP_DRAWER = read('components/MapDrawer.jsx');
const PROPERTY_FORM = read('pages/admin/PropertyForm.jsx');
const MAP_PAGE = read('pages/admin/MapPage.jsx');

/** `<MapDrawer` တစ်ခု၏ JSX block (self-closing `/>` အထိ) */
function mapDrawerBlock(src, from = 0) {
  const i = src.indexOf('<MapDrawer', from);
  if (i < 0) return '';
  const end = src.indexOf('/>', i);
  return end === -1 ? src.slice(i, i + 900) : src.slice(i, end);
}

describe('စာရင်းသွင်းသည့် မြေပုံ — QGIS အကွက် layer', () => {
  test('MapDrawer — `plots` prop ဖြင့် opt-in (default false) · ကြည့်ရှုရန် အလွှာ', () => {
    expect(MAP_DRAWER).toMatch(/import PlotsLayer from '\.\/PlotsLayer\.jsx';/);
    // default false — ဖောင်တိုင်း ဖိုင် မဆွဲရ (opt-in)
    expect(MAP_DRAWER).toMatch(/plots = false,/);
    // 🛡 prop တစ်ခု ဖျက်မိ (ဥပမာ onMap) လျှင် render တိုင်း ReferenceError ဖြစ်သည်
    // (ဖြတ်သွားခဲ့ဖူး — ၂၀၂၆-၁၀-၀၁) — ရှိရင်းစွဲ prop များကို ကာသည်
    for (const prop of ['onMap = null,', 'onChange = () => {},', 'height = 420,', 'initialView = null,', 'onMapRef']) {
      expect(MAP_DRAWER, `MapDrawer ၏ ${prop} ပျောက်နေပါသည်`).toContain(prop);
    }
    // interactive={false} — polygon click/popup များ နေရာရွေးခြင်း/ဆွဲခြင်းကို မနှောင့်ယှက်ရ
    expect(MAP_DRAWER).toMatch(/\{plots && <PlotsLayer mapRef=\{mapRef\} interactive=\{false\} \/>\}/);
  });

  test('အိမ်ခြံမြေ စာရင်းသွင်းဖောင် (PropertyForm) — အကွက် layer ဖွင့်ထားသည်', () => {
    const block = mapDrawerBlock(PROPERTY_FORM);
    expect(block, 'PropertyForm တွင် <MapDrawer> မတွေ့ပါ').not.toBe('');
    expect(block, 'စာရင်းသွင်းဖောင်တွင် QGIS အကွက် layer ပြန်ပိတ်သွားပါသည်').toMatch(/\bplots\b/);
  });

  test('ဧရိယာတွက်/အကွက်ဆွဲ မြေပုံ (MapPage · calc tab) — အကွက် layer ဖွင့်ထားသည်', () => {
    const block = mapDrawerBlock(MAP_PAGE);
    expect(block, 'MapPage တွင် <MapDrawer> မတွေ့ပါ').not.toBe('');
    // ParcelDrawEditor သည် ဤမြေပုံပေါ်တွင် ဆွဲသဖြင့် ရှိရင်းစွဲ အကွက်များ မြင်ရရမည်
    expect(block, 'အကွက် စာရင်းသွင်းသည့် မြေပုံတွင် QGIS အကွက် layer ပြန်ပိတ်သွားပါသည်').toMatch(/\bplots\b/);
  });

  test('ကြည့်ရှုရန် မြေပုံများ (property detail) — မလိုအပ်သည့် ဖိုင် မဆွဲရ (opt-in အတိုင်း)', () => {
    for (const p of ['pages/admin/PropertyDetail.jsx', 'pages/public/SitePropertyDetail.jsx']) {
      const block = mapDrawerBlock(read(p), 0);
      expect(block, `${p} တွင် အကွက် layer မဖွင့်ရ (detail မြေပုံများ — ပေါ့ပါးနေရမည်)`).not.toMatch(/\bplots\b/);
    }
  });
});
