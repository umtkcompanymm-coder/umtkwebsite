// ---------------- Static serving + SPA fallback (MA-01 Phase 4 extraction) ----------------
// ဤ module သည် ယခင် `server/src/index.js` ထဲက `if (fs.existsSync(CLIENT_DIST)) { … } else { … }` block
// ကို အတိုင်း ရွှေ့ထုတ်ထားခြင်း ဖြစ်သည်။ လုပ်ဆောင်ပုံ/response bytes မပြောင်း။
//   · Brotli precompress + /assets brotliStatic + express.static (cache policy)
//   · missing /assets · /plots → 404 (SPA fallback မပြန်ရန်)
//   · /contact → /about#contact (301)
//   · SPA fallback (brand-injected index.html)
//   · client/dist မရှိလျှင် dev-mode log
import express from 'express';
import fs from 'fs';
import path from 'path';
import { precompressClientAssets, brotliStatic, sendHtmlBrotli } from '../brotli-static.js';
import { ASSET_CACHE_CONTROL } from '../lib/cachePolicy.js';
import { CLIENT_DIST, getBrand, reqOrigin, renderIndexHtml } from '../lib/brandHtml.js';

export function registerStaticServing(app, { getBrand: getBrandFn, reqOrigin: reqOriginFn, renderIndexHtml: renderIndexHtmlFn } = {}) {
  const _getBrand = getBrandFn || getBrand;
  const _reqOrigin = reqOriginFn || reqOrigin;
  const _renderIndexHtml = renderIndexHtmlFn || renderIndexHtml;

  if (fs.existsSync(CLIENT_DIST)) {
    // ⚡ Brotli q11 — static assets (JS/CSS) ကို startup တွင် ကြိုချုံ့သည် (gzip ထက် ~17% သေးသည်)
    precompressClientAssets(CLIENT_DIST);
    // Server-side brand injection — / နှင့် manifest ကို company_name ဖြင့် ကျွေးသည် (static မတင်မီ ဦးစားပေး)
    app.get('/', async (req, res, next) => {
      try {
        const brand = await _getBrand();
        brand.origin = _reqOrigin(req);
        sendHtmlBrotli(req, res, _renderIndexHtml(brand, req.path === '/'));
      }
      catch { next(); }
    });
    app.get('/manifest.webmanifest', async (req, res, next) => {
      try {
        const brand = await _getBrand();
        const m = JSON.parse(fs.readFileSync(path.join(CLIENT_DIST, 'manifest.webmanifest'), 'utf8'));
        if (brand.name) {
          m.name = brand.name;
          const firstWord = brand.name.split(/\s+/)[0];
          m.short_name = (firstWord || brand.name).slice(0, 12);
        }
        if (brand.theme) m.theme_color = brand.theme;
        res.type('application/manifest+json').set('Cache-Control', 'no-cache').send(JSON.stringify(m));
      } catch { next(); }
    });
    // ⚡ Brotli static — express.static မတင်မီ: br လက်ခံသော client များကို precompressed .br ကျွေးသည်
    // (compression() က Content-Encoding ရှိနေလျှင် ထပ်မချုံ့ဘဲ ကျော်သည်)
    app.use('/assets', brotliStatic);
    app.use(express.static(CLIENT_DIST, {
      maxAge: '7d',
      // index.html + sw.js ကို cache မလုပ်ရန် — deploy အသစ်မှာ ချက်ချင်း သက်ရောက်ရန်
      // `/plots/` (QGIS အကွက် data) လည်း ထို့အတူ — `npm run plots:import` ဖြင့် ပြန်သွင်းတိုင်း
      // အဟောင်း အကွက်များ ၇ ရက် ဆက်ပြနေမည် မဟုတ်စေရ (client က ?v=<hash> ဖြင့်လည်း ကာထားသည်)
      setHeaders: (res, filePath) => {
        const p = filePath.replace(/\\/g, '/');
        if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
        else if (p.includes('/plots/')) res.setHeader('Cache-Control', 'no-cache');
        // hashed asset (index-<hash>.js|css) — ၁ နှစ် immutable · nginx ၏ /assets/ နှင့် တူညီ
        // (brotli-static.js သည်လည် ဤ တန်ဖိုးကိုပင် သုံးသည် — lib/cachePolicy.js)
        else if (p.includes('/assets/')) res.setHeader('Cache-Control', ASSET_CACHE_CONTROL);
      },
    }));
    // 🧱 ဖိုင် မ ရှိသော /assets · /plots လမ်းကြောင်းများကို **404** ဖြင့် ရှင်းရှင်း ပြန်သည်။
    //    အောက်က SPA fallback ကိုယ်တိုင် index.html (200 text/html) ပြန်လျှင် browser က
    //    “Expected a JavaScript module script but the server responded with a MIME type of
    //    text/html” ဟု error ပြီး ErrorBoundary က “ဆာဗာ ချို့ယွင်း/ပြန်လည်စတင်ပါ” screen ကို
    //    tab/page ဝင်တိုင်း ခဏ ပေါ်စေသည် (deploy အသစ် ပြီးနောက် tab အဟောင်းက chunk
    //    နာမည်ဟောင်း ဆွဲချိန်တွင်လည် ဖြစ်သည်)။ 404 ဖြစ်လျှင် ErrorBoundary က chunk error
    //    အဖြစ် မှတ်ပြီး တိတ်တဆိတ် တစ်ကြိမ် reload လုပ်သည် (အမှား screen မ ပေါ်)။
    app.use(['/assets', '/plots'], (req, res) => res.status(404).type('text/plain').send('Not found'));
    // 🔁 `/contact` → `/about#contact` — **server-side** 301
    // ဘာကြောင့် — ယခင် client-side `<Navigate>` ဖြင့် လုပ်ခဲ့သဖြင့် ပထမ paint တွင် layout ဗလာ (header+footer)
    // ဖြစ်ပြီး About content ဝင်လာချိန် footer ကို 543px (desktop) / 729px (mobile) တွန်းချခဲ့သည် —
    // Lighthouse `/contact` CLS 0.495 ၏ အဓိက အကြောင်းရင်း (တိုင်းတာချက် — server/tmp-cls-throttled.mjs:
    // footer.site-foot dy=+543/729 · testimonials fetch က +80px သာ · hero logo 0.002)။
    // Redirect ဖြင့် Lighthouse သည် `/about` ကို တိုက်ရိုက် တိုင်းတာသည် (CLS 0.011 · mobile 0.000)။
    app.get(['/contact', '/contact/'], (req, res) => res.redirect(301, '/about#contact'));
    app.get(/^\/(?!api\/|uploads\/).*/, async (req, res, next) => {
      if (req.method !== 'GET') return next();
      try {
        const brand = await _getBrand();
        brand.origin = _reqOrigin(req);
        sendHtmlBrotli(req, res, _renderIndexHtml(brand, req.path === '/'));
      }
      catch (e) { next(); }
    });
    console.log(`[static] serving built client from ${CLIENT_DIST}`);
  } else {
    console.log('[static] client/dist not found — dev mode သို့မဟုတ် client မဆောက်ရသေးပါ (cd client && npm run build)');
  }
}
