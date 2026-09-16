// ============================================================
//  Pager — ဇယား card ၏ **ထိပ်** တွင် ရှိရမည် (ဖောက်သည် \"နောက်စာမျက်နှာ မမြင်ရ\" မဖြစ်စေရ)
//
//  ⚠️ မူလ အခြေအနေ (bug): ဇယား (`.table-scroll`) သည် ကိုယ်ပိုင် scroll (max-height 68vh) ရှိသည်။
//  pager ကို ဇယား၏ **အောက်** တွင် ထားသဖြင့် — ဇယားသည် မျက်နှာပြင် အောက်အထိ ရောက်နေချိန်
//  pager သည် screen အောက်သို့ ကျော်နေသည် (အပြင်ဘက် scroll bar ကို သီးသန့် ဆွဲမှ မြင်ရသည်)။
//  ဖောက်သည် \"Page 1 မှာ အကုန်ကုန်ပြီ\" ဟု ထင်နိုင်သည်။
//
//  ယခု စည်းမျဉ်း — pager သည် `.table-wrap` (ဇယား card) ထဲတွင် `table-scroll` အထက်၌ ရှိရမည်
//  (scroll မလိုဘဲ အမြဲ မြင်ရသည်)။ ဤ test က JSX ရင်းမြစ်ကို text အဖြစ် စစ်သည် —
//  jsdom ဖြင့် admin list စာမျက်နှာ တစ်ခုလုံး render လုပ်ရန် auth/MSW mock အများအပြား
//  လိုအပ်သဖြင့် ထိုသို့ မလုပ်ဘဲ နေရာချထားမှုကို တိုက်ရိုက် စစ်သည် (CSS guard test များနည်းတူ)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PAGES = path.join(__dirname, '..', 'pages', 'admin');
const read = (f) => fs.readFileSync(path.join(PAGES, f), 'utf8');

// ဇယား card (`.table-wrap`) ရှိသော admin စာရင်း စာမျက်နှာများ
const TABLE_PAGES = ['Properties.jsx', 'Transactions.jsx', 'WantedPage.jsx', 'InquiriesPage.jsx', 'HistoryPage.jsx'];

describe('Pager နေရာချထားမှု — ဇယား card ၏ ထိပ်တွင် (အမြဲ မြင်ရသည်)', () => {
  test.each(TABLE_PAGES)('%s — Pager သည် table-scroll အထက်၊ table-wrap အတွင်း၌ ရှိသည်', (file) => {
    const src = read(file);
    const wrapIdx = [...src.matchAll(/className="table-wrap"/g)].map((m) => m.index);
    expect(wrapIdx.length, `${file}: .table-wrap ရှိရမည်`).toBeGreaterThan(0);
    for (const i of wrapIdx) {
      const pager = src.indexOf('<Pagination', i);
      const scroll = src.indexOf('table-scroll', i);
      expect(pager, `${file}: pager သည် table-wrap အတွင်း ရှိရမည် (လုံးဝ မရှိပါ)`).toBeGreaterThan(-1);
      expect(scroll, `${file}: table-scroll ရှိရမည်`).toBeGreaterThan(-1);
      expect(pager, `${file}: pager သည် table-scroll အထက် (ထိပ်) တွင် ရှိရမည် — အောက်တွင်ထားလျှင် မျက်နှာပြင် အောက်သို့ ကျော်သွားမည်`).toBeLessThan(scroll);
    }
  });

  test('pager ဘားသည် card ထိပ်ပိုင်းအတွက် သီးသန့် ပုံစံ ရှိသည် (admin.css `.table-wrap > .pagination`)', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', 'styles', 'admin.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.table-wrap\s*>\s*\.pagination\s*\{/);
    // sticky/fixed ဖြင့် ဖုံးထားခြင်း မဟုတ်ရ — အပြင်ဘက် scroll မလိုဘဲ မြင်ရသည့် နည်းလမ်းဖြင့် ဖြေရှင်းသည်
    const base = css.match(/\n\.pagination\s*\{([^}]*)\}/);
    expect(base, '.pagination rule ရှိရမည်').toBeTruthy();
    expect(base[1]).not.toMatch(/position\s*:\s*(fixed|sticky)/);
  });
});
