// ============================================================
//  i18n audit scanner guard — `npm run i18n:audit` ၏ အခြေခံ စစ်ဆေးမှုများ
// ------------------------------------------------------------
//  ဤ test က audit script က "ဘယ်နေရာ wrap လုပ်နိုင်သည်" ဟု ထောက်ပြသည့် အခြေခံအပိုင်း
//  (comment/string/JSX text ခွဲထုတ်မှု · အဘိဓာန် တိုက်စစ်မှု · wrap ပြီးသား ချန်မှု)
//  မှန်ကန်နေမှုကို ကာကွယ်သည် — audit မှားလျှင် ဖတ်သူလည်း လမ်းလွဲမည်။
// ============================================================
import { describe, it, expect } from 'vitest';
import {
  AUDIT_DIRS,
  CONTENT_FILES,
  bucketOf,
  dictStatus,
  lexSource,
  scanEnglishFile,
  scanEnglishLabels,
  scanHardcoded,
  scanHardcodedFile,
  scanLabelReads,
  scanTextRuns,
  shadowingParams,
  summarizeEnglish,
  summarizeHardcoded,
} from './i18nAudit.js';
import { readDictionaries } from './i18nCoverage.js';

/** စမ်းသပ်ရန် အဘိဓာန် — key ၂ ခုသာ (မြန်မာ → English) */
const dicts = {
  en: new Set(['ပုံဖျက်ရန်', 'မီနူး']),
  zh: new Set(['ပုံဖျက်ရန်']),
};

describe('i18n audit — lexer', () => {
  it('comment နှင့် string အတွင်းပိုင်းကို ဖုံးထားသည် (မူရင်း အလျား တူညီ)', () => {
    const code = [
      "// ဒီ comment ထဲက မြန်မာ — စစ်ရမည် မဟုတ်",
      "const a = 'မြန်မာ စာသား'; /* မြန်မာ block */",
      'const b = "ပုံဖျက်ရန်";',
    ].join('\n');
    const { masked, strings } = lexSource(code);
    expect(masked.length).toBe(code.length);
    expect(masked.split('\n').length).toBe(code.split('\n').length);
    // comment/string အတွင်းက မြန်မာစာ အားလုံး ဖုံးသွားရမည် (masked ထဲ မကျန်ရ)
    expect(/[\u1000-\u109F]/.test(masked)).toBe(false);
    // string တန်ဖိုးများ ပြန်ရမည် (comment ထဲက မပါရ)
    expect(strings.map((s) => s.value)).toEqual(['မြန်မာ စာသား', 'ပုံဖျက်ရန်']);
  });

  it('string ထဲက // နှင့် comment ထဲက quote ကို မှားမခွဲ', () => {
    const code = "const u = 'https://a.b/c'; // 'မြန်မာ'\nconst v = 'မီနူး';";
    const { masked, strings } = lexSource(code);
    expect(strings.map((s) => s.value)).toEqual(['https://a.b/c', 'မီနူး']);
    expect(masked).not.toMatch(/[\u1000-\u109F]/);
  });

  it('JSX text run ကို ရှာသည် — expression/ကုဒ်စာ မရောစေရ', () => {
    const code = [
      '<div>',
      '  ပုံဖျက်ရန်',
      '</div>',
      ');//',
      'မီနူး',
    ].join('\n');
    const { masked } = lexSource(code);
    const runs = scanTextRuns(masked).map((r) => r.text);
    expect(runs).toContain('ပုံဖျက်ရန်');
    // `);//` ပြီးနောက် လိုင်းက JSX text မဟုတ် (boundary မကိုက်) — ချန်ရမည်
    expect(runs).not.toContain('မီနူး');
  });
});

describe('i18n audit — ခွဲခြားမှု (candidate)', () => {
  const code = `
    export default function Page() {
      const { t } = useLang();
      const OPTIONS = [{ value: 'x', label: 'ပုံဖျက်ရန်' }];   // config ဇယား
      const label = 'မီနူး';                                     // JS expr
      const css = 'input[placeholder*="မီနူး"]';                 // ကုဒ်စာသား
      return (
        <div placeholder="ပုံဖျက်ရန်" value="မီနူး">
          ပုံဖျက်ရန်
          {i.label}
          {t('မီနူး')}
          {toast('ပုံဖျက်ရန်')}
        </div>
      );
    }
  `;
  const hits = scanHardcodedFile('synthetic.jsx', code, dicts);
  const find = (pred) => hits.filter(pred);

  it('JSX text ကို jsx-text အဖြစ် မှတ်သည် · wrap ပြီးသား t() ကို ချန်သည်', () => {
    const text = find((h) => h.kind === 'jsx-text');
    expect(text.map((h) => h.key)).toEqual(['ပုံဖျက်ရန်']);
    expect(text[0].bucket).toBe('wrap-now');
    // `{t('မီနူး')}` ကို candidate အဖြစ် မထည့်ရ
    expect(hits.some((h) => h.kind === 'js-literal' && h.key === 'မီနူး' && h.subtype === 'expr')).toBe(true);
    expect(find((h) => h.subtype === 'call:t')).toHaveLength(0);
  });

  it('attribute · UI call · config · ကုဒ်စာသား ကို ခွဲသည်', () => {
    const buckets = hits.map((h) => `${h.subtype}|${h.bucket}`);
    expect(buckets).toContain('attr:placeholder|wrap-now');   // safe attribute
    expect(buckets).toContain('attr:value|attr-data');        // ဒေတာ — ကိုယ်တိုင် စစ်ရန်
    expect(buckets).toContain('call:toast|wrap-now');         // UI helper
    expect(buckets).toContain('obj:label|wrap-config');       // config ဇယား
    expect(buckets).toContain('code|code-data');              // CSS selector
  });

  it('label ဖတ်ချက်ကို ရှာသည် ({x.label} ပုံစံ)', () => {
    const reads = scanLabelReads(lexSource(code).masked);
    expect(reads.map((r) => r.expr)).toContain('i.label');
  });

  it('bucketOf — အဘိဓာန် မရှိသေးသည့် စာသားကို needs-dict ဟု ခွဲသည်', () => {
    expect(bucketOf({ kind: 'jsx-unknown', subtype: null, hasEn: false, hasZh: false })).toBe('needs-dict');
    expect(bucketOf({ kind: 'jsx-text', subtype: null, hasEn: true, hasZh: true })).toBe('wrap-now');
    expect(bucketOf({ kind: 'label-read', subtype: 'f.label' })).toBe('label-read');
  });
});

describe('i18n audit — တကယ့် project', () => {
  const scan = scanHardcoded({ dirs: AUDIT_DIRS });

  it('admin/portal ဖိုင်များကို ဖတ်နိုင်သည် (အလွတ် pass မဖြစ်ရ)', () => {
    expect(scan.files.length).toBeGreaterThan(20);
    expect(scan.failures).toEqual([]);
    // အဘိဓာန် key နှင့် ကိုက်သည့် candidate တွေ တကယ် ရှိသည်
    expect(scan.hits.length).toBeGreaterThan(50);
    expect(scan.hits.some((h) => h.bucket === 'wrap-now')).toBe(true);
  });

  it('Help လက်စွဲ content ဖိုင်များကို default တွင် ချန်သည် (--content ဖြင့် ထည့်နိုင်)', () => {
    expect(CONTENT_FILES.size).toBeGreaterThan(0);
    for (const f of CONTENT_FILES) expect(scan.files.some((x) => x.rel === f)).toBe(false);
    const withContent = scanHardcoded({ dirs: AUDIT_DIRS, includeContent: true });
    for (const f of CONTENT_FILES) expect(withContent.files.some((x) => x.rel === f)).toBe(true);
  });

  it('dictStatus — အဘိဓာန် ၂ ခုလုံး/တစ်ခုတည်း ရှိမှုကို မှန်ကန် ခွဲသည်', () => {
    const { en, zh } = readDictionaries();
    const key = 'အသုံးပြုသူ';
    expect(dictStatus(key, { en, zh })).toEqual({ hasEn: en.has(key), hasZh: zh.has(key) });
    expect(dictStatus('မရှိသည့် key အမှတ် ၁', { en, zh })).toEqual({ hasEn: false, hasZh: false });
  });

  it('summarizeHardcoded — bucket/ဖိုင် အလိုက် ရေတွက်မှု မှန်သည်', () => {
    const s = summarizeHardcoded(scan.hits);
    const bucketTotal = [...s.byBucket.values()].reduce((a, b) => a + b.length, 0);
    const fileTotal = [...s.byFile.values()].reduce((a, f) => a + f.total, 0);
    expect(bucketTotal).toBe(scan.hits.length);
    expect(fileTotal).toBe(scan.hits.length);
  });

  it('shadowingParams — `.map((t) => …)` ကဲ့သို့ အန္တရာယ်ရှိ param ကို ရှာသည်', () => {
    const code = 'items.map((t) => <option key={t} value={t} />);\nconst f = (tr) => tr;\n';
    const lines = shadowingParams(code).map((s) => s.params);
    expect(lines).toEqual(['t', 'tr']);
  });
});

// ------------------------------------------------------------
//  မြန်မာ mode တွင် အင်္ဂလိပ် ပေါ်နေသည့် စာသား — `t()` သည် my mode တွင် key ကို အတိုင်း ပြန်သဖြင့်
//  English key = English UI။ ဤ guard က ထို အမျိုးအစားကို audit က လွတ်မကျစေရန် ကာသည်။
// ------------------------------------------------------------
describe('i18n audit — အင်္ဂလိပ် key (မြန်မာ mode)', () => {
  it('t() နှင့် label prop ကို ရှာသည် · မြန်မာ/URL/email/ဒေတာ ကို ချန်သည်', () => {
    const code = [
      "const NAV = [{ label: 'Dashboard', name: 'audience' }, { label: 'အိမ်ခြံမြေ' }];",
      "const el = <h2>{t('Social Post Import')}</h2>;",
      "const url = 'https://ex.com/path'; const mail = 'a@b.c'; const px = '1400px';",
      "const q = t('မြန်မာ စာသား');",
    ].join('\n');
    const hits = scanEnglishFile('pages/admin/X.jsx', code, dicts);
    const keys = hits.map((h) => h.key);
    expect(keys).toContain('Dashboard');
    expect(keys).toContain('Social Post Import');
    expect(hits.find((h) => h.key === 'Dashboard').where).toBe('label');
    expect(hits.find((h) => h.key === 'Social Post Import').where).toBe('t()');
    expect(keys).not.toContain('https://ex.com/path');
    expect(keys).not.toContain('a@b.c');
    expect(keys).not.toContain('မြန်မာ စာသား');
    expect(keys).not.toContain('audience');
  });

  it('တကယ့် project — AdminLayout (sidebar) တွင် အင်္ဂလိပ် label မ ကျန်ရ (2026-09-23 တွင် မြန်မာလို ပြောင်းပြီး)', () => {
    const { hits, files } = scanEnglishLabels();
    expect(files.length).toBeGreaterThan(100);
    const nav = hits.filter((h) => h.file === 'components/AdminLayout.jsx').map((h) => h.key);
    // မြန်မာ mode တွင် `t()` က key ကို အတိုင်း ပြန်သဖြင့် ဤ key များ ပြန်ပေါ်လာလျှင် label များ
    // တစ်ဖန် အင်္ဂလိပ် ဖြစ်သွားသည် — ဤစာရင်းက ထို regression ကို ဖမ်းသည်။
    for (const k of ['Dashboard', 'Social Post Import', 'Administration', 'Backup & Restore', 'Customer View']) {
      expect(nav).not.toContain(k);
    }
  });

  it('summarizeEnglish — key/site အရေအတွက် တိုက်စစ်', () => {
    const { hits } = scanEnglishLabels();
    const s = summarizeEnglish(hits);
    expect(s.sites).toBe(hits.length);
    expect(s.keyCount).toBe(new Set(hits.map((h) => h.key)).size);
    expect(s.sitesByWhere.wrapped).toBeGreaterThan(0);
    expect(s.sitesByWhere.props).toBeGreaterThan(0);
  });
});
