// ============================================================
//  🗺 /plots/<id>.geojson — cache policy guard
// ------------------------------------------------------------
//  ပြဿနာ (၂၀၂၆-၁၀-၁၆ — “Map က Zoom in, Zoom Out မှာ QGIS Data တွေ Load လုပ်တာ အရမ်းကြာ”)။
//  အကွက် data (`/plots/<id>.geojson` — အကွက် ထောင်ချီ · MB အတော်) ကို **အမြဲ `no-cache`**
//  ဖြင့် ကျွေးခဲ့သည်။ ထို အခြေအနေတွင် browser သည် တစ်ကြိမ် ဆွဲပြီးသား ဖိုင်ကိုပါ
//  HTTP cache မှ ပြန်သုံးနိုင်တော့ဘဲ revalidate/ပြန်ဆွဲနေရသည် — zoom/pan တိုင်း၊ စာမျက်နှာ
//  ပြန်လာတိုင်း server → DB (Postgres JSONB အပြည့်) ကို ပြန်ထိသည်။
//
//  မူဝါဒ (ယခု) —
//   · `?v=<content_hash>` ပါလျှင် (client `plotsFileUrl` က index.json ၏ hash = sha1 ၁၀ လုံး ကို တပ်သည်)
//     → **immutable** (တစ်နှစ်) — content-addressed (hash ပြောင်း = URL ပြောင်း · index.json ကိုယ်တိုင်
//     no-cache ဖြစ်သဖြင့် hash အသစ် ချက်ချင်း ရောက်သည်)
//   · hash မပါ/ပုံစံမမှန် → `no-cache` (ဒေတာ အဟောင်း ရက်ပေါင်းများစွာ မကျန်စေရ)
//
//  ဤ test များသည် source ဖိုင်များကို ဖတ်၍ မူဝါဒ တိုက်စစ်သည် (DB/server boot မလို —
//  static-cache-policy.test.js နည်းတူ)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PLOT_HASH_RE, plotDataCacheControl } from '../src/lib/publicCache.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.join(here, '..');
import { readRouteSource } from './routeSource.js';
const read = (rel) => fs.readFileSync(path.join(SERVER_ROOT, rel), 'utf8');

describe('🗺 plotDataCacheControl — /plots data cache policy', () => {
  it('content hash (sha1 ၁၀ လုံး) ပါလျှင် immutable — zoom/pan/ပြန်လာတိုင်း ပြန်မဆွဲရ', () => {
    assert.equal(plotDataCacheControl('148b4a91d9'), 'public, max-age=31536000, immutable');
  });

  it('hash မပါ / ပုံစံမမှန် လျှင် no-cache — ဒေတာ အဟောင်း မကျန်စေရ', () => {
    for (const v of [undefined, null, '', '1', '148b4a91d', 'xyz', '148b4a91d9z', 148]) {
      assert.equal(plotDataCacheControl(v), 'no-cache', `v=${String(v)}`);
    }
  });

  it('hash အက္ခရာ စစ်သည် — g–z ပါလျှင် content-addressed မဟုတ် (no-cache)', () => {
    assert.equal(PLOT_HASH_RE.test('148b4a91d9'), true);
    assert.equal(PLOT_HASH_RE.test('148b4a91dg'), false);
    assert.equal(PLOT_HASH_RE.test('148B4A91D9'), true, 'hex အကြီး လက်ခံသည် (sha1 lowercase ဖြစ်လည် ရ)');
  });
});

describe('🗺 cache policy ချိတ်ဆက်မှု — route များ က ဤ helper ကို သုံးရမည်', () => {
  it('routes/plots.js — geojson route သည် plotDataCacheControl ကို သုံးသည် (no-cache hard-code မကျန်ရ)', () => {
    const src = readRouteSource('plots');
    const at = src.indexOf("serveRoutes.get('/:file'");
    assert.ok(at > 0, 'geojson route (`/:file`) ရှိရမည်');
    const route = src.slice(at);
    const block = route.slice(0, route.indexOf('\n});'));
    assert.match(block, /plotDataCacheControl\(req\.query\.v\)/, 'geojson route တွင် helper ခေါ်ရမည်');
    // မူဝါဒကို hard-code မရ — တစ်နေရာတည်း (publicCache.js) မှ ဆုံးဖြတ်ရမည်
    assert.doesNotMatch(block, /Cache-Control',\s*'no-cache'/);
  });

  it('index.js — build-time bundle (/plots) သည် hash ပါလျှင် immutable · မပါလျှင် no-cache', () => {
    const src = read('src/index.js');
    assert.match(src, /plotDataCacheControl\(v\)/);
    // `/plots/` fallback (CLIENT_DIST) သည် no-cache ဆက်ဖြစ်ရမည် (staticServing.js က စစ်သည်)
    const staticSrc = read('src/middleware/staticServing.js');
    assert.match(staticSrc, /p\.includes\('\/plots\/'\)\)\s*res\.setHeader\('Cache-Control',\s*'no-cache'\)/);
  });

  it('index.json သည် no-cache ဆက်ဖြစ်ရမည် (Admin ချိန်ညှိချက်/hash အသစ် ချက်ချင်း ရောက်ရန်)', () => {
    const src = readRouteSource('plots');
    const idxRoute = src.slice(src.indexOf("serveRoutes.get('/index.json'"));
    assert.match(idxRoute.slice(0, idxRoute.indexOf('\n});')), /Cache-Control',\s*'no-cache'/);
  });
});
