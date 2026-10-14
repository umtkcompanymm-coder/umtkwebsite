// ============================================================
//  🧱 import boundary guard — တစ်လွှာ ပြင်လျှင် အခြား လွှာထဲ တိတ်ဆိတ်စွာ မဝင်နိုင်ရ
// ------------------------------------------------------------
//  ဘာကာလဲ — ကုဒ် တစ်ခု ပြင်တိုင်း အခြား ကုဒ် ထိခိုက်ခြင်း ကို လုံးဝ ရပ်တန့်လို့ မရပါ။
//  ရပ်တန့်နိုင်သည်က **မမြင်ဘဲ** ကျိုးကျခြင်း ဖြစ်သည် — ဥပမာ `lib/plots.js` (pure ·
//  node/jsdom မလိုဘဲ စမ်းနိုင်သည်) က UI component တစ်ခုကို import လိုက်လျှင် မြေပုံ logic
//  တစ်ခုလုံး စမ်းလို့ မရတော့ဘဲ အမှား တစ်ခုက အားလုံးသို့ ပျံ့သွားသည်။
//
//  ⚠️ စည်းမျဉ်း အသစ်/ချွင်းချက် အသစ် ထည့်ရာတွင် `scripts/check-import-boundaries.mjs`
//  ထိပ် က RULES / LIB_UI_EXCEPTIONS တွင် **အကြောင်းရင်း ရေးပြီး** ထည့်ရမည် —
//  ထိုအခါ ချိတ်ဆက်မှု အသစ် တစ်ခု ဖြစ်လာခြင်းက ရည်ရွယ်ချက်ရှိရှိ ဖြစ်လာသည် (ဤ guard က ဖမ်းသည်)။
// ============================================================
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// ⚠️ import.meta.url ကို ဤနေရာတွင် မသုံးပါ — jsdom environment အောက်တွင်
// `new URL('../../..', import.meta.url)` သည် http://localhost/ သို့ လွဲသွားသဖြင့်
// ROOT ကို checker ဆွဲထုတ်သည့် ဖိုင်တွင် တွက်ပြီး ပြန်သုံးသည်
const { findViolations, LIB_UI_EXCEPTIONS, SERVER_LIB_IMPORTS, RULES, ROOT } =
  await import('../../../scripts/check-import-boundaries.mjs');

/** repo-root relative path → ဖိုင် တကယ် ရှိလား */
const existsFromRoot = (rel) => fs.existsSync(path.join(ROOT, rel));

describe('🧱 import boundary — လွှာ ဖြတ် ချိတ်ဆက်မှု guard', () => {
  it('guard ကိုယ်တိုင် တကယ် စစ်နေသည် (အတုအယောက် ချိုးဖောက်မှုကို ဖမ်းမိသည်)', () => {
    const hits = findViolations({
      files: ['client/src/lib/fake.js', 'client/src/components/Fake.jsx', 'server/src/lib/fake.js'],
      readFile: (rel) => {
        if (rel.includes('client/src/lib/fake')) return "import T from '../components/Real.jsx';";
        if (rel.includes('client/src/components/Fake')) return "import P from '../pages/SomePage.jsx';";
        return "import R from '../routes/real.js';";
      },
    });
    const rules = hits.map((h) => h.rule);
    expect(rules).toContain('client-lib-is-bottom-layer');
    expect(rules).toContain('client-components-not-pages');
    expect(rules).toContain('server-lib-pure');
  });

  it('လက်ရှိ ကုဒ်တွင် ချိုးဖောက်မှု လုံးဝ မရှိ (lib → UI · client → server · server → client …)', () => {
    expect(findViolations(), 'ဤ ချိုးဖောက်မှုများကို ရည်ရွယ်ချက်ရှိရှိ ဖြေရှင်းပါ (သို့) ချွင်းချက် ရေးပါ').toEqual([]);
  });

  it('စည်းမျဉ်း/ချွင်းချက် စာရင်း တကယ် ရှိသည် (ဖိုင် မရှိလျှင် အလွတ် pass မဖြစ်ရ)', () => {
    expect(RULES.length).toBeGreaterThanOrEqual(6);
    expect(LIB_UI_EXCEPTIONS.length).toBeGreaterThan(0);
    // ချွင်းချက် စာရင်း ဟောင်းမသွားရ — ဖျက်ထားသည့် ဖိုင် ပါနေလျှင် ဤ test က ဖမ်းသည်
    for (const rel of LIB_UI_EXCEPTIONS) {
      expect(existsFromRoot(rel), `ချွင်းချက် စာရင်းထဲက ${rel} မရှိတော့ပါ — စာရင်း ပြန်ရှင်းပါ`).toBe(true);
    }
  });

  it('server lib → middleware ခွင့်ပြုချက်သည် ကျဉ်းမြောင်းသည် (specifier တစ်ခုချင်း · ဖိုင် တကယ် ရှိရ)', () => {
    const entries = Object.entries(SERVER_LIB_IMPORTS);
    expect(entries.length).toBeLessThanOrEqual(4);
    for (const [rel, specs] of entries) {
      expect(existsFromRoot(rel), `${rel} မရှိတော့ပါ`).toBe(true);
      expect(specs.length, `${rel} — ဖိုင် တစ်ခုလုံး ခွင့်ပြုလိုက်သည်`).toBeLessThanOrEqual(2);
      // ခွင့်ပြုထားသည့် specifier ကိုယ်တိုင်လည်း တကယ့် ဖိုင် ဖြစ်ရမည် (ဖျက်လိုက်လျှင် စာရင်း ဟောင်း)
      for (const spec of specs) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec));
        expect(existsFromRoot(target), `${rel} → ${spec} — ဖိုင် မရှိတော့ပါ`).toBe(true);
      }
    }
  });
});
