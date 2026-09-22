// ============================================================
//  🌐 AI ဘာသာပြန် helper test — prompt ဖန်တီးခြင်း + တုံ့ပြန်ချက် စစ်ထုတ်ခြင်း
//
//  အရေးကြီးဆုံး စစ်ဆေးချက် — AI က **တောင်းမထားသည့်** key/field ပြန်လာလျှင်
//  (သို့) markdown fence/စကားလုံးပို ပါလာလျှင် DB ထဲ မဝင်ရ — parseTranslateReply က
//  ဖြတ်ပစ်ရမည် (prompt injection / hallucination ကာကွယ်မှု)။
//
//  Run: npm test (test/translate.test.js ပါ)
// ============================================================

// ⚠️ lib/translate.js က gemini.js (→ db.js) ကို import သည် — DB မလိုအောင်
//    မရသော DATABASE_URL ထားသည် (gemini.js ၏ loadOnce က catch လုပ်ပြီး env သာ သုံးသည်)
process.env.DATABASE_URL = 'postgres://nouser:wrong@127.0.0.1:1/nowhere';

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const { buildTranslatePrompt, parseTranslateReply, LANG_NAMES } = await import('../src/lib/translate.js');

const ITEMS = [
  { key: 'properties:7', fields: { title: 'အိမ် ရောင်းရန်', address: 'ရန်ကုန်' } },
  { key: 'announcements:3', fields: { title: 'သတင်း' } },
];

describe('🌐 translate — prompt', () => {
  it('ဘာသာစကား အမည်နှင့် id တိုင်း prompt ထဲ ပါသည်', () => {
    const p = buildTranslatePrompt(ITEMS, 'en');
    assert.ok(p.includes(LANG_NAMES.en));
    assert.ok(p.includes('properties:7'));
    assert.ok(p.includes('announcements:3'));
    assert.ok(p.includes('အိမ် ရောင်းရန်'), 'မြန်မာမူရင်း စာသား ပါရမည်');
    assert.ok(p.includes('STRICT JSON'), 'JSON သာ ပြန်ရန် ညွှန်ကြားရမည်');
  });

  it('zh prompt သည် 中文 ဘာသာစကားကို တောင်းသည်', () => {
    const p = buildTranslatePrompt(ITEMS, 'zh');
    assert.ok(p.includes(LANG_NAMES.zh));
  });
});

describe('🌐 translate — အကြံပြုချက် စစ်ထုတ်ခြင်း', () => {
  it('မှန်ကန်သော JSON ကို ဖတ်သည်', () => {
    const out = parseTranslateReply(
      JSON.stringify({ 'properties:7': { title: 'House for sale', address: 'Yangon' } }),
      ITEMS,
    );
    assert.deepEqual(out, { 'properties:7': { title: 'House for sale', address: 'Yangon' } });
  });

  it('markdown fence ပါလာလျှင်ပါ ဖတ်နိုင်သည်', () => {
    const out = parseTranslateReply(
      '```json\n{"announcements:3":{"title":"News"}}\n```',
      ITEMS,
    );
    assert.deepEqual(out, { 'announcements:3': { title: 'News' } });
  });

  it('တောင်းမထားသည့် id/field ကို ဖြတ်ပစ်သည် (prompt injection ကာကွယ်မှု)', () => {
    const out = parseTranslateReply(
      JSON.stringify({
        'properties:7': { title: 'House', address: 'Yangon', price: '999', i18n: 'hack' },
        'properties:99': { title: 'မထည့်ရ' },
        'users:1': { password_hash: 'x' },
      }),
      ITEMS,
    );
    assert.deepEqual(Object.keys(out), ['properties:7']);
    assert.deepEqual(Object.keys(out['properties:7']), ['title', 'address']);
  });

  it('JSON မဟုတ်သော/ဗလာ တုံ့ပြန်ချက် → {} (crash မဖြစ်)', () => {
    assert.deepEqual(parseTranslateReply('ကောင်းပါပြီ', ITEMS), {});
    assert.deepEqual(parseTranslateReply('', ITEMS), {});
    assert.deepEqual(parseTranslateReply(null, ITEMS), {});
    assert.deepEqual(parseTranslateReply('[1,2,3]', ITEMS), {});
  });

  it('ဗလာ/ကွက်လပ် တန်ဖိုး နှင့် array တန်ဖိုး ကို ချန်လှပ်သည်', () => {
    const out = parseTranslateReply(
      JSON.stringify({ 'properties:7': { title: '   ', address: ['bad'] } }),
      ITEMS,
    );
    assert.deepEqual(out, {});
  });
});
