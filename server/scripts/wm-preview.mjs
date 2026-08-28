/**
 * Watermark Spacing Preview Generator
 * -------------------------------------------------
 * Admin ဆက်တင် → PDF watermark → "အကြားအကွာ (pt)" slider (range 80–260, default 140) ၏
 * သိပ်သည်းမှု အဆင့် (၃) ခုကို တကယ့် applyPdfWatermark() ဖြင့် စမ်းပြီး
 * PNG screenshot + self-contained HTML preview ထုတ်ပေးသည်။
 *
 * Usage:  node scripts/wm-preview.mjs
 * Output: wm-preview/ (project root) — wm-preview.html + page1 PNG (×3)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import sharp from 'sharp';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import { applyPdfWatermark } from '../src/lib/images.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, '../../wm-preview');
const require = createRequire(import.meta.url);
GlobalWorkerOptions.workerSrc = pathToFileURL(
  require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
).href;

// ---- Admin slider range (client/src/pages/admin/AdminPanel.jsx) ----
const LEVELS = [
  { label: 'ကျစ် (Dense)',   sub: 'slider min',  spacing: 80  },
  { label: 'ပုံမှန် (Normal)', sub: 'default',     spacing: 140 },
  { label: 'ပေါ့ (Sparse)',  sub: 'slider max',  spacing: 260 },
];
const OPACITY = 0.14;   // admin default 14%
const FONT_PT = 56;     // admin default 56pt
const COMPANY = 'UMTK Real Estate';

// ---------- 1) Sample A4 PDF (property-style document) ----------
async function makeSamplePdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const body = await doc.embedFont(StandardFonts.Helvetica);

  page.drawText('PROPERTY CONTRACT', { x: 72, y: 770, size: 18, font, color: rgb(0.15, 0.15, 0.15) });
  page.drawText('Document No: UMTK-2026-0817', { x: 72, y: 745, size: 10, font: body, color: rgb(0.4, 0.4, 0.4) });

  const lorem = [
    'This agreement is made and entered into by and between the Seller and the Buyer',
    'for the parcel of land located at Bahan Township, Yangon. The property is sold',
    'with all rights, title and interest free of any encumbrances or third-party claims.',
    'The total consideration for the property is Thirty-Five Lakh Kyats (35,000,000 MMK),',
    'payable in accordance with the schedule set forth in Clause 3 of this agreement.',
    '',
    'Clause 1 — Property Description: 0.5 acre residential land, corner plot with road',
    'access on two sides, flat terrain, suitable for residential development.',
    '',
    'Clause 2 — Purchase Price: The parties agree that the purchase price is final and',
    'binding. Any taxes, registration fees and legal charges shall be borne by the Buyer.',
    '',
    'Clause 3 — Payment Schedule: A down payment of 20% shall be paid upon execution of',
    'this agreement. The remaining balance shall be settled within ninety (90) days.',
    '',
    'Clause 4 — Title Guarantee: The Seller warrants that the property is free from all',
    'liens, mortgages and legal disputes. The Seller shall provide original title deeds.',
    '',
    'Clause 5 — Delivery: Physical possession of the property shall be transferred upon',
    'full payment. Any utilities and taxes due shall be settled before handover.',
    '',
    'Clause 6 — Default: If the Buyer fails to make payment on schedule, the Seller may',
    'terminate this agreement and retain the down payment as liquidated damages.',
    '',
    'In witness whereof, the parties have executed this agreement on the date first above',
    'written. This document is electronically watermarked to prevent forgery.',
  ];
  let y = 700;
  for (const line of lorem) {
    page.drawText(line, { x: 72, y, size: 11, font: body, color: rgb(0.2, 0.2, 0.2) });
    y -= 17;
  }

  page.drawRectangle({ x: 72, y: 88, width: 451, height: 60, borderColor: rgb(0.7, 0.7, 0.7), borderWidth: 0.8 });
  page.drawText('Seller: ................................', { x: 84, y: 122, size: 9, font: body, color: rgb(0.35, 0.35, 0.35) });
  page.drawText('Buyer:  ................................', { x: 84, y: 102, size: 9, font: body, color: rgb(0.35, 0.35, 0.35) });

  return Buffer.from(await doc.save());
}

// ---------- 2) Sample brand logo (SVG → PNG via sharp) ----------
async function makeLogo() {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
    <rect width="512" height="512" rx="96" fill="#1d4ed8"/>
    <text x="256" y="250" font-family="Arial, sans-serif" font-size="150" font-weight="bold" fill="#ffffff" text-anchor="middle">UM</text>
    <text x="256" y="410" font-family="Arial, sans-serif" font-size="120" font-weight="bold" fill="#93c5fd" text-anchor="middle">TK</text>
  </svg>`);
  return sharp(svg).png().toBuffer();
}

// ---------- 3) PDF page 1 → PNG (pdfjs + canvas — white background, faithful render) ----------
class NodeCanvasFactory {
  create(width, height) {
    const canvas = createCanvas(width, height);
    return { canvas, context: canvas.getContext('2d') };
  }
  reset(canvas, width, height) {
    canvas.width = width;
    canvas.height = height;
  }
  destroy() {}
}

async function pdfToPng(pdfPath, pngPath, scale = 2) {
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const doc = await getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale });
  const factory = new NodeCanvasFactory();
  const { canvas, context } = factory.create(Math.floor(viewport.width), Math.floor(viewport.height));
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;
  fs.writeFileSync(pngPath, canvas.toBuffer('image/png'));
}

// ---------- main ----------
async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const sample = await makeSamplePdf();
  const logoBuf = await makeLogo();

  const results = [];
  for (const lvl of LEVELS) {
    const pdfPath = path.join(OUT_DIR, `wm-${lvl.spacing}.pdf`);
    const pngPath = path.join(OUT_DIR, `wm-${lvl.spacing}.png`);
    fs.writeFileSync(pdfPath, sample);
    const ok = await applyPdfWatermark(pdfPath, logoBuf, COMPANY, {
      opacity: OPACITY, font: FONT_PT, spacing: lvl.spacing,
    });
    if (!ok) throw new Error(`watermark failed for spacing=${lvl.spacing}`);
    await pdfToPng(pdfPath, pngPath);
    const b64 = fs.readFileSync(pngPath).toString('base64');
    results.push({ ...lvl, b64 });
    console.log(`OK spacing=${lvl.spacing}pt → ${path.basename(pngPath)}`);
  }

  // ---------- 4) Self-contained HTML ----------
  const cards = results.map((r) => `
    <div class="card">
      <div class="tag">${r.label} <span class="sub">· ${r.sub} · spacing ${r.spacing}pt</span></div>
      <img src="data:image/png;base64,${r.b64}" alt="${r.label}"/>
    </div>`).join('\n');

  const html = `<!DOCTYPE html>
<html lang="my">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>PDF Watermark Spacing — ၃ ဆင့် နှိုင်းယှဉ်ချက်</title>
<style>
  body { font-family: 'Pyidaungsu', 'Segoe UI', sans-serif; background:#0f172a; color:#e2e8f0; margin:0; padding:24px; }
  h1 { font-size:20px; margin:0 0 4px; }
  .hint { color:#94a3b8; font-size:13px; margin-bottom:18px; }
  .grid { display:flex; gap:16px; flex-wrap:wrap; align-items:flex-start; }
  .card { background:#1e293b; border:1px solid #334155; border-radius:12px; padding:12px; width:min(400px, 100%); }
  .tag { font-size:14px; font-weight:600; margin-bottom:8px; }
  .tag .sub { color:#94a3b8; font-weight:400; font-size:12px; }
  img { width:100%; border-radius:6px; border:1px solid #334155; display:block; }
  .note { margin-top:18px; font-size:12px; color:#64748b; max-width:900px; line-height:1.6; }
  code { background:#0f172a; padding:1px 5px; border-radius:4px; }
</style>
</head>
<body>
  <h1>📄 PDF Watermark — သိပ်သည်းမှု (Spacing) အဆင့် ၃ ခု</h1>
  <div class="hint">Admin → ဆက်တင် → PDF watermark → <b>အကြားအကွာ (pt — သေးလေ သိပ်လေ)</b> slider (80–260) · opacity 14% · font 56pt · A4 page 1 · logo + "UMTK Real Estate" diagonal</div>
  <div class="grid">
${cards}
  </div>
  <div class="note">💡 Slider က <code>80 (အကျစ်ဆုံး)</code> မှ <code>260 (အပေါ့ဆုံး)</code> အထိ ချိန်နိုင်သည် — default <code>140</code>။
  Spacing နည်းလေ စာလုံးတန်းများလေ (ဖျက်ရခက်၊ မျက်စိ ပိုကျိန်)၊ များလေ ရှင်းလင်းလေ (အလှ၊ ဖတ်ရလွယ်)။
  အထက်ပါ နမူနာ ၃ ခုကို ဆက်တင်ထဲက တကယ့် <code>applyPdfWatermark()</code> ဖြင့် ထုတ်ထားသည်။</div>
</body>
</html>`;

  fs.writeFileSync(path.join(OUT_DIR, 'wm-preview.html'), html);
  console.log('\nHTML →', path.join(OUT_DIR, 'wm-preview.html'));
}

main().catch((e) => { console.error('Fatal:', e); process.exit(1); });
