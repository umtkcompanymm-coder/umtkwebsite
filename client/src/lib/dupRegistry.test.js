// ============================================================
//  🧬 Duplicate (mirror) drift guard
// ------------------------------------------------------------
//  ဘာကာလဲ — project ထဲတွင် import ဖြင့် မစုနိုင်သေးသည့် မိတ္တူ ကုဒ်တုံးများ ရှိသည်
//  (`lib/dupRegistry.js` တွင် စာရင်း + အကြောင်းရင်း)။ တစ်ဖက်တည်း ပြင်မိလျှင် ကျန်တစ်ဖက်
//  တိတ်တဆိတ် ကွဲသွားသည် — ဤ test က ထို **drift** ကို ဖမ်းသည်။
//
//  ✅ de-dup (ရှင်းခြင်း) လုပ်လျှင် FAIL မဖြစ်ပါ — source ထဲ symbol မရှိတော့လျှင်
//     `resolved` ဟု အစီရင်ခံသာ ပေးသည်။ ဖမ်းသည်မှာ "ဖိုင် နှစ်ခုလုံး ရှိပြီး body မတူခြင်း" တစ်မျိုး။
//
//  ⚠️ guard ကိုယ်တိုင် အလွတ် pass မဖြစ်စေရ — engine (extractor · normalize) ကို inline
//     fixture များဖြင့် သီးခြား စစ်ထားသည် (အောက် ①)။
//
//  မှတ်တမ်း — group တိုင်း၏ id ကို `docs/CODE-CHANGELOG.md` (§1 မိတ္တူမြေပုံ) တွင် ရေးရမည်
//  (registry နှင့် လူဖတ်သည့် မှတ်တမ်း ကွဲမသွားစေရ)။
// ============================================================
import { describe, it, expect } from 'vitest';
import {
  CHANGELOG_FILE,
  GROUPS,
  auditGroups,
  normalizeBody,
  readSource,
  sliceDeclaration,
} from './dupRegistry.js';

const results = auditGroups();
const mirror = results.filter((r) => r.kind === 'mirror');
const drift = mirror.filter((r) => r.status === 'drift');
const resolved = mirror.filter((r) => r.status === 'resolved');

/** drift တစ်ခုကို လူဖတ်လို့ရသည့် စာသားအဖြစ် */
function driftReport() {
  const lines = [];
  for (const g of drift) {
    lines.push(`▸ ${g.id}  (${g.area})`);
    for (const u of g.units.filter((x) => x.presentCount >= 2 && !x.same)) {
      lines.push(`   · ${u.symbol} — ${u.differing.length} ဖိုင် ကွဲနေသည် (စံ: ${u.baseFile})`);
      lines.push(`     ကွဲသည့် ဖိုင်: ${u.differing.join(' · ')}`);
    }
    lines.push(`   ↳ ပြန်ညှိရန်: ${g.dedup}`);
  }
  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────
//  ① engine — extractor/normalize တကယ် အလုပ်လုပ်ကြောင်း
// ─────────────────────────────────────────────────────────────
describe('dup registry — engine', () => {
  it('sliceDeclaration — function · arrow · object body များကို မှန်ကန်စွာ ဖြတ်သည်', () => {
    const src = [
      "const BEFORE = 1;",
      "function target(a, b) {",
      "  const s = '} not the end {';   // comment ထဲက brace ကို မရေတွက်ရ",
      "  if (a) { return { x: b }; }",
      "  return `tpl ${b} end`;",
      "}",
      "const AFTER = 2;",
    ].join('\n');
    const cut = sliceDeclaration(src, 'target');
    expect(cut).toBeTruthy();
    expect(normalizeBody(cut)).toBe(
      "function target(a, b) { const s = '} not the end {'; if (a) { return { x: b }; } return `tpl ${b} end`; }",
    );
    expect(cut).not.toContain('AFTER');
    expect(cut).not.toContain('BEFORE');
  });

  it('sliceDeclaration — one-line const သည် နောက် declaration ကို မစားရ', () => {
    const src = "const AREA_FIELD = '@area';\nconst NEXT = 5;\n";
    expect(normalizeBody(sliceDeclaration(src, 'AREA_FIELD'))).toBe("const AREA_FIELD = '@area'");
    // `;` မပါသည့် (ASI) const လည်း လိုင်း အဆုံးတွင် ရပ်ရမည်
    const asi = "const EXPORTED = '@area'\nconst NEXT = 5;\n";
    expect(normalizeBody(sliceDeclaration(asi, 'EXPORTED'))).toBe("const EXPORTED = '@area'");
  });

  it('sliceDeclaration — export const / export function များကိုလည်း ဖြတ်သည်', () => {
    const src = "export const KYAT_PER_LAKH = 100000;\nexport const OTHER = 1;\n";
    // ⚠️ အစ `export ` ကို normalizeBody က ဖျက်သည် (client/server export ပုံစံ မတူလျှင် false drift မဖြစ်စေရ)
    expect(normalizeBody(sliceDeclaration(src, 'KYAT_PER_LAKH'))).toBe('const KYAT_PER_LAKH = 100000');
    const fn = "export async function loadThings() {\n  return 1;\n}\n";
    expect(normalizeBody(sliceDeclaration(fn, 'loadThings'))).toBe('async function loadThings() { return 1; }');
  });

  it('normalizeBody — comment/space/`;` ကွာခြားချက်ကို drift ဟု မယူပါ', () => {
    const a = 'function f(x) {\n  // ရှင်းလင်းချက်\n  return x + 1;\n}';
    const b = 'function f(x) { /* နောက် ပုံစံ */ return x + 1; }';
    expect(normalizeBody(a)).toBe(normalizeBody(b));
    // ကုဒ် တကယ် ကွဲလျှင် မူ မတူဘဲ ကျန်ရမည်
    expect(normalizeBody('function f(x) { return x + 2; }')).not.toBe(normalizeBody(a));
  });
});

// ─────────────────────────────────────────────────────────────
//  ② drift guard — မိတ္တူ group တစ်ခုချင်းစီ
// ─────────────────────────────────────────────────────────────
describe('dup registry — mirror drift guard', () => {
  for (const g of mirror) {
    it(`${g.id} — မိတ္တူတုံးများ တူညီရမည် (${g.area})`, () => {
      const bad = g.units.filter((u) => u.presentCount >= 2 && !u.same);
      expect(
        bad.map((u) => u.symbol),
        `⚠️ မိတ္တူ ကွဲနေသည် — ${g.id}\n${driftReport()}`,
      ).toEqual([]);
    });
  }

  it('mirror group များ drift လုံးဝ မရှိရ', () => {
    expect(drift.map((g) => g.id), `⚠️ မိတ္တူ ကွဲနေသည့် group:\n${driftReport()}`).toEqual([]);
  });

  it('resolved (de-dup ပြီး) group များ — FAIL မဖြစ်စေရ၊ အစီရင်ခံသာ', () => {
    // de-dup လုပ်ပြီးသား group များကို registry မှ ဖျက်နိုင်ပြီ — error မတက်ပါ
    expect(resolved.every((g) => g.kind === 'mirror')).toBe(true);
    if (resolved.length) {
      console.info(
        `ℹ️ de-dup ပြီးသား group ${resolved.length} ခု — registry (lib/dupRegistry.js) မှ `
        + `ဖျက်နိုင်ပြီ: ${resolved.map((g) => g.id).join(', ')}`,
      );
    }
  });
});

// ─────────────────────────────────────────────────────────────
//  ③ registry ကိုယ်တိုင် မှန်ကန်ကြောင်း + မှတ်တမ်းနှင့် တိုက်စစ်
// ─────────────────────────────────────────────────────────────
describe('dup registry — registry/မှတ်တမ်း တိုက်စစ်', () => {
  it('group id များ မထပ်ရ · area/why/dedup ဖြည့်ထားရမည် · kind မှန်ရမည်', () => {
    const ids = GROUPS.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of GROUPS) {
      expect(['mirror', 'divergence', 'external']).toContain(g.kind);
      expect(g.area, `${g.id}: area`).toBeTruthy();
      expect((g.why || '').length, `${g.id}: why (ဘာကြောင့် မိတ္တူ ဖြစ်နေသည်)`).toBeGreaterThan(20);
      expect((g.dedup || '').length, `${g.id}: dedup (ဘယ်လို ရှင်းရမလဲ / ဘာသတိထားရမလဲ)`).toBeGreaterThan(10);
    }
    // guard က တကယ် စစ်နေကြောင်း — mirror group အနည်းဆုံး ၁ ခု ရှိရမည်
    expect(mirror.length).toBeGreaterThan(0);
  });

  it('mirror group — unit တိုင်းတွင် source ≥ ၂ ဖိုင် ရှိရမည်', () => {
    for (const g of GROUPS.filter((x) => x.kind === 'mirror')) {
      expect(g.units?.length, `${g.id}: units`).toBeGreaterThan(0);
      for (const u of g.units) {
        expect(u.sources.length, `${g.id}/${u.symbol}: မိတ္တူ ဖိုင် ၂ ခုအထက်`).toBeGreaterThanOrEqual(2);
        expect(new Set(u.sources).size, `${g.id}/${u.symbol}: x ဖိုင် ထပ်နေသည်`).toBe(u.sources.length);
      }
    }
  });

  it('guardTest ညွှန်းထားသည့် ဖိုင်များ တကယ် ရှိရမည် (guard လွတ်မနေစေရ)', () => {
    for (const g of GROUPS.filter((x) => x.guardTest)) {
      expect(readSource(g.guardTest), `${g.id}: ${g.guardTest} မရှိတော့ပါ`).toBeTruthy();
    }
  });

  it('မှတ်တမ်း (docs/CODE-CHANGELOG.md) တွင် group id အားလုံး ရေးထားရမည်', () => {
    const doc = readSource(CHANGELOG_FILE);
    expect(doc, `${CHANGELOG_FILE} ဖတ်မရပါ`).toBeTruthy();
    const missing = GROUPS.map((g) => g.id).filter((id) => !doc.includes(id));
    expect(
      missing,
      'မိတ္တူ group အသစ် ထည့်လျှင် `docs/CODE-CHANGELOG.md` §1 မြေပုံထဲပါ ထည့်ပါ '
      + `(registry နှင့် မှတ်တမ်း တူညီရမည်):\n  ${missing.join('\n  ')}`,
    ).toEqual([]);
  });
});
