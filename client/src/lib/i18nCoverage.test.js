// ============================================================
//  🛡️ i18n coverage guard — `t('မြန်မာ…')` key တိုင်း ဘာသာပြန် ရှိရမည်
// ------------------------------------------------------------
//  ဘာကာလဲ — ကုဒ်ထဲ `t('မြန်မာ…')` / `tr('မြန်မာ…')` ဖြင့် ဘာသာပြန် ဖွင့်ထားသော်လည်း
//  အဘိဓာန် (lang-en.js · lang-zh.js · EN_SITE · ZH_SITE) ထဲ entry မထည့်မိလျှင်
//  English/中文 ရွေးထားချိန် ထို စာသားသည် **မြန်မာလိုသာ ကျန်နေသည်** — မျက်နှာပြင်တွင်
//  လွယ်လွယ် သတိမထားမိနိုင်သဖြင့် အကြိမ်ကြိမ် လွတ်ကျခဲ့သည် (banner · Login OTP ·
//  loan-calculator စသည့် တစ်မျက်နှာလုံး ကျန်ခဲ့ဖူးသည်)။ တစ်ခုချင်း လိုက်ရှာခြင်းက
//  ထပ်ခါတလဲလဲ လွတ်ကျမှုကို မတားနိုင်သဖြင့် ဤ guard က အလိုအလျောက် ဖမ်းသည်။
//
//  အဆင့် ၂ ဆင့် —
//   ① strict  — ဖောက်သည် တိုက်ရိုက် မြင်ရသည့် စာမျက်နှာများ (`pages/public/**`,
//      `pages/Login.jsx`, `pages/ResetPassword.jsx`)။ EN · ZH **နှစ်မျိုးလုံး** ရှိရမည်။
//      baseline ဖြင့် ဖုံးလို့ မရပါ — လွတ်လျှင် CI ကျသည်။
//   ② ratchet — ကျန် admin/portal များ။ ရှိရင်းစွဲ အကြွေးများကို `i18nCoverage.baseline.json`
//      တွင် မှတ်ထားပြီး **အသစ် ထပ်တိုးလာခြင်း** ကို ပိတ်သည်။ ဘာသာပြန် ဖြည့်လိုက်သည့်
//      key ကို baseline မှ ဖျက်ရမည် (မဖျက်လျှင် ဤ test က ဖမ်းသည် — စာရင်း ဆက်သေးလာစေရ)။
//      ပြန်ထုတ်ရန်:  cd client && npm run i18n:baseline
//
//  မှတ်ချက် — ဒေတာ (အိမ်ခြံမြေ ခေါင်းစဉ် · မြို့နယ် · ကြော်ငြာ စသည်) သည် DB မှ လာသဖြင့်
//  ဤ guard ၏ အပိုင်း မဟုတ်ပါ (Admin → ဘာသာပြန် မှ ဖြည့်ရသည်)။
// ============================================================
import { describe, it, expect } from 'vitest';
import {
  BASELINE_FILE,
  STRICT_PREFIXES,
  computeMissing,
  isStrict,
  readBaseline,
  scanCode,
  scanUsedKeys,
  sourceFiles,
} from './i18nCoverage.js';

const missing = computeMissing();
const baseline = readBaseline();
const { en, zh, used, strictMissing } = missing;

/** `file:line  key` — ၃ ခုအထိသာ (test output မရှည်စေရ) */
function report(hits, limit = 15) {
  const seen = new Set();
  const lines = [];
  for (const h of hits) {
    const id = `${h.file}:${h.key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    lines.push(`  ${h.file}:${h.line}  ${h.key}`);
  }
  return lines.slice(0, limit).join('\n') + (lines.length > limit ? `\n  … စုစုပေါင်း ${lines.length} နေရာ` : '');
}

describe('i18n coverage — scanner ကိုယ်တိုင်', () => {
  it('scanner က ဖိုင်/ဘာသာပြန်/အဘိဓာန် များကို တကယ် ဖတ်နိုင်သည် (အလွတ် pass မဖြစ်ရ)', () => {
    expect(sourceFiles().length).toBeGreaterThan(100);
    expect(new Set(used.map((h) => h.key)).size).toBeGreaterThan(1500);
    expect(en.size).toBeGreaterThan(2500);
    expect(zh.size).toBeGreaterThan(600);
    // scanner key နှင့် အဘိဓာန် key ကို တူညီသော နည်းဖြင့် ဖတ်ကြောင်း (escape/normalize မကွဲရ)
    const overlap = new Set(used.map((h) => h.key));
    expect([...overlap].filter((k) => en.has(k)).length).toBeGreaterThan(1000);
    // strict scope တွင် ဖိုင် ၁၀ ခုအထက် ရှိရမည် (မဟုတ်လျှင် prefix ပြောင်းသွားပြီး ① က အလုပ်မလုပ်တော့ပါ)
    expect(sourceFiles().filter(isStrict).length).toBeGreaterThan(10);
    expect(STRICT_PREFIXES.length).toBeGreaterThan(2);
  });

  it('alias · member call · template · partial များကို မှန်ကန်စွာ ခွဲခြားသည်', () => {
    const keys = scanCode(`
      const { t: tr } = useLang();
      const a = t('မီနူး');
      const b = tr('ဖုန်း');
      const c = T('ဧရိယာ');
      const d = x.t('မကျေး');           // member call — t() မဟုတ်
      const e = t(\`မီနူး\`);            // template — မစစ်နိုင်
      const f = t('စတုရန်း' + unit);      // partial — key မဟုတ်
      const g = t('Menu');               // English — key မဟုတ်
      const h = tr(MONTHS[m]);           // dynamic — မစစ်နိုင်
    `).map((h) => h.key);
    expect(keys).toEqual(['မီနူး', 'ဖုန်း', 'ဧရိယာ']);
  });
});

describe('i18n coverage — ① ဖောက်သည် မြင်ရသည့် စာမျက်နှာများ (baseline မရ)', () => {
  it('pages/public · Login · ResetPassword တွင် မြန်မာစာ လုံးဝ မကျန်ရ (EN · ZH)', () => {
    const enGaps = strictMissing.filter((h) => !en.has(h.key));
    const zhGaps = strictMissing.filter((h) => !zh.has(h.key));
    expect(
      zhGaps,
      `中文 ဘာသာပြန် မရှိသေးပါ — ဖောက်သည် 中文 ရွေးလျှင် English သို့ ကျသည် `
      + `(lang-zh.js + ZH_SITE နှစ်ခုလုံးတွင် ဖည့်ပါ):\n${report(zhGaps)}`,
    ).toEqual([]);
    expect(
      enGaps,
      `English ဘာသာပြန် မရှိသေးပါ — ဖောက်သည် English ရွေးလျှင် မြန်မာစာ ကျန်နေမည် `
      + `(lang-en.js + EN_SITE နှစ်ခုလုံးတွင် ဖည့်ပါ):\n${report(enGaps)}`,
    ).toEqual([]);
    // strict scope ကို တကယ် စစ်နေကြောင်း — ထို ဖိုင်များတွင် key အနည်းဆုံး ၃၀၀ ခုတော့ ရှိရမည်
    // (prefix ပြောင်းသွား / scope အလွတ်ဖြစ်သွားလျှင် ဤ test က ဖမ်းသည်)
    const strictKeys = new Set(used.filter((h) => isStrict(h.file)).map((h) => h.key));
    expect(strictKeys.size).toBeGreaterThan(300);
  });
});

describe('i18n coverage — ② ကျန် admin/portal (ratchet)', () => {
  const outside = (hits) => hits.filter((h) => !isStrict(h.file));
  const newEn = outside(missing.missingEn).filter((h) => !baseline.missingEn.includes(h.key));
  const newZh = outside(missing.missingZh).filter((h) => !baseline.missingZh.includes(h.key));

  it('baseline ထဲ တကယ် ရှိသည် (မဟုတ်လျှင် ratchet အလုပ်မလုပ်ပါ)', () => {
    // admin/portal တွင် English အကြွေး အားလုံး ဆပ်ပြီး — ယခုမှစ၍ EN key အသစ် လွတ်ကျလျှင်
    // baseline ဖြင့် ဖုံးလို့ ရမည် မဟုတ်တော့ပါ (ရည်ရွယ်ချက်ရှိလျှင် writeBaseline ဖြင့် ထည့်ရမည်)
    expect(baseline.missingEn).toEqual([]);
    expect(baseline.missingZh.length).toBeGreaterThan(100);
  });

  it('English ဘာသာပြန် အသစ် လွတ်ကျခြင်း မရှိရ', () => {
    expect(
      newEn,
      `t() ဖွင့်ထားသော်လည်း lang-en.js ထဲ entry မရှိသေး (ဖည့်ပါ — သို့မဟုတ် ရည်ရွယ်ချက်ရှိလျှင် `
      + `\`npm run i18n:baseline\` ဖြင့် မှတ်ပါ):\n${report(newEn)}`,
    ).toEqual([]);
  });

  it('中文 ဘာသာပြန် အသစ် လွတ်ကျခြင်း မရှိရ', () => {
    expect(
      newZh,
      `t() ဖွင့်ထားသော်လည်း lang-zh.js ထဲ entry မရှိသေး (中文 — English သို့ ကျမည်):\n${report(newZh)}`,
    ).toEqual([]);
  });

  it('baseline သည် ဆက်ဆက်သေး — ဘာသာပြန် ဖြည့်ပြီးသား key များ ဖျက်ပြီး ဖြစ်ရမည်', () => {
    const staleEn = baseline.missingEn.filter((k) => en.has(k));
    const staleZh = baseline.missingZh.filter((k) => zh.has(k));
    expect(
      [...staleEn.map((k) => `missingEn: ${k}`), ...staleZh.map((k) => `missingZh: ${k}`)],
      `ဤ key များသည် ယခု ဘာသာပြန် ရှိပြီးဖြစ်သည် — baseline မှ ဖျက်ရမည် `
      + `(cd client && npm run i18n:baseline):\n  ${[...staleEn, ...staleZh].slice(0, 15).join('\n  ')}`,
    ).toEqual([]);
  });

  it('baseline ဖိုင် ပုံစံ မှန်ရမည် (စီပြီး · ထပ်မနေရ — diff သေးစေရ)', () => {
    for (const [label, list] of [['missingEn', baseline.missingEn], ['missingZh', baseline.missingZh]]) {
      expect(list, `${label} ထပ်နေသည်`).toEqual([...new Set(list)]);
      expect(list, `${label} စီထားရမည် (a→z)`).toEqual([...list].sort());
    }
    expect(BASELINE_FILE).toContain('i18nCoverage.baseline.json');
  });
});
