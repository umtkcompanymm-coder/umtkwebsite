// ============================================================
//  L-4 (audit) — docs duplicate consolidation
//  Canonical source of truth → <repo>/docs/  (README links · PDF generators ရေးရာ)
//  Web-served copies        → client/public/docs/  (build ဖြင့် အလိုအလျောက် ကူး)
//
//  ဤ script ကို `predev` / `prebuild` (client/package.json) မှ ခေါ်သည် —
//  docs/ ကိုသာ ပြင်ပါ · public/docs/ ကို လက်ဖြင့် မပြင်ပါနှင့် (ရေးသွင်းပါက ပျောက်မည်)။
//
//  Run:  npm run sync:docs   (client dir အတွင်း)
// ============================================================
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const DOCS = join(here, '..', '..', 'docs');
const PUB = join(here, '..', 'public', 'docs');

// docs/ တွင် canonical ရှိပြီး website ပေါ် ထုတ်ပေးမည့် ဖိုင်များ
const FILES = [
  'App-Blueprint.html',
  'Test-Report.html',
  'Deploy-Test-Report.html',
  'print.js',
];

mkdirSync(PUB, { recursive: true });
for (const f of FILES) {
  copyFileSync(join(DOCS, f), join(PUB, f));
  console.log(`[sync-docs] docs/${f} → client/public/docs/${f}`);
}
console.log(`[sync-docs] ${FILES.length} files synced from docs/ (canonical) → public/docs/`);
