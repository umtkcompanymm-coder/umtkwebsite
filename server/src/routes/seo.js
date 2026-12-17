import { Router } from 'express';
import { query } from '../db.js';

const router = Router();

// ---------------- SEO: robots.txt + sitemap.xml ----------------
router.get('/robots.txt', async (req, res) => {
  try {
    const site = (await query('SELECT value FROM settings WHERE key = $1', ['site_url'])).rows[0]?.value || 'http://localhost:5173';
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /app\n\nSitemap: ${site.replace(/\/$/, '')}/sitemap.xml\n`);
  } catch { res.type('text/plain').send('User-agent: *\nAllow: /\n'); }
});

router.get('/sitemap.xml', async (req, res) => {
  try {
    // 🔐 site_url + privacy_page_on ကို query တစ်ခုတည်းဖြင့် ဖတ်သည် — `/privacy` ကို Admin က
    // ဖွင့်ထားမှ (`!== '0'`) sitemap ထဲ ထည့်သည် (ပိတ်ထားစဉ် အဲ့ URL သည် `/` သို့ ပြန်ညွှန်သဖြင့်
    // sitemap ထဲ ပါလျှင် Google က လင့် အလွဲ အကြံပြုမိနိုင်သည်)
    const settingRows = (await query('SELECT key, value FROM settings WHERE key = ANY($1::text[])', [['site_url', 'privacy_page_on']])).rows;
    const kv = Object.fromEntries(settingRows.map((r) => [r.key, r.value]));
    const site = kv.site_url || 'http://localhost:5173';
    const base = site.replace(/\/$/, '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const rows = (await query("SELECT id, updated_at FROM properties WHERE is_active = true ORDER BY id")).rows;
    const lastmod = (d) => (d ? new Date(d).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));
    const urls = [
      `<url><loc>${base}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
      `<url><loc>${base}/properties</loc><changefreq>daily</changefreq><priority>0.9</priority></url>`,
      `<url><loc>${base}/wanted</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>`,
      `<url><loc>${base}/knowledge</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>`,
      `<url><loc>${base}/about</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>`,
      `<url><loc>${base}/contact</loc><changefreq>monthly</changefreq><priority>0.5</priority></url>`,
      ...(kv.privacy_page_on !== '0' ? [`<url><loc>${base}/privacy</loc><changefreq>monthly</changefreq><priority>0.4</priority></url>`] : []),
      ...rows.map((p) => `<url><loc>${base}/properties/${p.id}</loc><lastmod>${lastmod(p.updated_at)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`),
    ];
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
  } catch (e) {
    // 🔐 H-4 — အတွင်းပိုင်း error message ကို public page မှ မပေါက် — server log သို့သာ ရေးသည်
    console.error('[sitemap]', e.stack || e.message);
    res.status(500).type('text/plain').send('Sitemap error');
  }
});


export default router;
