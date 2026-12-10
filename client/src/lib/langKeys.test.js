// lang dictionary guard — my→en dictionary များတွင် key ထပ်ခြင်း (duplicate) မရှိစေရန်
// ရည်ရွယ်ချက် (တကယ် ဖြစ်ခဲ့ဖူးသည့် အမှား ၂ မျိုး):
//   ၁။ lang-en.js တွင် key ကို ၂ ကြိမ် (၃ ကြိမ်) ရေးမိလျှင် JavaScript object တွင် **နောက်ဆုံး တန်ဖိုးသာ**
//       အောင်သည် — ရှေးဦးစွာ ရေးထားသည့် ဘာသာပြန်က တိတ်တဆိတ် သေသွားသည်။ ဥပမာ 'ဖွင့်ထား'/'ပိတ်ထား' ကို
//       'Active'/'Inactive' ဟု ရေးပြီးမှ 'Open'/'Closed' ဟု ထပ်ရေးမိလို့ အကောင့် status badge က
//       English UI တွင် "Open"/"Closed" ဖြစ်နေခဲ့သည်။
//   ၂။ first-paint dict (lang-site-en.js) နှင့် lazy dict (lang-en.js) နှစ်ခု **တန်ဖိုး မတူ** ဖြစ်နေလျှင် —
//       page ပထမဆုံး ပေါ်ချိန် (SITE_EN) နှင့် dict ဆွဲပြီးချိန် (lang-en) တွင် စာသား ပြောင်းသွားသည်။
//       t() က `dicts[lang] || SITE_DICTS[lang]` ဖြစ်လို့ lang-en.js က ဦးစားပေးသည် —
//       ထို့ကြောင့် SITE_EN ၏ key/tန်ဖိုးသည် lang-en.js ၏ runtime dict နှင့် ကိုက်ရမည်။
//       R17 (2026-12-02) — ယခု lang-en.js ကိုယ်တိုင် `...SITE_EN` ဖြင့် ပေါင်းသဖြင့်
//       တစ်နေရာတည်း အရင်းအမြစ် ဖြစ်သည် (ဤ test က ခွဲထွက်မှုကို ဆက်ကာကွယ်သည်)။
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import EN from '../context/lang-en.js';
import ZH from '../context/lang-zh.js';
// R17 (2026-12-02) — first-paint dict များကို LangContext.jsx မှ ခွဲထုတ်ပြီး module သီးသန့် ဖြစ်သည်
// (lang-en.js/lang-zh.js က `...SITE_EN`/`...SITE_ZH` ဖြင့် ပေါင်းသဖြင့် key တစ်ခုလျှင် နေရာ တစ်ခုတည်း)
import SITE_EN from '../context/lang-site-en.js';
import SITE_ZH from '../context/lang-site-zh.js';

const here = dirname(fileURLToPath(import.meta.url));
const CONTEXT_DIR = resolve(here, '../context');

// `  'မြန်မာ': 'English',` — dictionary ထဲက entry တစ်ခု
// indent ကို ၂ ကွက် ဟု တင်းကြပ် မစစ်ပါ — ၁ ကွက် (သို့) tab ဖြစ်နေသည့် key ကို guard က
// တိတ်တဆိတ် ကျော်သွားလျှင် duplicate ကို ရှာမတွေ့တော့ပါ (key ကိုယ်တိုင် '  • ' ဖြင့် စသည့်
// entry တစ်ခု ဤဖိုင်များတွင် တကယ် ရှိသည်)။
const ENTRY_RE = /^\s+[\x27"](.*?)[\x27"]\s*:\s*[\x27"](.*)[\x27"]\s*,?\s*$/;
const KEY_RE = /^\s+[\x27"](.*?)[\x27"]\s*:/;

/** key → { value, lines[] } · single-line string မဟုတ်သည့် entry များကို `odd` ထဲ ခွဲထုတ်သည် */
function parseDictionary(source, label) {
  const entries = new Map();
  const odd = [];
  source.split('\n').forEach((line, i) => {
    if (line.includes('\r')) line = line.replace(/\r$/, '');
    const key = KEY_RE.exec(line);
    if (!key) return;
    const entry = ENTRY_RE.exec(line);
    if (!entry) {
      odd.push(`${label}:${i + 1} ${line.trim().slice(0, 60)}`);
      return;
    }
    const hit = entries.get(entry[1]);
    if (hit) {
      hit.lines.push(i + 1);
      hit.values.push(entry[2]);
    } else {
      entries.set(entry[1], { value: entry[2], lines: [i + 1], values: [entry[2]] });
    }
  });
  return { entries, odd };
}

const langFiles = readdirSync(CONTEXT_DIR).filter((f) => /^lang-.*\.js$/.test(f)).sort();

// ဘာသာစကား တစ်ခုစီရဲ့ first-paint dict (module) ↔ lazy dict (lang-*.js) တွဲ
const SITE_DICT_BY_FILE = {
  'lang-en.js': { site: 'lang-site-en.js', siteDict: SITE_EN, full: EN, minEntries: 1000 },
  // 中文 — ဘာသာပြန် တစ်ခုချင်း ထည့်နေဆဲ ဖြစ်လို့ EN ထက် နည်းသည် (မပါသေး key → English fallback)
  'lang-zh.js': { site: 'lang-site-zh.js', siteDict: SITE_ZH, full: ZH, minEntries: 150 },
};

/** client/src ရှိ ဖိုင်အားလုံးထဲတွင် ထို စာသားကို တကယ် သုံးနေသလား (typo/dead key ဖမ်းရန်) */
function usedStrings() {
  const CLIENT_SRC = resolve(here, '..');
  // server/src နှင့် shared/ ကိုပါ ဖတ်သည် — Help လက်စွဲ (steps/tips/warnings) စာသားများသည်
  // server/src/routes/help.js တွင် ရှိပြီး client က server မှ ရလာသည့် စာသားကို t() ဖြင့် ဘာသာပြန်သည်။
  // ထို key များကို မစစ်လျှင် မှန်ကန်သည့် ဘာသာပြန်ကို "dead key" ဟု မှားပြီး ကျမည်။
  const ROOTS = [CLIENT_SRC, resolve(here, '../../../server/src'), resolve(here, '../../../shared')];
  const out = [];
  const walk = (dir) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = resolve(dir, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (/\.(jsx?|mjs|sql)$/.test(ent.name)) {
        // dictionary ဖိုင်များ ကိုယ်တိုင်နှင့် test ဖိုင်များကို ချန် (ကိုယ့်ကိုယ်ကို သက်သေမပြစေရ)
        if (/^lang-.*\.js$/.test(ent.name) || /\.test\./.test(ent.name)) continue;
        out.push(readFileSync(p, 'utf8'));
      }
    }
  };
  ROOTS.forEach(walk);
  return out.join('\n');
}

describe('lang dictionary guard', () => {
  it('dictionary ဖိုင် အနည်းဆုံး တစ်ခု ရှိရမည်', () => {
    expect(langFiles.length).toBeGreaterThan(0);
  });

  for (const file of langFiles) {
    const source = readFileSync(resolve(CONTEXT_DIR, file), 'utf8');

    it(`${file} — key တစ်ခုစီ တစ်ကြိမ်သာ (duplicate မရှိ)`, () => {
      const { entries } = parseDictionary(source, file);
      const duplicates = [...entries]
        .filter(([, hit]) => hit.lines.length > 1)
        .map(([key, hit]) => `${key}  →  lines ${hit.lines.join(', ')}`);
      expect(
        duplicates,
        'key ထပ်နေသည် — JS object တွင် နောက်ဆုံး တန်ဖိုးသာ အောင်သဖြင့် အရင် ဘာသာပြန် တိတ်တဆိတ် သေသည်',
      ).toEqual([]);
    });

    it(`${file} — key တိုင်း single-line string value ဖြစ်ရမည် (scanner မှန်ကန်စွာ ဖတ်နိုင်ရန်)`, () => {
      const { odd } = parseDictionary(source, file);
      expect(odd, 'object/array value (သို့) multi-line entry တွေ့သည် — guard က မဖတ်နိုင်တော့ပါ').toEqual([]);
    });

    it(`${file} — key ဗလာ ('') မရှိရ (ထိုသို့ရှိလျှင် မည်သည့် စာသားကိုမှ မညွှန်းတော့ပါ)`, () => {
      const { entries } = parseDictionary(source, file);
      const empty = [...entries.keys()].filter((key) => key.trim() === '');
      expect(empty).toEqual([]);
    });

    it(`${file} — scanner တကယ် key ရှာနိုင်ကြောင်း (အလွတ် pass မဖြစ်ရ)`, () => {
      const { entries } = parseDictionary(source, file);
      expect(entries.size).toBeGreaterThan(SITE_DICT_BY_FILE[file]?.minEntries ?? 100);
    });
  }

  it('scanner သည် key တစ်ခုမှ ကျော်မသွားရ (indent/quote format ကြောင့် blind spot မဖြစ်ရ)', () => {
    const parsed = parseDictionary(readFileSync(resolve(CONTEXT_DIR, 'lang-en.js'), 'utf8'), 'lang-en.js').entries;
    // `import EN` သည် duplicate key များကို ပေါင်းပြီး တကယ့် key အရေအတွက် ပေးသည် —
    // source scan က ထိုအရေအတွက်အောက် နည်းနေလျှင် format အသစ် တစ်မျိုးကို scanner က မဖတ်နိုင်ခြင်း ဖြစ်သည်
    // lang-en.js သည် site dict ကို spread လုပ်သဖြင့် runtime key = ဖိုင် ထဲက key + site key
    expect(parsed.size + Object.keys(SITE_EN).length).toBe(Object.keys(EN).length);
  });

  for (const file of ['lang-site-en.js', 'lang-site-zh.js']) {
    it(`${file} ထဲတွင် duplicate key မရှိရ`, () => {
      const { entries } = parseDictionary(readFileSync(resolve(CONTEXT_DIR, file), 'utf8'), file);
      const duplicates = [...entries]
        .filter(([, hit]) => hit.lines.length > 1)
        .map(([key, hit]) => `${key}  →  lines ${hit.lines.join(', ')}`);
      expect(duplicates).toEqual([]);
    });
  }

  for (const [file, cfg] of Object.entries(SITE_DICT_BY_FILE)) {
    const full = cfg.full;
    const site = cfg.siteDict;

    it(`${cfg.site} ၏ key တိုင်း ${file} တွင် ပါရမည် (လွဲချော်လျှင် ${cfg.site} UI တွင် မြန်မာစာ ကျန်နေမည်)`, () => {
      const missing = Object.keys(site).filter((key) => !Object.prototype.hasOwnProperty.call(full, key));
      expect(missing).toEqual([]);
    });

    it(`${cfg.site} နှင့် ${file} — key တူလျှင် တန်ဖိုးလည်း တူရမည် (first paint ↔ lazy dict ကွဲသွားမည်)`, () => {
      const mismatch = Object.entries(site)
        .filter(([key, value]) => Object.prototype.hasOwnProperty.call(full, key) && full[key] !== value)
        .map(([key, value]) => `${key}\n    ${cfg.site} (module): ${value}\n    ${file} (runtime): ${full[key]}`);
      expect(mismatch).toEqual([]);
    });
  }

  it('lang-zh.js — key တိုင်း client/src တွင် တကယ် သုံးနေသည့် စာသား ဖြစ်ရမည် (typo · dead entry ဖမ်းရန်)', () => {
    const used = usedStrings();
    const entries = parseDictionary(readFileSync(resolve(CONTEXT_DIR, 'lang-zh.js'), 'utf8'), 'lang-zh.js').entries;
    const dead = [...entries.keys()].filter((key) => !used.includes(key));
    expect(
      dead,
      'ဤ key များကို client/src တွင် တစ်နေရာမှ ရှာမတွေ့ပါ — မြန်မာစာ ရိုက်မှား (typo) ဖြစ်နိုင်သည် '
      + '(ထိုသို့ဖြစ်လျှင် ဘာသာပြန်က အလုပ်မလုပ်ဘဲ တိတ်တဆိတ် သေနေမည်)',
    ).toEqual([]);
  });
});
