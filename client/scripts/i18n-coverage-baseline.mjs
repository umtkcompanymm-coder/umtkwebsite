// ============================================================
//  i18n coverage baseline ပြန်ထုတ်သည့် script
//    cd client && npm run i18n:baseline
//
//  ဘယ်အချိန် run ရမည် —
//    · ဘာသာပြန် အသစ် ဖြည့်ပြီး baseline ထဲက key များ ဖျက်ရန် (ratchet ဆက်သေးလာစေရ)
//    · `npm test` က "baseline ထဲ ရှိသော်လည်း ယခု ဘာသာပြန် ရှိပြီ" ဟု ညွှန်လျှင်
//
//  ⚠️ ဖောက်သည် မြင်​ရသည့် စာမျက်နှာများ (pages/public · Login · ResetPassword) တွင်
//  လွတ်နေသေးလျှင် ဤ script သည် **မရေးဘဲ** error ပြသည် — ထို အပိုင်းကို baseline ဖြင့်
//  ဖုံးလို့ မရပါ (အဘိဓာန်တွင် တိုက်ရိုက် ဖည့်ရမည်)။
// ============================================================
import { BASELINE_FILE, computeMissing, readBaseline, writeBaseline } from '../src/lib/i18nCoverage.js';

const before = readBaseline();
const now = computeMissing();

let written;
try {
  written = writeBaseline(now);
} catch (err) {
  console.error(`\n❌ ${err.message}\n`);
  process.exit(1);
}

/** ယခင် စာရင်းထဲ ရှိပြီး ယခု မလိုတော့သည့် (ဘာသာပြန် ဖြည့်ပြီးသား) key အရေအတွက် */
const gone = (prev, next) => prev.filter((k) => !next.includes(k)).length;

console.log(`✅ ${BASELINE_FILE}`);
console.log(`   missingEn: ${before.missingEn.length} → ${written.missingEn.length}  (ဖျက်လိုက်: ${gone(before.missingEn, written.missingEn)})`);
console.log(`   missingZh: ${before.missingZh.length} → ${written.missingZh.length}  (ဖျက်လိုက်: ${gone(before.missingZh, written.missingZh)})`);
console.log('   ဖောက်သည် မြင်ရသည့် စာမျက်နှာများ: လွတ်ကျ 0 ✓');
