// ============================================================
//  🌐 i18n audit — `npm run i18n:audit`
// ------------------------------------------------------------
//  admin/portal စာမျက်နှာများ၏ ဘာသာပြန် အခြေအနေကို **ထပ်ခါထပ်ခါ** တိုင်းတာသည့် script။
//
//   ① အဘိဓာန် လွှမ်းခြုံမှု (ratchet) — `t()` key တိုင်း EN/中文 ရှိမရှိ · baseline နှင့် တိုက်စစ်
//   ② Hardcoded မြန်မာစာ — `t()` အပြင်ဘက် ကျန်နေသည့် စာသားများ (wrap လုပ်နိုင်သည် / အဘိဓာန် လိုသည်)
//   ③ ဖိုင် အလိုက် အများဆုံး နေရာများ + နမူနာ (hardcoded မြန်မာစာ)
//   ④ မြန်မာ mode တွင် **အင်္ဂလိပ်** လို ကျန်နေသည့် စာသား — `t()` သည် my mode တွင် စာသားကို
//      အတိုင်း ပြန်သဖြင့် English key = English UI (sidebar label များ အပါအဝင် · scope = `src` တစ်ခုလုံး)
//   ⑤ ⚠️ `t`/`tr` ကို parameter အမည်အဖြစ် သုံးထားသည့် function များ (wrap လုပ်မီ စစ်ရန်)
//
//  Flags —
//    --json           machine-readable JSON (CI/tooling အတွက်)
//    --top=N          ဖိုင် စာရင်း N ခုအထိ (default 12)
//    --samples=N      နမူနာ N ခုအထိ (default 8)
//    --file=substr    ဖိုင် အမည် စစ်ထုတ်ရန် (ဥပမာ --file=Properties)
//    --dirs=a,b       default: pages/admin,pages/portal
//    --content        Help လက်စွဲ content ဖိုင် ၂ ခုကိုပါ ထည့် (default: ချန် — admin တည်းဖြတ်သည့် ဒေတာ)
//    --strict         ဖောက်သည် မြင်ရသည့် လွတ်ကျမှု ရှိလျှင် (သို့) baseline ထက် အသစ် တိုးလျှင် exit 1
//
//  ⚠️ ဤ script သည် ဘာကိုမှ မ run ခြင်း မပြောင်းပါ (read-only)။  တကယ် wrap လုပ်ခြင်း/ဖြည့်ခြင်းကို
//  လူက အတည်ပြုပြီးမှ လုပ်ရမည် — ဤ script က "ဘယ်နေရာ ကျန်နေလဲ" ကို ထောက်ပြသည်။
// ============================================================
import {
  AUDIT_DIRS,
  CONTENT_FILES,
  scanEnglishLabels,
  scanHardcoded,
  shadowingParams,
  summarizeEnglish,
  summarizeHardcoded,
} from '../src/lib/i18nAudit.js';
import { computeMissing, isStrict, readBaseline } from '../src/lib/i18nCoverage.js';
import fs from 'node:fs';

const argv = process.argv.slice(2);
const flag = (name, fallback = null) => {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf('=');
  return eq < 0 ? true : hit.slice(eq + 1);
};
const AS_JSON = Boolean(flag('json'));
const STRICT = Boolean(flag('strict'));
const TOP = Number(flag('top', 12));
const SAMPLES = Number(flag('samples', 8));
const FILE_FILTER = flag('file', null);
const INCLUDE_CONTENT = Boolean(flag('content'));
const DIRS = String(flag('dirs', AUDIT_DIRS.join(','))).split(',').map((s) => s.trim()).filter(Boolean);

const uniq = (hits) => [...new Set(hits.map((h) => h.key))];

// ------------------------------------------------------------
//  ① အဘိဓာန် လွှမ်းခြုံမှု
// ------------------------------------------------------------
const { used, en, zh, missingEn, missingZh, strictMissing } = computeMissing();
const baseline = readBaseline();
const usedUnique = uniq(used);
const missingEnU = uniq(missingEn);
const missingZhU = uniq(missingZh);
const newEn = missingEnU.filter((k) => !baseline.missingEn.includes(k));
const newZh = missingZhU.filter((k) => !baseline.missingZh.includes(k));
const staleEn = baseline.missingEn.filter((k) => en.has(k));
const staleZh = baseline.missingZh.filter((k) => zh.has(k));
const strictEnGaps = strictMissing.filter((h) => !en.has(h.key));
const strictZhGaps = strictMissing.filter((h) => !zh.has(h.key));

const coverage = {
  usedKeys: usedUnique.length,
  callSites: used.length,
  missingEn: { unique: missingEnU.length, baseline: baseline.missingEn.length, new: newEn, stale: staleEn },
  missingZh: { unique: missingZhU.length, baseline: baseline.missingZh.length, new: newZh, stale: staleZh },
  strict: { en: strictEnGaps.length, zh: strictZhGaps.length, files: uniq(used.filter((h) => isStrict(h.file)).map((h) => h.file)).length },
};

// ------------------------------------------------------------
//  ② hardcoded မြန်မာစာ
// ------------------------------------------------------------
const { hits: allHits, files, failures } = scanHardcoded({ dirs: DIRS, includeContent: INCLUDE_CONTENT });
const hits = FILE_FILTER ? allHits.filter((h) => h.file.includes(String(FILE_FILTER))) : allHits;
const summary = summarizeHardcoded(hits);
const ofBucket = (name) => summary.byBucket.get(name) || [];

const wrapNow = ofBucket('wrap-now');
const wrapConfig = ofBucket('wrap-config');
const needsDict = ofBucket('needs-dict');
const attrData = ofBucket('attr-data');
const codeData = ofBucket('code-data');
const labelReads = ofBucket('label-read');
const subtypeCounts = (list) => Object.fromEntries(
  [...list.reduce((m, h) => {
    const k = h.subtype || h.kind;
    return m.set(k, (m.get(k) || 0) + 1);
  }, new Map()).entries()]
    .sort((a, b) => b[1] - a[1]).slice(0, 12),
);

const hardcoded = {
  filesScanned: files.length,
  dirs: DIRS,
  contentIncluded: INCLUDE_CONTENT,
  contentSkipped: INCLUDE_CONTENT ? [] : [...CONTENT_FILES],
  total: hits.length,
  buckets: {
    wrapNow: wrapNow.length,
    wrapConfig: wrapConfig.length,
    needsDict: needsDict.length,
    attrData: attrData.length,
    codeData: codeData.length,
    labelReads: labelReads.length,
  },
  subtype: { wrapNow: subtypeCounts(wrapNow), wrapConfig: subtypeCounts(wrapConfig), needsDict: subtypeCounts(needsDict) },
  byFile: [...summary.byFile.entries()].sort((a, b) => b[1].total - a[1].total).map(([file, c]) => ({ file, ...c })),
  failures,
};

// ------------------------------------------------------------
//  ⑤ မြန်မာ mode တွင် အင်္ဂလိပ်လို ကျန်နေသည့် စာသား (key ကိုယ်တိုင် အင်္ဂလိပ်)
//     `t()` သည် `lang === 'my'` တွင် စာသားကို အတိုင်း ပြန်သဖြင့် — English key = English UI။
//     scope — `src` တစ်ခုလုံး (sidebar label များသည် components/ ထဲ ရှိသည်)။
// ------------------------------------------------------------
const english = FILE_FILTER
  ? (() => {
    const all = scanEnglishLabels();
    return summarizeEnglish(all.hits.filter((h) => h.file.includes(String(FILE_FILTER))));
  })()
  : summarizeEnglish(scanEnglishLabels().hits);

// ------------------------------------------------------------
//  ④ shadowing (t/tr ကို parameter အမည်အဖြစ် သုံးခြင်း)
// ------------------------------------------------------------
const shadows = [];
for (const { rel, abs } of files) {
  if (FILE_FILTER && !rel.includes(String(FILE_FILTER))) continue;
  for (const s of shadowingParams(fs.readFileSync(abs, 'utf8'))) shadows.push({ file: rel, ...s });
}

const problems = (coverage.strict.en + coverage.strict.zh) > 0
  || coverage.missingEn.new.length > 0 || coverage.missingZh.new.length > 0
  || coverage.missingEn.stale.length > 0 || coverage.missingZh.stale.length > 0;

if (AS_JSON) {
  console.log(JSON.stringify({ coverage, hardcoded, english, shadows }, null, 2));
} else {
  const pct = (a, b) => `${b ? Math.round((a / b) * 100) : 100}%`;
  console.log('\n🌐 i18n audit — ' + DIRS.join(', ') + '  (read-only စစ်ဆေးမှု)\n');

  console.log('① အဘိဓာန် လွှမ်းခြုံမှု (ratchet)');
  const zhCovered = usedUnique.length - missingZhU.length;
  console.log(`   ကုဒ်ထဲ t() key        ${usedUnique.length}  (နေရာ ${used.length})  · 中文 လွှမ်းခြုံ ${zhCovered}/${usedUnique.length} (${pct(zhCovered, usedUnique.length)})`);
  const line = (label, cur, base, extra) => console.log(
    `   ${label.padEnd(22)}${String(cur).padStart(5)}  (baseline ${String(base).padStart(4)})  ${extra}`,
  );
  line('English လွတ်', coverage.missingEn.unique, coverage.missingEn.baseline,
    newEn.length ? `⚠️ အသစ် +${newEn.length}` : '✓');
  line('中文 လွတ်', coverage.missingZh.unique, coverage.missingZh.baseline,
    newZh.length ? `⚠️ အသစ် +${newZh.length}` : '✓');
  console.log(`   ဖောက်သည် မြင် (strict) လွတ်  ${coverage.strict.en + coverage.strict.zh}  ${(coverage.strict.en + coverage.strict.zh) ? '❌' : '✓'}  · ဖိုင် ${coverage.strict.files}`);
  if (staleEn.length || staleZh.length) {
    console.log(`   baseline ခေါင်းပေါ် ကျန်    ${staleEn.length + staleZh.length}  ⚠️ (npm run i18n:baseline ဖြင့် ချုံ့ပါ)`);
  }

  console.log('\n② Hardcoded မြန်မာစာ (t() အပြင်)');
  console.log(`   စစ်သည့် ဖိုင် ${files.length} · candidate ${hits.length}${FILE_FILTER ? `  (--file=${FILE_FILTER})` : ''}`);
  console.log(`     ✅ wrap လုပ်နိုင်သည် — အဘိဓာန် key ရှိပြီး         ${wrapNow.length + wrapConfig.length}`);
  console.log(`        · JSX text / attr / toast (တိုက်ရိုက် wrap)   ${wrapNow.length}`);
  console.log(`        · config ဇယား/array (render site · labelMap)  ${wrapConfig.length}`);
  console.log(`     ⚠️ အဘိဓာန်ထဲ မရှိ (ဘာသာပြန် အရင် ထည့်ရန်)   ${needsDict.length}`);
  console.log(`     · attribute/ဒေတာ (ကိုယ်တိုင် စစ်ရန် · value…) ${attrData.length}`);
  console.log(`     · ကုဒ်စာသား (CSS selector · URL — မပြန်ရ)    ${codeData.length}`);
  console.log(`     · config label ဖတ်ချက် (.label …)              ${labelReads.length}`);
  const subtypeLine = (label, map) => {
    const entries = Object.entries(map).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(' · ');
    if (entries) console.log(`   ${label}: ${entries}`);
  };
  subtypeLine('wrap နေရာ', hardcoded.subtype.wrapNow);
  subtypeLine('config', hardcoded.subtype.wrapConfig);
  if (!INCLUDE_CONTENT && CONTENT_FILES.size) {
    console.log(`   (ချန်ထား: Help လက်စွဲ content — ${[...CONTENT_FILES].join(' · ')} · ထည့်ရန် --content)`);
  }

  console.log(`\n③ ဖိုင် အလိုက် (အများဆုံး ${TOP} ခု)`);
  for (const f of hardcoded.byFile.slice(0, TOP)) {
    console.log(`   ${String(f.total).padStart(4)}  ${f.file}`);
    console.log(`         ✅ wrap လုပ်နိုင် ${f.wrapNow} · config ${f.wrapConfig} · ⚠️ အဘိဓာန် လိုသည် ${f.needsDict} · ဒေတာ ${f.attrData + f.codeData} · label ဖတ်ချက် ${f.labelReads}`);
  }
  if (!hardcoded.byFile.length) console.log('   — (candidate မရှိ)');

  const sample = (title, list) => {
    if (!list.length) return;
    console.log(`\n${title}`);
    for (const h of list.slice(0, SAMPLES)) {
      const where = h.subtype ? `${h.kind}/${h.subtype}` : h.kind;
      console.log(`   ${h.file}:${h.line}  [${where}]  ${h.key === null ? h.subtype : JSON.stringify(h.key).slice(0, 80)}`);
    }
    if (list.length > SAMPLES) console.log(`   … စုစုပေါင်း ${list.length}`);
  };
  sample(`✅ နမူနာ — တိုက်ရိုက် wrap လုပ်နိုင် (JSX text · safe attr · toast)`, wrapNow);
  sample(`✅ နမူနာ — config ဇယား/array (render site · labelMap)`, wrapConfig);
  sample(`⚠️ နမူနာ — အဘိဓာန်ထဲ မရှိသေး (ဘာသာပြန် အရင် ထည့်ရန်)`, needsDict);
  sample(`· နမူနာ — config label ဖတ်ချက်`, labelReads);

  console.log('\n④ မြန်မာ mode တွင် အင်္ဂလိပ်လို ကျန်နေသည့် စာသား');
  console.log(`   key ${english.keyCount} ခု · နေရာ ${english.sites}  (t() ${english.sitesByWhere.wrapped} · label/prop ${english.sitesByWhere.props} · attr ${english.sitesByWhere.attrs})`);
  console.log(`   └ အဘိဓာန် EN ရှိပြီးသား (identity) ${english.withEn.length} ခု — my mode က မဖတ်သဖြင့် အင်္ဂလိပ်လိုပင် ကျန်သည်`);
  console.log('   ⓘ platform/brand များ (Facebook · TikTok · WhatsApp · Telegram …) နှင့် placeholder နမူနာ (email · API key) များလည် ပါဝင်သည်');
  for (const [file, n] of english.byFile.slice(0, TOP)) console.log(`   ${String(n).padStart(4)}  ${file}`);
  if (english.keys.length) {
    console.log(`\n   နမူနာ (key အားလုံး ကြည့်ရန် --json): ${english.keys.slice(0, SAMPLES).map((k) => JSON.stringify(k)).join(' · ')}`);
  }

  if (shadows.length) {
    console.log('\n⑤ ⚠️ `t`/`tr` ကို parameter အမည်အဖြစ် သုံးထားသည် — ထို scope ထဲ wrap မလုပ်မီ စစ်ပါ');
    for (const s of shadows.slice(0, SAMPLES)) console.log(`   ${s.file}:${s.line}  (${s.params})`);
    if (shadows.length > SAMPLES) console.log(`   … စုစုပေါင်း ${shadows.length}`);
  }
  if (failures.length) {
    console.log('\n⚠️ ဖတ်၍ မရသည့် ဖိုင် —');
    for (const f of failures.slice(0, SAMPLES)) console.log(`   ${f.file}: ${f.message}`);
  }

  console.log(`\n${problems ? '⚠️ ratchet လိုက်နာမှု လိုအပ်ချက် ရှိသည်' : '✅ ratchet တည်ငြိမ် — အသစ် လွတ်ကျမှု မရှိပါ'}`);
  console.log('   (candidate များကို ကိုယ်တိုင် အတည်ပြုပြီး wrap/ဖြည့်ပါ · ဖြည့်ပြီးလျှင် `npm run i18n:baseline`)\n');
}

process.exit(STRICT && problems ? 1 : 0);
