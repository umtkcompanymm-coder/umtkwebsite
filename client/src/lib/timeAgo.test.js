// ============================================================
//  Regression — "undefined" သည် UI ပေါ် ဘယ်တော့မှ မ ရောက်ရ
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည့် bug: `agoParts()` သည် `days === 1` ဖြစ်လျှင် `{ kind: 'day1' }` ပြန်သည် —
//  ဒါပေမယ့် အတိုချုပ် formatter `agoShort()` (card / row) တွင် `day1` branch မရှိသဖြင့်
//  နောက်ဆုံး လိုင်း (`${a}y ago` / `${a} နှစ် ခန့်က`) သို့ ကျပြီး `a` မရှိလို့
//  **"undefined y ago" / "undefined နှစ် ခန့်က"** ဟု ပေါ်ခဲ့သည် (property တစ်ခုကို
//  မနေ့က (ရက် ၁ အတွင်း) Update လုပ်ထားလျှင် card တိုင်းတွင် ပေါ်မည်)။
//  အပြည့်အစုံ formatter `agoFull()` (detail page) တွင် day1 ပါပြီးသား — ထို့ကြောင့်
//  detail page တွင် မပေါ်ဘဲ card တွင်သာ ပေါ်ခဲ့သည်။
// ============================================================
import { afterEach, describe, expect, it } from 'vitest';
import { timeAgo, timeAgoShort } from '../api.js';
import { resetTranslator, setTranslator } from './i18nRuntime.js';

const MIN = 60 * 1000;
const HR = 60 * MIN;
const DAY = 24 * HR;

// age (ms) → ဘယ် branch သို့ ရောက်သည်ကို လွှမ်းခြုံရန် အသက်အရွယ် ကျယ်ကျယ်
const AGES = [
  ['now', 2 * 1000],
  ['min', 5 * MIN],
  ['hr', 3 * HR + 20 * MIN],
  ['day1', DAY + 60 * 1000],
  ['day', 3 * DAY],
  ['wk', 10 * DAY],
  ['mo', 100 * DAY],
  ['yr', 800 * DAY],
];
const LANGS = ['my', 'en', 'zh'];

afterEach(() => resetTranslator());

describe('timeAgo / timeAgoShort — "undefined" မ ရောက်ရ', () => {
  for (const lang of LANGS) {
    it(`${lang} — အသက်အရွယ် တိုင်း + formatter ၂ မျိုးလုံးတွင် "undefined" မ ပါရ`, () => {
      setTranslator((s) => s, lang);
      for (const [label, age] of AGES) {
        const d = new Date(Date.now() - age).toISOString();
        const short = timeAgoShort(d);
        const full = timeAgo(d);
        expect(short, `${label} (short)`).not.toContain('undefined');
        expect(full, `${label} (full)`).not.toContain('undefined');
        expect(short, `${label} (short) — NaN`).not.toContain('NaN');
        expect(short.length, `${label} (short) — ဗလာ မ ဖြစ်ရ`).toBeGreaterThan(1);
      }
    });
  }

  it('မနေ့က (ရက် ၁) — တိတိကျကျ စာသားဖြင့် ပြရမည် (မြန်မာ=မနေ့က · en=1d ago · zh=1 天前)', () => {
    const d = new Date(Date.now() - (DAY + 60 * 1000)).toISOString();
    setTranslator((s) => s, 'en');
    expect(timeAgoShort(d)).toBe('1d ago');
    setTranslator((s) => s, 'zh');
    expect(timeAgoShort(d)).toBe('1 天前');
    setTranslator((s) => s, 'my');
    expect(timeAgoShort(d)).toBe('မနေ့က');
  });

  it('ရက်စွဲ မရှိ / မမှန် — "—" သာ ပြရမည် (undefined မ ဖြစ်ရ)', () => {
    for (const bad of [null, undefined, '', 'not-a-date']) {
      expect(timeAgoShort(bad)).toBe('—');
      expect(timeAgo(bad)).toBe('—');
    }
  });
});
