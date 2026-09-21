// ============================================================
//  ဇယား scroll အတွက် အကြံပြုချက် — နေရာချထားမှု ＋ ပုံစံ (CSS) လော့ချက်
//
//  ⚠️ လိုအပ်ချက်: `.table-scroll` ရှိသည့် **ဇယား တိုင်း** တွင် <TableMoreHint /> ရှိရမည် ＋
//  ၎င်းသည် ထို scroller ၏ **အတွင်း၌** ရှိရမည် (အပြင်တွင် ထားလျှင် sticky မဖြစ်သဖြင့် အလုပ်မလုပ်)။
//  admin ဇယား အသစ် တစ်ခု ထည့်ပြီး hint မထည့်လျှင် — ဤ test က FAIL ဖြစ်၍ သိရမည်။
//  CSS ပိုင်းကို text အဖြစ် စစ်သည် (project ၏ `logoSizeCss` / `notiTabsShared` ပုံစံအတိုင်း)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, '..');
const SCROLL_DIV_SRC = '<div\\b[^>]*className="[^"]*(?<![\\w-])table-scroll(?![\\w-])[^"]*"';
const hasScrollDiv = (s) => new RegExp(SCROLL_DIV_SRC).test(s);
const countScrollDiv = (s) => (s.match(new RegExp(SCROLL_DIV_SRC, 'g')) || []).length;

function jsxFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) jsxFiles(p, out);
    else if (e.name.endsWith('.jsx') && !e.name.includes('.test.')) out.push(p);
  }
  return out;
}

const withTables = jsxFiles(SRC)
  .map((f) => [f, fs.readFileSync(f, 'utf8')])
  .filter(([, s]) => hasScrollDiv(s))
  .map(([f, s]) => [path.relative(SRC, f), s]);

describe('TableMoreHint — ဇယား scroll တိုင်းတွင် ရှိရမည်', () => {
  test('စစ်ဆေးရန် ဇယားစာမျက်နှာ ရှိသည် (test ကိုယ်တိုင် အလုပ် လုပ်နေကြောင်း)', () => {
    expect(withTables.length).toBeGreaterThanOrEqual(15);
  });

  test.each(withTables)('%s — `.table-scroll` တိုင်းတွင် <TableMoreHint /> တစ်ခု', (rel, src) => {
    const scrolls = countScrollDiv(src);
    const hints = (src.match(/<TableMoreHint\s*\/>/g) || []).length;
    expect(hints, `${rel}: table-scroll ${scrolls} ခု — hint ${hints} ခု`).toBe(scrolls);
    expect(src.includes('import TableMoreHint from'), `${rel}: import မပါ`).toBe(true);
  });

  test.each(withTables)('%s — hint များသည် `</table>` ၏ နောက်၊ scroller ၏ အတွင်း၌ ရှိသည်', (rel, src) => {
    let idx = src.indexOf('<TableMoreHint />');
    expect(idx, `${rel}: hint မတွေ့`).toBeGreaterThan(-1);
    while (idx !== -1) {
      const before = src.slice(0, idx);
      const closeTable = before.lastIndexOf('</table>');
      expect(closeTable, `${rel}: hint သည် </table> နောက်တွင် မဟုတ်`).toBeGreaterThan(-1);
      // `</table>` နှင့် hint အကြား scroller ကို ပိတ်လိုက်ခြင်း (`</div>`) မရှိရ
      const between = src.slice(closeTable + '</table>'.length, idx);
      expect(between.includes('</div>'), `${rel}: hint သည် scroller ၏ အပြင်တွင် (sticky မဖြစ်)`).toBe(false);
      idx = src.indexOf('<TableMoreHint />', idx + 1);
    }
  });
});

describe('TableMoreHint / scrollbar — CSS အကြံပြုချက်', () => {
  // CSS comment များကို ဖြုတ်သည် — comment ထဲက စာသားများက စည်းမျဉ်း ရှာတွေ့မှုနှင့် မရောရန်
  const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
  const admin = strip(fs.readFileSync(path.join(SRC, 'styles', 'admin.css'), 'utf8'));
  const base = strip(fs.readFileSync(path.join(SRC, 'styles', 'base.css'), 'utf8'));
  const rule = (sel) => {
    const m = admin.match(new RegExp(`${sel.replace(/[.\\-]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
    return m ? m[1] : '';
  };

  test('.table-more — အောက်စွန်းတွင် sticky ကပ်ပြီး နှိပ်မှုကို မကာဆီးရ (pointer-events: none)', () => {
    const css = rule('.table-more');
    expect(css).toMatch(/position:\s*sticky/);
    expect(css).toMatch(/bottom:\s*0/);
    expect(css).toMatch(/pointer-events:\s*none/);
    expect(admin, 'ကျန် မရှိချိန် ဖျောက်ရမည်').toMatch(/\.table-more\.is-empty\s*\{\s*display:\s*none/);
  });

  test('.table-scroll — scrollbar မြင်သာပြီး ကော်လံ မလှုပ်ရ (scrollbar-gutter)', () => {
    const css = rule('.table-scroll');
    expect(css).toMatch(/scrollbar-gutter:\s*stable/);
    expect(css).toMatch(/scrollbar-width:\s*thin/);
    expect(css).toMatch(/scrollbar-color:/);
    // ဇယား ဆုံးလျှင် စာမျက်နှာ မဆက်ရွေ့စေရန် (mobile pull-to-refresh ကာကွယ်မှု) — ထိန်းထားရမည်
    expect(css).toMatch(/overscroll-behavior:\s*contain/);
    expect(admin, 'dark mode တွင် thumb အရောင် သတ်မှတ်ရမည်').toMatch(/\.dark-mode \.table-scroll/);
  });

  test('scrollbar အရောင် စည်းမျဉ်းသည် တစ်နေရာတည်း (base.css တွင် ထပ်မထားရ)', () => {
    expect(base.includes('.dark-mode .table-scroll'), 'base.css သို့ ပြန်ထည့်လျှင် နှစ်နေရာ ကွဲထွက်မည်').toBe(false);
  });
});
