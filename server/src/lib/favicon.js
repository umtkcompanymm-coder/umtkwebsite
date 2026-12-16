import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { UPLOAD_DIR } from './paths.js';

// ---------------- Favicon: Google search result တွင် ကုမ္ပဏီ logo ပေါ်ရန် ----------------
// Google က site favicon ကို search result ဘေးမှာ ပြသည် — အရင်က 🏠 emoji data-URI မို့
// တင်ထားသော brand logo ကို 64px PNG အဖြစ် ပြောင်း၍ /favicon.ico မှာ ကျွေးသည် (fallback: emoji SVG)
const FAVICON_FALLBACK_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🏠</text></svg>`;
let faviconCache = { at: 0, key: '', buf: null, type: 'image/png' };

async function readLogoBuffer(logoUrl) {
  const m = /^\/uploads\/brand\/([^/]+)$/.exec(logoUrl || '');
  if (!m) return null;
  const p = path.join(UPLOAD_DIR, 'brand', m[1]);
  if (fs.existsSync(p)) return fs.readFileSync(p);
  return null;
}

function registerFavicon(app, { getBrand }) {
  app.get('/favicon.ico', async (req, res, next) => {
    try {
      const brand = await getBrand();
      const key = brand?.logo || '__default__';
      if (Date.now() - faviconCache.at > 60000 || faviconCache.key !== key) {
        let buf = null;
        let type = 'image/png';
        const input = key === '__default__' ? null : await readLogoBuffer(key);
        if (input && input.length) {
          try {
            buf = await sharp(input).resize(64, 64, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
          } catch { buf = null; }
        }
        if (!buf) { buf = Buffer.from(FAVICON_FALLBACK_SVG); type = 'image/svg+xml'; }
        faviconCache = { at: Date.now(), key, buf, type };
      }
      res.set('Content-Type', faviconCache.type);
      res.set('Cache-Control', 'public, max-age=86400');
      res.set('X-Content-Type-Options', 'nosniff');
      return res.send(faviconCache.buf);
    } catch {
      next();
    }
  });
}

export { FAVICON_FALLBACK_SVG, readLogoBuffer, registerFavicon };
