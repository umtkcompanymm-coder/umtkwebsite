// ============================================================
//  Data i18n tests — မြန်မာ မူရင်း ကော်လံများ **ဘယ်တော့မှ မပြောင်း** ဆိုသည့် အာမခံချက်
//  ------------------------------------------------------------
//  ၁။ unit — lib/i18n.js (sanitize/localize/fallback) — DB မလို
//  ၂။ integration (API round-trip) — api.test.js တွင် (DB + server fixture ကို အဲ့ဒီမှာ ပိုင်သည် —
//     test DB တစ်ခုတည်း ဖြစ်လို့ file ၂ ခု တစ်ပြိုင်နက် run လျှင် clash ဖြစ်သည်)
//  Run: cd server && npm test
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeI18n,
  localizeRow,
  localizeRows,
  localizeSettings,
  normalizeLang,
  langOf,
  normalizeI18nInput,
  pushI18nUpdate,
  translationState,
  locationLabels,
  TRANSLATABLE,
} from '../src/lib/i18n.js';

// ------------------------------------------------------------
// ၁။ unit — sanitize
// ------------------------------------------------------------
describe('i18n — sanitizeI18n (လုံခြုံသော shape သာ သိမ်း)', () => {
  const F = ['title', 'description'];

  it('ခွင့်ပြုထားသော ဘာသာ/အကွက် သာ ကျန်သည် (mass-assignment ကာကွယ်)', () => {
    const out = sanitizeI18n({
      en: { title: 'House', description: 'Nice', code: 'HACK', id: 5 },
      zh: { title: '房屋' },
      fr: { title: 'Maison' },   // မသိသော ဘာသာ
      my: { title: 'မြန်မာ' },    // မူရင်း ဘာသာ — i18n ထဲ မသိမ်း (ကော်လံက မူရင်း)
    }, F);
    assert.deepEqual(out, { en: { title: 'House', description: 'Nice' }, zh: { title: '房屋' } });
  });

  it('တန်ဖိုး ဗလာ/ကွက်လပ် → ထို ဘာသာပြန် မရှိဟု ယူ (fallback ပြန်လုပ်မည်)', () => {
    const out = sanitizeI18n({ en: { title: '   ', description: 'ok' } }, F);
    assert.deepEqual(out, { en: { description: 'ok' } });
  });

  it('object မဟုတ်သော input (array/string/null) → {} (request မချိုး)', () => {
    for (const bad of [null, undefined, 'title', 42, [], [{ en: {} }]]) {
      assert.deepEqual(sanitizeI18n(bad, F), {});
    }
    assert.deepEqual(sanitizeI18n({ en: 'nope', zh: ['x'] }, F), {});
  });

  it('အလွန်ရှည်သော တန်ဖိုး → 8000 char တွင် ဖြတ်', () => {
    const out = sanitizeI18n({ en: { title: 'x'.repeat(9000) } }, F);
    assert.equal(out.en.title.length, 8000);
  });

  it('normalizeI18nInput — undefined ဆိုလျှင် "မထိ" (ok:false) · array ဆိုလျှင်လည်း မထိ', () => {
    assert.equal(normalizeI18nInput(undefined, 'properties').ok, false);
    assert.equal(normalizeI18nInput(['x'], 'properties').ok, false);
    const ok = normalizeI18nInput({ en: { title: 'Hi' } }, 'properties');
    assert.equal(ok.ok, true);
    assert.deepEqual(JSON.parse(ok.value), { en: { title: 'Hi' } });
  });

  it('pushI18nUpdate — SQL placeholder ကို မှန်ကန်စွာ ထည့်သည်', () => {
    const sets = ['title = $1'];
    const params = ['မြန်မာ'];
    assert.equal(pushI18nUpdate(sets, params, undefined, 'knowledge'), false);
    assert.equal(sets.length, 1);
    assert.equal(pushI18nUpdate(sets, params, { en: { title: 'EN' } }, 'knowledge'), true);
    assert.deepEqual(sets, ['title = $1', 'i18n = $2::jsonb']);
    assert.deepEqual(params, ['မြန်မာ', JSON.stringify({ en: { title: 'EN' } })]);
  });
});

// ------------------------------------------------------------
// ၂။ unit — localize (fallback အစီအစဉ်)
// ------------------------------------------------------------
describe('i18n — localizeRow (မြန်မာ မူရင်း မထိ · fallback မှန်)', () => {
  const row = {
    id: 1,
    title: 'အိမ် ရောင်းရန်',
    description: 'အသေးစိတ်',
    address: 'ရန်ကုန်',
    price: 100,
    i18n: { en: { title: 'House for sale' }, zh: { title: '房屋出售', description: '详细' } },
  };

  it("lang='my' (default) → မြန်မာ မူရင်း အတိုင်း", () => {
    const out = localizeRow(row, 'my', 'properties');
    assert.equal(out.title, 'အိမ် ရောင်းရန်');
    assert.equal(out.description, 'အသေးစိတ်');
  });

  it("lang='en' → English ရှိသည့် အကွက်သာ လဲ · ကျန်က မြန်မာ မူရင်း (ဗလာ မဖြစ်)", () => {
    const out = localizeRow(row, 'en', 'properties');
    assert.equal(out.title, 'House for sale');
    assert.equal(out.description, 'အသေးစိတ်'); // en မရှိ → မြန်မာ မူရင်း
    assert.equal(out.address, 'ရန်ကုန်');
    assert.equal(out.price, 100);                 // ဘာသာပြန် မလုပ်သည့် အကွက်
  });

  it("lang='zh' → 中文 ရှိသည် ဦးစား · မရှိသော အကွက် en → မြန်မာ", () => {
    const out = localizeRow(row, 'zh', 'properties');
    assert.equal(out.title, '房屋出售');
    assert.equal(out.description, '详细');
    assert.equal(out.address, 'ရန်ကုန်'); // zh/en မရှိ → မြန်မာ
  });

  it(' 中文/en လုံးဝ မရှိသော row → မြန်မာ မူရင်း (ပျက်မသွား)', () => {
    const bare = { title: 'မြေကွက်', i18n: {} };
    assert.equal(localizeRow(bare, 'en', 'properties').title, 'မြေကွက်');
    assert.equal(localizeRow(bare, 'zh', 'properties').title, 'မြေကွက်');
    assert.equal(localizeRow({ title: 'x' }, 'zh', 'properties').title, 'x'); // i18n column မရှိသော row
  });

  it('row ကို မထိ (mutation မရှိ) · i18n ကော်လံ response ထဲ မပါ', () => {
    const snapshot = JSON.stringify(row);
    const out = localizeRow(row, 'en', 'properties');
    assert.equal(JSON.stringify(row), snapshot, 'မူရင်း row ပြောင်းသွားသည်');
    assert.equal(out.i18n, undefined);
    assert.notEqual(out, row);
    assert.equal(localizeRows([row], 'en', 'properties').length, 1);
  });

  it('မသိသော ဘာသာစကား → မြန်မာ (default) · normalizeLang', () => {
    assert.equal(normalizeLang('fr'), 'my');
    assert.equal(normalizeLang('EN'), 'en');
    assert.equal(normalizeLang('zh-CN'), 'zh');
    assert.equal(normalizeLang('zh-TW,zh;q=0.9'), 'zh');
    assert.equal(normalizeLang(''), 'my');
  });

  it('langOf — ?lang= သာ အသုံး · မပါလျှင် my (Accept-Language ကို လုံးဝ မလိုက်)', () => {
    assert.equal(langOf({ query: { lang: 'zh' } }), 'zh');
    assert.equal(langOf({ query: { lang: 'en' } }), 'en');
    // ⚠️ browser ၏ Accept-Language (en-US) ကို လိုက်လျှင် — မြန်မာ website ကြည့်နေသူပါ
    //    English data ရမည် (site ဘာသာနှင့် data ဘာသာ ကွဲ)။ ထို့ကြောင့် မလိုက်ပါ။
    assert.equal(langOf({ query: {}, headers: { 'accept-language': 'en-US,en;q=0.9' } }), 'my');
    assert.equal(langOf({ query: {}, headers: {} }), 'my');
    assert.equal(langOf({ query: { lang: 'xx' }, headers: { 'accept-language': 'en' } }), 'my');
    assert.equal(langOf(undefined), 'my');
  });

  it('translationState — ဘာသာပြန် မပြည့်သေး အကွက်များကို ပြန် (base ဗလာ အကွက် မရေတွက်)', () => {
    const st = translationState({ title: 'အိမ်', description: '', i18n: { en: { title: 'x' } } }, ['title', 'description']);
    assert.deepEqual(st, { en: [], zh: ['title'] });
  });

  it('localizeSettings — settings key အလိုက် ဘာသာပြန် (fallback my → value မူရင်း)', () => {
    const map = { company_name: 'တောင်သာစံ', phone: '09xxxx' };
    const i18n = { company_name: { en: { value: 'Taung Tha San' }, zh: { value: '东塔桑' } } };
    assert.equal(localizeSettings(map, i18n, 'en').company_name, 'Taung Tha San');
    assert.equal(localizeSettings(map, i18n, 'zh').company_name, '东塔桑');
    assert.equal(localizeSettings(map, i18n, 'my').company_name, 'တောင်သာစံ');
    assert.equal(localizeSettings(map, i18n, 'zh').phone, '09xxxx'); // ဘာသာပြန် မရှိ → မူရင်း
  });
});

// ------------------------------------------------------------
// ၃။ locationNames — နေရာနာမည် (တိုင်း/မြို့နယ်/ရပ်ကွက်) ဘာသာပြန် map (migration 023)
// ------------------------------------------------------------
describe('i18n — locationLabels (နေရာနာမည် ဘာသာပြန် · တန်ဖိုး မထိ)', () => {
  const rows = [
    { region: 'ရန်ကုန်', township: '', ward: '', i18n: { en: { region: 'Yangon' }, zh: { region: '仰光' } } },
    { region: 'ရန်ကုန်', township: 'မြောက်ဒဂုံ', ward: '', i18n: { en: { township: 'North Dagon' } } },
    { region: 'မန္တလေး', township: 'ပြင်ဦးလွင်', ward: '', i18n: {} }, // ဘာသာပြန် မရှိ
  ];

  it('မြန်မာ (default) — map အလွတ် ပြန် (fetch/အလုပ် မလို · တန်ဖိုးများ မထိ)', () => {
    assert.deepEqual(locationLabels(rows, 'my'), {});
    assert.deepEqual(locationLabels(rows, undefined), {});
  });

  it('en — ဘာသာပြန် ရှိသည့် နာမည်များသာ ပါသည် (မရှိသည့် နာမည် မပါ — client က မူရင်း ပြမည်)', () => {
    const out = locationLabels(rows, 'en');
    assert.equal(out['ရန်ကုန်'], 'Yangon');
    assert.equal(out['မြောက်ဒဂုံ'], 'North Dagon');
    assert.equal(out['ပြင်ဦးလွင်'], undefined);
  });

  it('zh — zh မရှိသည့် အကွက်တွင် en သို့ ဆက် (မြန်မာ ပြန်မဖြစ်)', () => {
    const out = locationLabels(rows, 'zh');
    assert.equal(out['ရန်ကုန်'], '仰光');
    assert.equal(out['မြောက်ဒဂုံ'], 'North Dagon'); // zh မရှိ → en
  });

  it('locations သည် ဘာသာပြန်နိုင်သည့် ဇယားစာရင်းထဲ ပါသည် (region · township · ward)', () => {
    assert.deepEqual(TRANSLATABLE.locations, ['region', 'township', 'ward']);
  });
});

