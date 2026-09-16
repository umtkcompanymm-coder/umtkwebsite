// Render docs/Audit-Report-2026-09-09.md → Burmese PDF (Pyidaungsu font)
// Usage:
//   npm run pdf:audit            (server/ ထဲမှ) — md မှ PDF အသစ် ဆွဲ
//   node scripts/gen-audit-pdf.mjs
// CI freshness check — scripts/check-audit-pdf.mjs က `mdToHtml()` ကို ပြန်သုံးသည်
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const MD = path.join(ROOT, 'docs', 'Audit-Report-2026-09-09.md');
const FONT = path.join(ROOT, 'server', 'assets', 'fonts', 'Pyidaungsu-2.5.3_Regular.ttf');
const OUT = path.join(ROOT, 'docs', 'Audit-Report-2026-09-09.pdf');

// minimal markdown → HTML
function esc(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function inline(s) {
  return esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

// Windows checkout တွင် CRLF ဖြစ်နိုင်သဖြင့် — `.*`+`$` regex များ မကိုက်မီ LF သို့ သမဝါယမ (normalize)
export function mdToHtml(mdRaw) {
  const md = String(mdRaw ?? '').replace(/\r\n/g, '\n');
  const lines = md.split('\n');
  let html = '';
  let inTable = false, inList = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.startsWith('|') && l.endsWith('|') && inTable) {
      const cells = l.split('|').slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      html += '<tr>' + cells.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>';
      continue;
    }
    if (l.startsWith('|')) {
      if (inList) { html += '</ul>'; inList = false; }
      inTable = true;
      html += '<table><thead><tr>' + l.split('|').slice(1, -1).map((c) => `<th>${inline(c.trim())}</th>`).join('') + '</tr></thead><tbody>';
      continue;
    }
    if (inTable) { html += '</tbody></table>'; inTable = false; }
    if (/^#{1,3} /.test(l)) {
      if (inList) { html += '</ul>'; inList = false; }
      const m = l.match(/^(#{1,3}) (.*)$/);
      const lvl = m[1].length;
      html += `<h${lvl}>${inline(m[2])}</h${lvl}>`;
      continue;
    }
    if (/^- /.test(l)) {
      if (!inList) html += '<ul>';
      inList = true;
      html += `<li>${inline(l.slice(2))}</li>`;
      continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    if (l.trim() === '') continue;
    if (l.startsWith('> ')) { html += `<blockquote>${inline(l.slice(2))}</blockquote>`; continue; }
    html += `<p>${inline(l)}</p>`;
  }
  if (inTable) html += '</tbody></table>';
  if (inList) html += '</ul>';
  return html;
}

const md = readFileSync(MD, 'utf8');
const html = mdToHtml(md);

const full = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Pyidaungsu'; src: url('file:///${FONT.replace(/\\/g, '/')}'); font-weight: normal; }
* { box-sizing: border-box; }
body { font-family: 'Pyidaungsu', sans-serif; font-size: 9.5pt; line-height: 1.55; color: #0f172a; margin: 0; padding: 28px 34px; }
h1 { font-size: 17pt; color: #14532d; border-bottom: 3px solid #14532d; padding-bottom: 8px; margin-top: 0; }
h2 { font-size: 13pt; color: #14532d; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 18px; page-break-after: avoid; }
h3 { font-size: 11pt; color: #1e3a8a; margin-top: 14px; page-break-after: avoid; }
p { margin: 5px 0; }
ul { margin: 5px 0; padding-left: 20px; }
li { margin: 2px 0; }
code { background: #f1f5f9; padding: 1px 4px; border-radius: 3px; font-size: 8.5pt; }
table { border-collapse: collapse; width: 100%; margin: 8px 0; font-size: 8.5pt; }
th, td { border: 1px solid #cbd5e1; padding: 4px 6px; text-align: left; vertical-align: top; word-break: break-word; }
th { background: #14532d; color: #fff; }
tr:nth-child(even) td { background: #f8fafc; }
blockquote { border-left: 3px solid #b45309; background: #fffbeb; margin: 6px 0; padding: 6px 10px; }
</style></head><body>${html}</body></html>`;

writeFileSync(path.join(__dirname, '_audit-report.html'), full, 'utf8');

const { default: puppeteer } = await import('puppeteer');
const browser = await puppeteer.launch({ args: ['--no-sandbox', '--disable-gpu'] });
try {
  const page = await browser.newPage();
  await page.setContent(full, { waitUntil: 'networkidle0' });
  await page.pdf({ path: OUT, format: 'A4', printBackground: true, margin: { top: '24px', bottom: '24px', left: '20px', right: '20px' } });
  console.log('PDF written:', OUT);
} finally {
  await browser.close();
}
