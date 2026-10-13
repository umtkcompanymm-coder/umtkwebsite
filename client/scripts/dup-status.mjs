#!/usr/bin/env node
// ============================================================
//  npm run dup:audit — မိတ္တူ (duplicate) ကုဒ် မြေပုံ + drift အစီရင်ခံစာ
// ------------------------------------------------------------
//  ဘယ်ကုဒ်တုံးတွေ မိတ္တူ ရှိလဲ · ကွဲနေပြီလား · de-dup လုပ်ရင် ဘာသတိထားရမလဲ
//  တစ်ချက်တည်း ကြည့်ရန်။ drift ရှိလျှင် exit 1 (CI/`npm test` က `dupRegistry.test.js`
//  ဖြင့် အလိုအလျောက် ဖမ်းပြီးသား — ဤ script က လူဖတ်ရန် အစီရင်ခံစာ)။
// ============================================================
import { auditGroups, CHANGELOG_FILE, REPO_ROOT } from '../src/lib/dupRegistry.js';

const ICON = { ok: '✅', drift: '⛔', resolved: '💤', doc: '📖' };
const LABEL = {
  ok: 'မိတ္တူ တူနေသည်',
  drift: 'ကွဲနေသည် (တစ်ဖက်တည်း ပြင်မိ)',
  resolved: 'de-dup ပြီး (registry မှ ဖျက်နိုင်)',
  doc: 'မှတ်တမ်း (guard မလို)',
};

const results = auditGroups();
const count = (s) => results.filter((r) => r.status === s).length;

console.log('🧬 Duplicate (မိတ္တူ) ကုဒ် — drift အစီရင်ခံစာ');
console.log(`   repo: ${REPO_ROOT}`);
console.log(`   မှတ်တမ်း: ${CHANGELOG_FILE}\n`);

for (const g of results) {
  console.log(`${ICON[g.status]} ${g.id}  [${g.kind}]  ${g.area} — ${LABEL[g.status]}`);
  for (const u of g.units) {
    if (u.presentCount === 0) {
      const missing = u.found.filter((f) => !f.present).map((f) => f.file);
      console.log(`     • ${u.symbol.padEnd(16)} — မည်သည့်ဖိုင်မှ မရှိတော့ပါ (${missing.length} ဖိုင်)`);
      continue;
    }
    const flag = u.presentCount < 2 ? '·  မိတ္တူ မကျန်' : u.same ? '=  တူ' : '≠  ကွဲ';
    console.log(`     • ${u.symbol.padEnd(16)} ${flag}  (${u.presentCount} ဖိုင်)`);
    if (u.presentCount >= 2 && !u.same) {
      console.log(`         စံ (${u.baseFile}):`);
      console.log(`           ${u.base}`);
      for (const f of u.differing) {
        const body = u.found.find((x) => x.file === f)?.body;
        console.log(`         ကွဲ (${f}):`);
        console.log(`           ${body}`);
      }
    }
  }
  if (g.status !== 'ok') console.log(`     ↳ ${g.dedup}`);
  console.log('');
}

console.log(`အနှစ်ချုပ် — ✅ ${count('ok')} · ⛔ ${count('drift')} · 💤 ${count('resolved')} · 📖 ${count('doc')}`);
if (count('drift')) {
  console.log('\n⛔ drift ရှိသည် — `client/src/lib/dupRegistry.test.js` FAIL ဖြစ်မည်။ ဖိုင် တစ်ခုချင်းစီ အပေါ်မှာ ပြထားသည့်အတိုင်း မိတ္တူကို ပြန်ညှိပါ (သို့) တစ်နေရာတည်းမှ import လုပ်ပါ။');
  process.exit(1);
}
if (count('resolved')) {
  console.log('\n💤 de-dup ပြီးသား group များကို `dupRegistry.js` နှင့် မှတ်တမ်း (§1) မှ ဖျက်နိုင်ပြီ — error မတက်ပါ။');
}
