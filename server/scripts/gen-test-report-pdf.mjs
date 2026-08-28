// ============================================================
// Software Test Report HTML → PDF (Myanmar) generator
// ------------------------------------------------------------
// System Chrome (headless) ဖြင့် HTML ကို PDF အဖြစ် ပြောင်းသည်။
// မြန်မာစာ မှန်ကန်စွာ ပုံဖော်ရန် Pyidaungsu ဖောင့်ကို base64
// data-URI ဖြင့် HTML ထဲ ထည့်သွင်းသည် (pdf-html.js နှင့် တူညီသော နည်းလမ်း)။
//
// သုံးရန်:
//   node gen-test-report-pdf.mjs <report.html> <out.pdf>
// ============================================================
import fs from 'fs';
import path from 'path';
import os from 'os';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONT_PATH = path.join(__dirname, '../assets/fonts/Pyidaungsu-2.5.3_Regular.ttf');

const [, , htmlPath, outPdf] = process.argv;
if (!htmlPath || !outPdf) {
  console.error('Usage: node gen-test-report-pdf.mjs <report.html> <out.pdf>');
  process.exit(1);
}

// 1) Pyidaungsu ဖောင့် → base64 → @font-face ထည့်သည်
const b64 = fs.readFileSync(FONT_PATH).toString('base64');
const fontCss =
  `<style>@font-face{font-family:'Pyidaungsu';src:url(data:font/truetype;base64,${b64}) format('truetype');font-weight:normal;font-style:normal;}</style>`;
let html = fs.readFileSync(htmlPath, 'utf8');
if (!html.includes("font-family:'Pyidaungsu'")) {
  html = html.replace(/<head>/, '<head>' + fontCss);
}

// 2) ယာယီ HTML ဖိုင် ရေးသည်
const tmp = path.join(os.tmpdir(), 'umtkap-test-report-' + Date.now() + '.html');
fs.writeFileSync(tmp, html);

// 3) Chrome ရှာသည် (system Chrome ဦးစားပေး)
const candidates = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium-browser',
].filter(Boolean);
const chrome = candidates.find((p) => p && fs.existsSync(p));
if (!chrome) {
  fs.unlinkSync(tmp);
  console.error('Chrome မတွေ့ပါ — အောက်ပါနေရာများကို စစ်ပါ:', candidates.join(', '));
  process.exit(1);
}

// 4) Headless print-to-PDF (A4 — HTML ထဲက @page rule ကို လိုက်နာသည်)
const fileUrl = 'file:///' + tmp.replace(/\\/g, '/');
const res = spawnSync(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--no-pdf-header-footer',
  '--print-to-pdf=' + outPdf,
  '--virtual-time-budget=12000',
  fileUrl,
], { stdio: 'pipe', encoding: 'utf8', timeout: 90000 });

fs.unlinkSync(tmp); // ယာယီဖိုင် ရှင်းသည်

if (res.status !== 0 || !fs.existsSync(outPdf) || fs.statSync(outPdf).size < 1000) {
  console.error('PDF ထုတ်ရန် မအောင်မြင်ပါ');
  if (res.stderr) console.error(res.stderr.slice(0, 1500));
  process.exit(1);
}
console.log('PDF OK:', path.resolve(outPdf), '—', fs.statSync(outPdf).size, 'bytes');
