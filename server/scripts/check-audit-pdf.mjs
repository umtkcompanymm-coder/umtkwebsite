// CI freshness check — docs/Audit-Report-2026-09-09.md ↔ .pdf drift ဖမ်းရန်
// md ပြင်ပြီး PDF မ regenerate လုပ်ရသေးလျှင် ဤ script က fail → `npm run pdf:audit` ဖြင့် အသစ်ဆွဲပါ။
//
// နည်းလမ်း — **commit date comparison**: md ကို နောက်ဆုံး ထိထားသော commit သည် PDF ကို နောက်ဆုံး
// ထိထားသော commit ထက် အသစ်ဖြစ်နေလျှင် → PDF stale။
// (Burmese PDF text extraction သည် complex shaping reorder ကြောင့် source string နှင့် မတူ —
//  text-contains နှိုင်းယှဉ်မှု မဖြစ်နိုင်သဖြင့် history-based check ကို ရွေးသည် — deterministic · font/fontless)
// CI တွင် fetch-depth: 0 (full history) လိုသည် — .github/workflows/ci.yml `audit-pdf-fresh` job ကုန်ကျစရိတ် မရှိလောက်အောင် ဖြစ်သည်။
// Usage: node scripts/check-audit-pdf.mjs   (CI job + `npm run test:pdf`)
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const MD = 'docs/Audit-Report-2026-09-09.md';
const PDF = 'docs/Audit-Report-2026-09-09.pdf';

// ဖိုင်တစ်ခုကို နောက်ဆုံး ထိထားသော commit ၏ committer timestamp (unix seconds)
function lastTouch(file) {
  try {
    const out = execSync(`git log -1 --format=%ct -- "${file}"`, { cwd: ROOT, encoding: 'utf8' }).trim();
    return out ? Number(out) : 0;
  } catch {
    return 0; // git မရ (shallow clone နှင့် ဖိုင် history မပါ) — 0 ဖြင့် fresh မှန်း မဆုံးဖြတ်နိုင်
  }
}

const mdAt = lastTouch(MD);
const pdfAt = lastTouch(PDF);

if (!mdAt || !pdfAt) {
  console.error('❌ git history မပြည့်စုံ (shallow clone?) — CI တွင် fetch-depth: 0 ဖြင့် checkout လုပ်ပါ · ဒေသတွင် ပုံမှန် clone ဖြစ်ရမည်');
  process.exit(1);
}

if (mdAt > pdfAt) {
  const d = new Date((mdAt - pdfAt) * 1000).toISOString().slice(11, 16);
  console.error(`❌ Audit PDF stale — md ကို PDF ထက် ${d} နာရီ-မိနစ် နောက်ကျ commit များဖြင့် ပြင်ထားသည်`);
  console.error(`   md နောက်ဆုံး: ${new Date(mdAt * 1000).toISOString()} · PDF နောက်ဆုံး: ${new Date(pdfAt * 1000).toISOString()}`);
  console.error('   → ပြင်ရန်: cd server && npm run pdf:audit  — ပြီးလျှင် PDF ကို တစ် commit တည်း ထည့်ပါ');
  process.exit(1);
}

console.log(`✅ Audit PDF fresh — PDF commit (${new Date(pdfAt * 1000).toISOString().slice(0, 10)}) ≥ md commit (${new Date(mdAt * 1000).toISOString().slice(0, 10)})`);
