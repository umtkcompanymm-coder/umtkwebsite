// ⚡ Brotli precompression — JS/CSS static assets ကို startup တွင် brotli quality 11 ဖြင့် ကြိုချုံ့သည်
// (compression() ၏ default brotli သည် quality 4 — gzip နှင့် ခြားနားမှု မရှိသလောက် · q11 မှာ
//  JS အတွက် gzip ထက် ~17% ပိုသေးသည်)။ .woff2 font များကို ကျော်သည် — woff2 သည် မူလက brotli
//  ချုံ့ပြီးသား format (ထပ်ချုံ့လျှင် အကျိုးမရှိ — 61KB → 61KB အတိုင်း)။
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { ASSET_CACHE_CONTROL } from './lib/cachePolicy.js';

const BR_PARAMS = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } };

// url path (e.g. /assets/index-xxx.js) → brotli buffer
const brCache = new Map();
let assetsDir = null;

function compressFile(filePath) {
  try {
    return zlib.brotliCompressSync(fs.readFileSync(filePath), BR_PARAMS);
  } catch {
    return null;
  }
}

// Startup တွင် ရှိသော .js/.css အားလုံးကို ကြိုချုံ့သည် · rebuild ပြီးမှ ပေါ်လာသော အသစ်များကို
// request ဝင်ချိန် lazily ချုံ့၍ cache လုပ်သည် (getBrotli တွင် disk စစ်သည် — mtime မလို)
export function precompressClientAssets(distDir) {
  assetsDir = path.join(distDir, 'assets');
  if (!fs.existsSync(assetsDir)) return;
  let n = 0;
  for (const f of fs.readdirSync(assetsDir)) {
    if (!/\.(js|css)$/.test(f)) continue;
    const buf = compressFile(path.join(assetsDir, f));
    if (buf) { brCache.set(`/assets/${f}`, buf); n++; }
  }
  console.log(`[brotli] precompressed ${n} static assets (quality 11)`);
}

export function getBrotli(urlPath) {
  let buf = brCache.get(urlPath);
  if (buf) return buf;
  // build အသစ်ပြီးမှ ပေါ်လာသော ဖိုင် (သို့) ပထမဆုံး request — lazily ချုံ့၍ သိမ်းသည်
  if (!assetsDir) return null;
  const f = urlPath.startsWith('/assets/') ? urlPath.slice('/assets/'.length) : '';
  if (!/\.(js|css)$/.test(f)) return null;
  const filePath = path.join(assetsDir, f);
  if (!fs.existsSync(filePath)) return null;
  buf = compressFile(filePath);
  if (buf) brCache.set(urlPath, buf);
  return buf;
}

// Express middleware — express.static မတိုင်မီ ထည့်ရန် · br လက်ခံသော client များကို
// precompressed brotli ကျွေးသည် (Content-Encoding: br · hashed filename → ၁ နှစ် immutable —
// lib/cachePolicy.js မှ တူညီသော တန်ဖိုး · nginx config နှင့် ကိုက်ညီရမည်)
export function brotliStatic(req, res, next) {
  if (!/br/.test(String(req.headers['accept-encoding'] || ''))) return next();
  // app.use('/assets', …) ဖြင့် mount သောကြောင့် req.path က '/index-…' သာ ပြန်သည် — baseUrl ပေါင်းမှ
  // အပြည့်အစုံ (getBrotli key က '/assets/…') ရသည်
  const buf = getBrotli(req.baseUrl + req.path);
  if (!buf) return next();
  const ext = path.extname(req.path);
  res.set('Content-Encoding', 'br');
  res.set('Content-Type', ext === '.css' ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8');
  res.set('Content-Length', String(buf.length));
  res.set('Cache-Control', ASSET_CACHE_CONTROL);
  res.set('Vary', 'Accept-Encoding');
  res.status(200).end(buf);
}

// HTML — brand/route အလိုက် ပြောင်းနိုင်သောကြောင့် content fingerprint ဖြင့် ကြိုချုံ့ထားသည်
const htmlBrCache = new Map();
export function sendHtmlBrotli(req, res, html, headers = {}) {
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Cache-Control', 'no-cache');
  for (const [k, v] of Object.entries(headers)) res.set(k, v);
  if (!/br/.test(String(req.headers['accept-encoding'] || ''))) {
    res.send(html);
    return;
  }
  // fingerprint — ဖိုင်အသစ်/brand အသစ်တိုင်း သီးခြား cache entry (သေးငယ်၍ အကန့်အသတ်ရှိ)
  let h = 5381;
  for (let i = 0; i < html.length; i++) h = ((h << 5) + h + html.charCodeAt(i)) >>> 0;
  let buf = htmlBrCache.get(h);
  if (!buf) {
    buf = zlib.brotliCompressSync(html, BR_PARAMS);
    if (htmlBrCache.size > 32) htmlBrCache.clear(); // brand/rebuild များများနှင့် memory မတက်စေရန်
    htmlBrCache.set(h, buf);
  }
  res.set('Content-Encoding', 'br');
  res.set('Content-Length', String(buf.length));
  res.set('Vary', 'Accept-Encoding');
  res.status(200).end(buf);
}
