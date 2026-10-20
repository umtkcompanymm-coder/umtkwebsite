// ============================================================
//  Data i18n fill tests — `src/lib/i18nFill.js` (pure — DB မလို)
// ------------------------------------------------------------
//  ၁။ lookup/merge/plan သည် မြန်မာမူရင်း ကော်လံကို **မထိ**၊ ရှိပြီးသား ဘာသာပြန် **မဖျက်**
//  ၂။ လွတ်နေသည့် အကွက်သာ ဖြည့် — ထပ် run လျှင် ဘာမှ ပြောင်းစရာ မရှိ (idempotent)
//  ၃။ **ပို့ဆောင်မည့် glossary** (`data/i18n-translations.json`) မှန်ကန်ရမည် — ဇယား/ကော်လံ အမည်
//     TRANSLATABLE နှင့် ကိုက်ရမည် (ဥပမာ `properties.titel` ကဲ့သို့ typo မဖြစ်ရ)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FILL_LANGS,
  buildLookup,
  hasMyanmar,
  lookupTranslation,
  mergeTranslations,
  normalizeSource,
  planFills,
  summarizePlan,
  validateGlossary,
} from '../src/lib/i18nFill.js';
import { CANONICAL_SETTINGS, TRANSLATABLE } from '../src/lib/i18n.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GLOSSARY_FILE = path.join(HERE, '..', 'data', 'i18n-translations.json');

const glossary = {
  properties: {
    title: { 'မြေကွက် အရောင်း': { en: 'Land plot for sale', zh: '地块出售' } },
  },
};

describe('i18n fill — normalize/lookup', () => {
  it('normalizeSource — ZWSP/BOM ဖြုတ် · whitespace ချုံ့', () => {
    assert.equal(normalizeSource('  မြေကွက်\u200b\n အရောင်း  '), 'မြေကွက် အရောင်း');
    assert.equal(normalizeSource('a\t\tb'), 'a b');
    assert.equal(normalizeSource(null), '');
  });

  it('hasMyanmar — မြန်မာစာ ပါမှ true (English သီးသန့် ဒေတာ ကို "ဘာသာပြန် လိုသည်" မ မှတ်ရ)', () => {
    assert.equal(hasMyanmar('မြေကွက်'), true);
    assert.equal(hasMyanmar('Land plot → ၄၅၃၃'), true);
    assert.equal(hasMyanmar('#ef4444'), false);
    assert.equal(hasMyanmar('Free'), false);
    assert.equal(hasMyanmar(null), false);
  });

  it('buildLookup — ဇယား+ကော်လံ တစ်ခုစီ၏ စာသား → ဘာသာပြန် (normalize လုပ်ပြီး)', () => {
    const map = buildLookup(glossary, 'properties', 'title');
    assert.equal(map.get('မြေကွက် အရောင်း').en, 'Land plot for sale');
    assert.equal(buildLookup(glossary, 'properties', 'description').size, 0);
    assert.equal(buildLookup(glossary, 'knowledge', 'title').size, 0);
  });

  it('lookupTranslation — space တစ်လုံး ကွာလျင်လည်း ကိုက်သည် (မြန်မာစာ space ထုံးစံ)', () => {
    const map = buildLookup(glossary, 'properties', 'title');
    assert.equal(lookupTranslation(map, 'မြေကွက် အရောင်း').en, 'Land plot for sale');
    assert.equal(lookupTranslation(map, 'မြေကွက်အရောင်း').en, 'Land plot for sale');
    assert.equal(lookupTranslation(map, 'မြေကွက်\u200b  အရောင်း\n'), map.get('မြေကွက် အရောင်း'));
    assert.equal(lookupTranslation(map, 'မရှိသည့် စာသား'), null);
  });
});

describe('i18n fill — merge (idempotent, မဖျက်ခြင်း)', () => {
  it('ရှိပြီးသား en/zh/အကွက် တိုင်းကို ထိန်း — လွတ်နေသည့် အကွက်သာ ထည့်', () => {
    const existing = { en: { title: 'Existing', description: 'Keep me' }, zh: {} };
    const merged = mergeTranslations(existing, { en: { title: 'New', description: 'Nope' }, zh: { title: '标题' } });
    assert.equal(merged.en.title, 'Existing');
    assert.equal(merged.en.description, 'Keep me');
    assert.equal(merged.zh.title, '标题');
    // မူရင်း object ကို မ ပြောင်း (pure)
    assert.equal(existing.zh.title, undefined);
  });

  it('i18n မရှိ/မမှန် ဖြစ်နေလျှင်လည် အသစ် ဖန်တီး', () => {
    assert.deepEqual(mergeTranslations(null, { en: { title: 'A' } }), { en: { title: 'A' } });
    assert.deepEqual(mergeTranslations([], { zh: { title: 'B' } }), { zh: { title: 'B' } });
  });
});

describe('i18n fill — planFills', () => {
  const rows = [
    { ref: 1, i18n: null, title: 'မြေကွက် အရောင်း', description: 'မြန်မာ ဖော်ပြချက်' },
    { ref: 2, i18n: { en: { title: 'Done' }, zh: { title: '已译' } }, title: 'မြေကွက် အရောင်း' },
    { ref: 3, i18n: null, title: 'Land plot' },
  ];

  it('glossary ရှိသည့် အကွက် ဖြည့်သည် · ရှိပြီးသား/မြန်မာမဟုတ်သည့် အကွက် ချန် · glossary မရှိလျှင် unmatched', () => {
    const plan = planFills(rows, ['title', 'description'], glossary, 'properties');
    assert.equal(plan.updates.length, 1);
    assert.equal(plan.updates[0].ref, 1);
    assert.deepEqual(plan.updates[0].i18n, { en: { title: 'Land plot for sale' }, zh: { title: '地块出售' } });
    // #1 ၏ description သည် glossary ထဲ မရှိ → unmatched အဖြစ် တင်ပြ (တိတ်တဆိတ် မချန်)
    assert.deepEqual(plan.unmatched.map((u) => `${u.ref}:${u.field}`), ['1:description']);
    // #2 = ဘာသာပြန် ပြည့်ပြီး · #3 = မြန်မာစာ မဟုတ် → နှစ်ခုလုံး မ ထိ
    assert.equal(plan.updates.some((u) => u.ref === 2 || u.ref === 3), false);
  });

  it('ထပ် run လျှင် (apply ပြီးနောက်) ဘာမှ မ ပြောင်း — idempotent', () => {
    const first = planFills(rows, ['title', 'description'], glossary, 'properties');
    const applied = rows.map((r) => {
      const hit = first.updates.find((u) => u.ref === r.ref);
      return hit ? { ...r, i18n: hit.i18n } : r;
    });
    const second = planFills(applied, ['title', 'description'], glossary, 'properties');
    assert.equal(second.updates.length, 0);
    assert.equal(summarizePlan(second).values, 0);
  });

  it('summarizePlan — row/အကွက် ရေတွက်မှု မှန်သည်', () => {
    const plan = planFills(rows, ['title', 'description'], glossary, 'properties');
    const s = summarizePlan(plan);
    assert.equal(s.rows, 1);
    assert.equal(s.values, 2); // en + zh
    assert.deepEqual(s.fields, ['title']);
    assert.equal(s.unmatched, 1);
  });
});

describe('i18n fill — ပို့ဆောင်မည့် glossary', () => {
  const raw = JSON.parse(fs.readFileSync(GLOSSARY_FILE, 'utf8'));

  it('ဖိုင်သည် မှန်ကန်သည် (key တိုင်း မြန်မာစာ · en/zh နှစ်မျိုးလုံး မရှိလျှင် ကျသည်)', () => {
    const v = validateGlossary(raw);
    assert.deepEqual(v.problems, []);
    assert.ok(v.entries > 50, `glossary entry ${v.entries} — နည်းလွန်းသည်`);
  });

  it('ဇယား/ကော်လံ အမည် အားလုံး TRANSLATABLE နှင့် ကိုက်သည် (typo ဖြင့် တိတ်တဆိတ် လွတ်မကျရ)', () => {
    for (const [table, fields] of Object.entries(raw)) {
      if (table.startsWith('_')) continue; // `_note`
      assert.ok(TRANSLATABLE[table], `glossary ထဲ မသိသော ဇယား: ${table}`);
      for (const field of Object.keys(fields)) {
        assert.ok(TRANSLATABLE[table].includes(field), `${table}.${field} — TRANSLATABLE ထဲ မရှိ`);
      }
    }
  });

  it('မူရင်း ကော်လံ ဖြစ်နိုင်သည့် တန်ဖိုးများ (canonical settings key) ကို glossary ထဲ မ ထည့်ရ', () => {
    for (const key of CANONICAL_SETTINGS) {
      assert.equal(raw.settings?.['value']?.[key], undefined, `${key} — ဒေတာ key ဖြစ်သဖြင့် ဘာသာပြန် မ လိုပါ`);
    }
  });

  it('FILL_LANGS — my (မူရင်း) မပါရ (မြန်မာမူရင်း ကော်လံ ကို အစားထိုး မ လုပ်ရ)', () => {
    assert.deepEqual(FILL_LANGS, ['en', 'zh']);
  });
});
