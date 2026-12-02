// ============================================================
//  🧩 route ဖိုင် စာသား ဖတ်ရန် helper (R9/R10 split · 2026-12-01)
// ------------------------------------------------------------
//  `routes/properties.js` · `routes/public.js` · `routes/admin.js` ကို
//  `routes/<name>/*.js` သို့ ခွဲပြီးနောက် — wiring guard test များသည်
//  မူလအတိုင်း **ဖိုင် တစ်ခုလုံး၏ စာသား** ကို စစ်နိုင်ရန် ဤ helper က
//  shim ဖိုင် + ခွဲထားသည့် ဖိုင်များကို ပေါင်းပေးသည်။
//  (စစ်ဆေးချက် အားနည်းမှု မ ရှိ — စာသား အားလုံး ပါဆဲ)
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROUTES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'routes');

/** `readRouteSource('public')` → routes/public.js (shim) + routes/public/*.js ပေါင်းစု */
export function readRouteSource(name) {
  const parts = [];
  const shim = path.join(ROUTES, `${name}.js`);
  if (fs.existsSync(shim)) parts.push(fs.readFileSync(shim, 'utf8'));
  const dir = path.join(ROUTES, name);
  if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js')).sort()) {
      parts.push(fs.readFileSync(path.join(dir, f), 'utf8'));
    }
  }
  return parts.join('\n');
}

/** ခွဲထားသည့် route module ဖိုင်များ (shim မပါ) — path သည် routes/ နှင့် ဆက်စပ် */
export function routeSourceFiles(name) {
  const dir = path.join(ROUTES, name);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((x) => x.endsWith('.js')).sort()
    .map((f) => ({ file: `${name}/${f}`, abs: path.join(dir, f) }));
}
