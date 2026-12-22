// ============================================================
//  Preload parity guard — server/src/home-preloads.js ↔ Home.jsx
//
//  Homepage ကို preload လုပ်သော API URL သည် Home.jsx က တကယ် ဆွဲသော URL နှင့်
//  အတိအကျ ကိုက်ရမည်။ မကိုက်လျှင် (ဥပမာ preload `?limit=9` ဖြစ်ပြီး app က
//  `?limit=9&exclude_featured=1` ဆွဲခြင်း) browser က preload ကို မသုံးဘဲ ထပ်ဆွဲသည် —
//  request/DB hit နှစ်ခါ ဖြစ်ပြီး console တွင် "preloaded but not used" warning ထွက်သည်။
//
//  ဤ test က နှစ်ဖက်လုံးကို **source text** အဖြစ် ဖတ်၍ စစ်သည် (renderIndexHtml ကို
//  server/src/lib/brandHtml.js သို့ ရွှေ့ပြီးဖြစ်၍ preload injection ကို ထိုဖိုင်တွင် စစ်သည် —
//  import လုပ်လျှင် server boot side-effect များ ပါလာမည် — ထို့ကြောင့် text စစ်ခြင်း)။
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOME_API_PRELOADS, homeApiPreloadTags } from '../../../server/src/home-preloads.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HOME_JSX = path.join(__dirname, '..', 'pages', 'public', 'Home.jsx');
const HOME_SRC = fs.readFileSync(HOME_JSX, 'utf8');
const RENDER_JS = path.join(__dirname, '..', '..', '..', 'server', 'src', 'lib', 'brandHtml.js');
const RENDER_SRC = fs.readFileSync(RENDER_JS, 'utf8');

describe('homepage API preload parity', () => {
  test('preload URL တိုင်းကို Home.jsx က တကယ် ဆွဲသည်', () => {
    expect(HOME_API_PRELOADS.length).toBeGreaterThan(0);
    for (const url of HOME_API_PRELOADS) {
      expect(HOME_SRC, `Home.jsx တွင် "${url}" ကို fetch မလုပ်ပါ — preload URL လွဲနေသည်`).toContain(url);
    }
  });

  test('preload tag များတွင် credentials mode နှင့် fetchpriority ပါသည်', () => {
    const tags = homeApiPreloadTags();
    for (const url of HOME_API_PRELOADS) {
      expect(tags).toContain(`href="${url}"`);
    }
    // credentials mode မကိုက်လျှင် browser က preload ကို လုံးဝ မသုံးပါ (app fetch က credentials:'include')
    expect((tags.match(/crossorigin="use-credentials"/g) || []).length).toBe(HOME_API_PRELOADS.length);
    expect((tags.match(/as="fetch"/g) || []).length).toBe(HOME_API_PRELOADS.length);
  });

  test('index.html တွင် API preload များကို hardcode မထားတော့ပါ (home-only injection → server)', () => {
    const INDEX_HTML = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8');
    expect(INDEX_HTML).not.toMatch(/rel="preload"[^>]*href="\/api\//);
  });

  test('server က preload များကို home route တွင်သာ ထည့်သည်', () => {
    expect(RENDER_SRC).toContain('homeApiPreloadTags');
    // isHome ဖြင့် ခြွင်းချက်ထားရမည် — မဟုတ်လျှင် SPA fallback ကျွေးသော route အားလုံးတွင်
    // မလိုအပ်သော API request များ ဖြစ်သည်
    expect(RENDER_SRC).toMatch(/isHome\s*\?\s*`[^`]*\$\{homeApiPreloadTags\(\)\}/);
  });
});
