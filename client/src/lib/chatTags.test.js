// ============================================================
//  🏷 AI Chat Bot — စာသားထဲက tag ကို နှိပ်လို့ရသော chip အဖြစ် ခွဲထုတ်မှု စစ်ဆေးချက်
// ------------------------------------------------------------
//  ဖောက်သည် တိုင်ချက် (၂၀၂၆-၁၀-၁၂): bot အဖြေထဲက tag နာမည် (ဥပမာ “ထောင့်ကွက်”) ကို
//  နှိပ်လို့ မရဘဲ အောက်က chip စာရင်းမှာသာ နှိပ်လို့ရခဲ့သည် — linkifyTags() က
//  ထို tag ကို `{ text, tag }` segment အဖြစ် ခွဲပေးသဖြင့် ခလုတ် ဆွဲနိုင်သည်။
//
//  Run:  cd client && npx vitest run src/lib/chatTags.test.js
// ============================================================
import { describe, it, expect } from 'vitest';
import { linkifyTags, normalizeTags } from './chatTags.js';

describe('normalizeTags — ကိုက်ညီရန် tag စာရင်း ပြင်ဆင်ခြင်း', () => {
  it('trim · အလွတ်/ထပ်နေမှု ဖယ် · ရှည်သည့် tag ကို အရင်စီ', () => {
    expect(normalizeTags([' ထောင့်ကွက် ', 'ထောင့်ကွက်', '', null, undefined])).toEqual(['ထောင့်ကွက်']);
    expect(normalizeTags(['ရေမီးစုံ', 'ထောင့်ကွက်'])).toEqual(['ထောင့်ကွက်', 'ရေမီးစုံ']);
    expect(normalizeTags(null)).toEqual([]);
    expect(normalizeTags('ထောင့်ကွက်')).toEqual([]);
  });
});

describe('linkifyTags — bot စာသား → chip segment', () => {
  it('စာသားထဲက tag ကို သီးသန့် segment အဖြစ် ခွဲသည် (ဘေးစာလုံးများ ထိခိုက်မှု မရှိ)', () => {
    const segs = linkifyTags('ဥပမာ — ထောင့်ကွက်၊ လမ်းမကြီးကပ်၊ ရေမီးစုံ ပါသည်', ['ထောင့်ကွက်', 'ရေမီးစုံ']);
    expect(segs).toEqual([
      { text: 'ဥပမာ — ' },
      { text: 'ထောင့်ကွက်', tag: 'ထောင့်ကွက်' },
      { text: '၊ လမ်းမကြီးကပ်၊ ' },
      { text: 'ရေမီးစုံ', tag: 'ရေမီးစုံ' },
      { text: ' ပါသည်' },
    ]);
  });

  it('နေရာ မဟုတ်သည့် tag (DB တွင် မရှိ) ကို ခလုတ် မဖြစ်စေရ — စာသားအဖြစ်သာ ကျန်', () => {
    const segs = linkifyTags('ထောင့်ကွက် နှင့် ကားပါကင်', ['ထောင့်ကွက်']);
    expect(segs.filter((s) => s.tag).map((s) => s.tag)).toEqual(['ထောင့်ကွက်']);
    expect(segs.map((s) => s.text).join('')).toBe('ထောင့်ကွက် နှင့် ကားပါကင်');
  });

  it('tag တစ်ခု စာသားထဲ နှစ်ခါ ပါလျှင် နှစ်ခါလုံး ခလုတ် ဖြစ်သည်', () => {
    const segs = linkifyTags('ထောင့်ကွက် … ထောင့်ကွက်', ['ထောင့်ကွက်']);
    expect(segs.filter((s) => s.tag)).toHaveLength(2);
  });

  it('ရှည်သည့် tag ကို ဦးစားပေးသည် — “ထောင့်ကွက်” နှင့် “ထောင့်ကွက်ကပ်” ရှိလျှင် ရှည်သည့်ဟာ ကိုက်သည်', () => {
    const segs = linkifyTags('ထောင့်ကွက်ကပ် အိမ်', ['ထောင့်ကွက်', 'ထောင့်ကွက်ကပ်']);
    expect(segs[0]).toEqual({ text: 'ထောင့်ကွက်ကပ်', tag: 'ထောင့်ကွက်ကပ်' });
  });

  it('စာသား စုစုပေါင်း မပြောင်းလဲ (segment များ ပြန်ပေါင်းလျှင် မူရင်း အတိအကျ)', () => {
    const src = '🏷 Tags ဆိုတာ — ဥပမာ ထောင့်ကွက်၊ ရေမီးစုံ\n\nAI Chat Bot မှာ နှိပ်ပါ';
    expect(linkifyTags(src, ['ထောင့်ကွက်', 'ရေမီးစုံ']).map((s) => s.text).join('')).toBe(src);
  });

  it('tag မရှိ / စာသား အလွတ် → မူရင်း အတိုင်း (ခလုတ် ၀ ခု)', () => {
    expect(linkifyTags('ထောင့်ကွက် ပါသည်', [])).toEqual([{ text: 'ထောင့်ကွက် ပါသည်' }]);
    expect(linkifyTags('', ['ထောင့်ကွက်'])).toEqual([{ text: '' }]);
    expect(linkifyTags(null, ['ထောင့်ကွက်'])).toEqual([{ text: '' }]);
  });

  it('tag များ ဆက်တိုက် ကပ်နေလျှင်လည်း ခလုတ် နှစ်ခု ဖြစ်သည်', () => {
    const segs = linkifyTags('ထောင့်ကွက်ရေမီးစုံ', ['ထောင့်ကွက်', 'ရေမီးစုံ']);
    expect(segs).toEqual([
      { text: 'ထောင့်ကွက်', tag: 'ထောင့်ကွက်' },
      { text: 'ရေမီးစုံ', tag: 'ရေမီးစုံ' },
    ]);
  });
});
