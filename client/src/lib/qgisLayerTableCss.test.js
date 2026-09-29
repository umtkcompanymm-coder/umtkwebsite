// ============================================================
//  🗺 QGIS layer ဇယား — "ချိန်ညှိရန် · ဖျက်ရန်" ခလုတ်များ **မှိန်** မနေစေရ guard
//
//  ⚠️ မူလ အခြေအနေ (bug): admin.css တွင် `.data-table tbody tr td:last-child .row { opacity: 0.35 }`
//  ဟူသော "hover မှ ခလုတ် ပေါ်လာသည်" rule ရှိသည် (icon-only ခလုတ် ဇယားများ အတွက်)။
//  QGIS layer ဇယား၏ လုပ်ဆောင်ချက် ကော်လံတွင်မူ **စာသား ခလုတ်** ၂ ခု ဖြစ်သဖြင့် —
//    · hover မလုပ်ထားသည့် row များ၏ ခလုတ်များ 0.35 opacity ဖြင့် မှိန်
//    · hover/focus ရှိသည့် row တစ်ခုတည်း လင်း
//  ဖြစ်၍ "တစ်ခုတည်း enabled · ကျန်တာ disabled" သလို ထင်ရသည် (disabled={busy} မဟုတ်ပါ)။
//
//  ဤ test က ထို rule ကို ဤဇယား အတွက် ပိတ်ထားခြင်း ပြန်မပျက်စေရန် admin.css ကို text အဖြစ်
//  စစ်သည် (jsdom က :hover/:focus-within ကို တွက်မပေးသဖြင့် computed style ဖြင့် စစ်လို့ မရပါ) —
//  galleryTouchCss.test.js · notiPanelSectionsCss.test.js နည်းတူ။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// မှတ်ချက် (/* … */) များကို ဖယ်သည် — မဟုတ်လျှင် မှတ်ချက်ထဲက စာသားများ ("opacity: 0.35")
// စစ်ဆေးမှုကို လွဲမှားစေသည်
const ADMIN_CSS = fs
  .readFileSync(path.join(__dirname, '..', 'styles', 'admin.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const PANEL_SRC = fs.readFileSync(path.join(__dirname, '..', 'components', 'QgisImportPanel.jsx'), 'utf8');

/** selector တစ်ခု၏ ပထမဆုံး declaration block */
function blockOf(selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const m = ADMIN_CSS.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'));
  return m ? m[1] : null;
}
const decls = (b) => String(b || '').split(';').map((d) => d.trim()).filter(Boolean);
const has = (b, re) => decls(b).some((d) => re.test(d));

describe('QGIS layer ဇယား — လုပ်ဆောင်ချက် ခလုတ်များ အမြဲ လင်းနေရမည်', () => {
  test('hover မှ ပေါ်လာသည့် rule ကို ဤဇယား အတွက် ပိတ်ထားသည် (opacity 1 · transform မလွဲ)', () => {
    const rule = blockOf('.data-table tbody tr.qgis-layer-row td:last-child .row');
    expect(rule, 'override rule ရှိရမည် — မဟုတ်လျှင် ခလုတ်များ disabled သလို မှိန်နေမည်').toBeTruthy();
    expect(has(rule, /^opacity\s*:\s*1$/), 'opacity ကို 1 ပြန်တင်ရမည်').toBe(true);
    expect(has(rule, /^transform\s*:\s*none$/), 'hover အထိ translateX လွဲနေမှု မဖြစ်စေရ').toBe(true);
  });

  test('override သည် layer ဇယား row များနှင့်သာ သက်ဆိုင်သည် (အခြား ဇယားများ မထိ)', () => {
    // rule ထဲက selector တွင် `qgis-layer-row` class ပါရမည်
    const rule = blockOf('.data-table tbody tr.qgis-layer-row td:last-child .row');
    expect(rule).toBeTruthy();
    expect(ADMIN_CSS).toMatch(/\.data-table tbody tr\.qgis-layer-row td:last-child \.row/);
    // မူလ rule (opacity 0.35) လည်း ကျန်ရမည် — အခြား ဇယားများ၏ icon-only ခလုတ်များ အတွက်
    expect(has(blockOf('.data-table tbody tr td:last-child .row'), /^opacity\s*:\s*0\.35$/)).toBe(true);
  });

  test('layer ဇယား row များတွင် `qgis-layer-row` class တကယ် တပ်ထားသည်', () => {
    expect(PANEL_SRC).toMatch(/qgis-layer-row/);
    // ချိန်နေသည့် row class လည်း ဆက်ရှိရမည် (ဖောင် ဘယ် layer အောက်တွင် ရှိသည်ကို ပြရန်)
    expect(PANEL_SRC).toMatch(/qgis-row-editing/);
  });

  test('ချိန်ညှိမှု ဖောင် သည် layer ဇယား အတွင်း inline row ဖြစ်သည် (သီးသန့် ကတ် မဟုတ်)', () => {
    expect(PANEL_SRC).toMatch(/className="qgis-edit-inline"/);
    expect(PANEL_SRC).toMatch(/colSpan=\{7\}/);
  });
});
