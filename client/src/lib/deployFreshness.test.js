// ============================================================
//  📦 Deploy freshness — client build output guard
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည့် အမျိုးအစား — "undefined နှစ် ခန့်က" (day1 branch) fix သည် source ထဲ
//  ရောက်နေပြီး ဖြစ်သော်လည်း production bundle ထဲ မပါဘဲ နေခဲ့သည် — user မြင်ရသည့်
//  UI နှင့် HEAD source ကွာနေသည်ကို deploy မလုပ်မချင်း ဘယ်သူမှ မသိ။
//
//  ဤ guard က **local build output** (client/dist) ကို စစ်သည် —
//   (၁) အရေးကြီး runtime behaviors များ (timeAgo day1 စသည်) bundle ထဲ ရောက်နေရမည်
//   (၂) index.html က dist ထဲက index-<hash>.js ကို ညွှန်းရမည် (stale HTML မဖြစ်ရ)
//   (၃) sw.js က index hash ဖြင့် bucket လုပ်နိုင်ရန် index script tag ပါရမည်
//
//  ⚠️ dist မရှိလျှင် (fresh clone / CI တွင် build မပြီးမီ) — skip (fail မဖြစ်)။
//  build ပြီးပြီးချင်း `npm test` (သို့) deploy runbook အဆင့်တွင် run ရန် ရည်ရွယ်သည်။
// ============================================================
import { beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractIndexHash } from './swAssets.js';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(here, '../../dist');

// 🐛 2026-12-07 — CI (build မ လုပ်ရ) တွင် `client/dist` ဖိုဒါ ပါလာလျှင် (ဥပမာ gitignored build အကြွင်း)
//   `existsSync(DIST)` က true ဖြစ်နေသဖြင့် describe body ထဲက top-level `readFileSync(index.html)` က
//   skip မဖြစ်ဘဲ run မိပြီး `ENOENT: client/dist/index.html` ဖြင့် client suite တစ်ခုလုံး ကျခဲ့သည်။
//   ⇒ skip ကို **index.html တကယ် ရှိ/မ ရှိ** ဖြင့် ဆုံးဖြတ်သည် (build ပြီးမှ test ရန် ရည်ရွယ်ချက်အတိုင်း)။
const INDEX_HTML = resolve(DIST, 'index.html');
const d = existsSync(INDEX_HTML);

describe.skipIf(!d)('deploy freshness — client/dist (local build output)', () => {
  // ⚠️ vitest က skipIf suite ၏ callback ကို **collect ရန် အမြဲ ခေါ်**သည် — ထို့ကြောင့်
  //    ဖိုင် ဖတ်ခြင်းကို top-level တွင် မ လုပ်ရ (CI တွင် ENOENT ဖြင့် suite ကျသည်)။
  //    skip ဖြစ်လျှင် beforeAll မ run သဖြင့် ဖိုင် မ ရှိလည် ဘေး ကင်းသည်။
  let indexHtml;
  let indexHash;
  beforeAll(() => {
    indexHtml = readFileSync(INDEX_HTML, 'utf8');
    indexHash = extractIndexHash(indexHtml);
  });

  it('index.html သည် dist ထဲက index-<hash>.js ကို ညွှန်းရမည် (hash ထုတ်နိုင်ရမည်)', () => {
    expect(indexHash, 'index.html ထဲ /assets/index-<hash>.js script tag မတွေ့').not.toBeNull();
    expect(existsSync(resolve(DIST, 'assets', `index-${indexHash}.js`)), `bundle ဖိုင် ရှိရမည် — index-${indexHash}.js`).toBe(true);
  });

  it('🔎 timeAgo day1 fix — bundle ထဲ "မနေ့က" (my) · "1d ago" (en) · "1 天前" (zh) ပါရမည်', () => {
    // source (client/src/api.js) ထဲ day1 branch ရှိနေသရွေ့ — build ထဲပါ ရောက်ရမည်။
    // branch ဖျက်လျှင် (ရည်ရွယ်ချက်ရှိရှိ) — ဤ test နှင့် timeAgo.test.js နှစ်ခုလုံး တစ်ပြိုင်တည်း ပြင်ပါ။
    const src = readFileSync(resolve(here, '../api.js'), 'utf8');
    if (!src.includes("kind === 'day1'")) {
      throw new Error('client/src/api.js ထဲက day1 branch ကို ဖျက်ထားသလား? — timeAgo.test.js နှင့် တစ်ပြိုင်တည်း ပြင်ပါ');
    }
    const bundle = readFileSync(resolve(DIST, 'assets', `index-${indexHash}.js`), 'utf8');
    expect(bundle, 'bundle ထဲ "မနေ့က" (day1 မြန်မာ) မတွေ့ — build အဟောင်း ဖြစ်နေနိုင်သည် (cd client && npm run build)').toContain('မနေ့က');
    expect(bundle, 'bundle ထဲ "1d ago" (day1 EN) မတွေ့ — build အဟောင်း ဖြစ်နေနိုင်သည်').toContain('1d ago');
    expect(bundle, 'bundle ထဲ "1 天前" (day1 zh) မတွေ့ — build အဟောင်း ဖြစ်နေနိုင်သည်').toContain('1 天前');
  });

  it('sw.js — dist ထဲ ရှိရမည် · index hash bucket စနစ် အလုပ်လုပ်ရန် navigate/network-only စည်းမျဉ်း ပါရမည်', () => {
    const sw = readFileSync(resolve(DIST, 'sw.js'), 'utf8');
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain('ASSET_PREFIX');
  });

  it('assets/ ထဲ မျှဝေ chunk အနည်းဆုံး ရှိရမည် (build လုံးဝ ပျက်နေသည်ကို ဖမ်း)', () => {
    const files = readdirSync(resolve(DIST, 'assets')).filter((f) => f.endsWith('.js'));
    expect(files.length).toBeGreaterThan(3);
  });
});
