// ============================================================
// Report PDF builder — HTML → headless Chromium (Puppeteer)
// ------------------------------------------------------------
// မြန်မာစာ (complex script) မှန်ကန်စွာ ပုံဖော်ရန် Chromium/HarfBuzz ကို သုံးသည်
// (PDFKit သည် သရ/ဗျည်းတွဲစပ်မှုကို မှားယွင်းစွာ ထုတ်ပေးသည်)။
// ⚠️ 2026-10-14 — PDF ကို RAM ထဲ buffer အဖြစ် **မဆောက်တော့ပါ**။ route များသည်
// `buildPdfFile()` / `buildBrandedPdfFile()` (disk path ပြန်) ကို သုံးပြီး
// `streamFileAndDelete()` (download) သို့ `attachments:[{path}]` (email) ဖြင့်
// ပို့ပြီးချင်း ဖျက်သည် — buffer ပြန်သည့် path ကို route မှ မခေါ်ရ
// (guard: test/export-temp-files.test.js)။
// ============================================================
import { htmlToPdfFile, logoDataUri, logoBoxHtml, esc } from './pdf-html.js';
import { getBranding } from './branding.js';
import { newTempPath, safeUnlink } from './tempArtifacts.js';
import { addPhase } from './exportTiming.js';

// moneyUnit: 'lakh' (သိန်း) / 'kyat' (ကျပ် အလုံးစုံ) — Admin ရွေးထားသည့်အတိုင်း client နှင့် တစ်ပြေးညီ
// ⚠️ ဆက်တင်ဟောင်း ('million'/'crore') ကျန်နေလျှင် သိန်း အဖြစ်သာ ပြသည် — သန်း/ကုဋေ ဖြုတ်ပြီး
export function fmtMoney(v, currency = 'MMK', moneyUnit = 'lakh') {
  if (v === null || v === undefined || v === '') return '—';
  const num = Number(v);
  if (isNaN(num)) return '—';
  const sym = currency === 'USD' ? '$ ' : currency === 'THB' ? '฿ ' : currency === 'SGD' ? 'S$ ' : '';
  // ကျပ် အလုံးစုံ — ကော်မာဖြင့် အတိအကျ
  if (moneyUnit === 'kyat') return `${sym}${num.toLocaleString()}`;
  // သိန်း (1 သိန်း = 100,000 ကျပ်) — သိန်း ၁ အောက် ပမာဏများမှာ ကျပ် အတိုင်း
  const abs = Math.abs(num);
  if (abs >= 1e5) return `${sym}${(num / 1e5).toLocaleString('en-US', { maximumFractionDigits: 1 })} သိန်း`;
  return `${sym}${num.toLocaleString()}`;
}

function cellText(raw, col, moneyUnit, currency) {
  let text = raw === null || raw === undefined || raw === '' ? '—' : String(raw);
  if (col.money) text = fmtMoney(raw, currency || 'MMK', moneyUnit);
  if (col.date && raw) {
    const d = new Date(raw);
    if (!isNaN(d)) text = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  return text;
}

/**
 * Report အတွက် HTML စာသား + footer ကို တည်ဆောက်သည် (sync မဟုတ် — logo data-URI အတွက် async)။
 * disk path နှင့် buffer path နှစ်ခုလုံး ဤတစ်နေရာတည်းမှ ထုတ်သဖြင့် ရလဒ် တူညီသည်။
 * columns: [{ header, width (pt), key, align ('left'|'center'|'right'), money, date }]
 * rows:    array of plain objects
 */
async function renderPdfHtml({ companyName = '', tagline = '', logoUrl = null, logoBg = '', logoShape = 'rounded', logoSize = 40, logoPadding = 4,
                               title, subtitle = '', user = '', generatedAt = new Date(), columns = [], rows = [], totals = [], moneyUnit = 'lakh' }) {
  const logo = await logoDataUri(logoUrl);
  const totalW = columns.reduce((a, c) => a + (Number(c.width) || 0), 0) || 1;
  const pct = (w) => `${((Number(w) || 0) / totalW * 100).toFixed(2)}%`;

  const headerCells = columns.map((c) =>
    `<th style="width:${pct(c.width)};padding:6pt 5pt;text-align:${c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left'};font-size:9pt;font-weight:bold;color:#fff;background:#14532d;border:1px solid #14532d;">${esc(c.header)}</th>`
  ).join('');

  const bodyRows = rows.map((r) => {
    const cells = columns.map((c, i) => {
      const align = c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left';
      return `<td style="padding:5pt;text-align:${align};font-size:9pt;color:#0f172a;border:1px solid #e2e8f0;vertical-align:top;overflow-wrap:break-word;word-break:break-word;">${esc(cellText(r[c.key], c, moneyUnit, r.currency))}</td>`;
    }).join('');
    return `<tr style="page-break-inside:avoid;">${cells}</tr>`;
  }).join('');

  let totalsHtml = '';
  if (totals.length) {
    const cells = columns.map((c, i) => {
      const t = totals.find((x) => x.col === i);
      const align = c.align === 'right' ? 'right' : c.align === 'center' ? 'center' : 'left';
      const content = t ? t.label : (i === 0 ? 'စုစုပေါင်း' : '');
      return `<td style="padding:6pt 5pt;text-align:${align};font-size:9pt;font-weight:bold;color:#0f172a;border:1px solid #e2e8f0;background:#f1f5f9;">${esc(content)}</td>`;
    }).join('');
    totalsHtml = `<tr style="page-break-inside:avoid;">${cells}</tr>`;
  }

  const meta = [subtitle, `ထုတ်ယူသူ: ${user || '—'}`, `ထုတ်ယူချိန်: ${generatedAt.toLocaleString('en-GB')}`].filter(Boolean).join('   ·   ');

  const html = `
  <div style="border-top:3pt solid #14532d;padding-top:10pt;display:flex;gap:12pt;align-items:flex-start;">
    ${logoBoxHtml(logo, logoBg, logoShape, logoSize, logoPadding)}
    <div style="flex:1;min-width:0;">
      <div style="font-size:20pt;font-weight:bold;color:#0f172a;line-height:1.25;">${esc(companyName || 'အိမ်ခြံမြေ စနစ်')}</div>
      ${tagline ? `<div style="font-size:9pt;color:#64748b;margin-top:2pt;">${esc(tagline)}</div>` : ''}
    </div>
  </div>
  <div style="font-size:15pt;color:#14532d;font-weight:bold;margin-top:12pt;">${esc(title || 'အစီရင်ခံစာ')}</div>
  <div style="font-size:8.5pt;color:#94a3b8;margin-top:3pt;margin-bottom:12pt;">${esc(meta)}</div>
  <table>
    <thead><tr style="page-break-inside:avoid;">${headerCells}</tr></thead>
    <tbody>${bodyRows}${totalsHtml}</tbody>
  </table>`;

  const footer = `${esc(companyName || '')}  ·  စာမျက်နှာ <span class="pageNumber"></span> / <span class="totalPages"></span>`;
  return { html, footer };
}

/**
 * PDF ကို **disk** ပေါ်သို့ တိုက်ရိုက် ရေးပြီး temp လမ်းကြောင်း ပြန်သည် —
 * RAM ထဲ PDF buffer ကို လုံးဝ မစုပါ (2026-10-14 OOM ပြီးနောက် ရည်ရွယ်ချက်)။
 * caller က `streamFileAndDelete(res, path, ...)` (သို့) `attachments: [{ path }]` +
 * `safeUnlink()` ဖြင့် အသုံးပြုပြီးချင်း ဖျက်ရမည်။
 * @returns {Promise<string>} temp PDF လမ်းကြောင်း
 */
// ============================================================
// 🧠 PDF pipeline concurrency — HTML build + Chrome render
// ------------------------------------------------------------
// `TYPE_LIMIT` က **render task** ကိုသာ ကန့်သတ်သည်။ သို့သော် `renderPdfHtml()` (HTML string ကြီး
// ဆောက်ခြင်း) ကတော့ တောင်းဆိုချက် တိုင်းတွင် တစ်ပြိုင်နက် လုပ်နေသဖြင့် PDF export ၅ ခု တပြိုင်နက်
// လုပ်လျှင် HTML string ၅ ခု + ဒေတာ ၅ စု ကို memory တွင် ဆွဲကိုင်ထားရသည် (node RSS တက်)။
// ဤ semaphore က pipeline တစ်ခုလုံးကို တစ်ချိန်တည်း ၁ ခု (default) သာ ခွင့်ပြုသည် ⇒
// peak memory ကို MemoryHigh အောက် တည်ငြိမ်စေသည်။ `CPU_PDF_BUILD_LIMIT` ဖြင့် ချိန်နိုင်သည်။
// ============================================================
const PDF_BUILD_LIMIT = (() => {
  const n = parseInt(process.env.CPU_PDF_BUILD_LIMIT || '', 10);
  return Number.isFinite(n) && n > 0 ? Math.min(4, n) : 1;
})();
let pdfBuildsActive = 0;
const pdfBuildWaiters = [];
let pdfBuildPeak = 0;

async function acquirePdfSlot() {
  while (pdfBuildsActive >= PDF_BUILD_LIMIT) {
    await new Promise((r) => pdfBuildWaiters.push(r));
  }
  pdfBuildsActive++;
  if (pdfBuildsActive > pdfBuildPeak) pdfBuildPeak = pdfBuildsActive;
}

function releasePdfSlot() {
  pdfBuildsActive = Math.max(0, pdfBuildsActive - 1);
  const next = pdfBuildWaiters.shift();
  if (next) next();
}

/** ops — PDF pipeline အခြေအနေ */
export function pdfPipelineStats() {
  return { limit: PDF_BUILD_LIMIT, active: pdfBuildsActive, waiting: pdfBuildWaiters.length, peak: pdfBuildPeak };
}

export async function buildPdfFile(opts = {}) {
  // ⏱️ `buildq` = PDF build slot (PDF_BUILD_LIMIT) လွတ်သည်အထိ စောင့်ချိန်
  const tq = performance.now();
  await acquirePdfSlot();
  addPhase('buildq', performance.now() - tq);
  try {
    return await buildPdfFileUnlocked(opts);
  } finally {
    releasePdfSlot();
  }
}

async function buildPdfFileUnlocked(opts) {
  // ⏱️ `build` = main thread တွင် HTML string ဆောက်ချိန် (§14 — Chrome render ထက် ပိုကြာ · ~1.4s/ခု)
  const tb = performance.now();
  const { html, footer } = await renderPdfHtml(opts);
  addPhase('build', performance.now() - tb);
  const outPath = newTempPath('.pdf', 'report');
  try {
    const pdfOpts = {
      format: opts.format,
      landscape: opts.landscape,
      width: opts.width,
      height: opts.height,
      margin: opts.margin,
      printBackground: opts.printBackground,
      outline: opts.outline,
      displayHeaderFooter: opts.displayHeaderFooter,
      headerTemplate: opts.headerTemplate,
    };
    Object.keys(pdfOpts).forEach((k) => pdfOpts[k] === undefined && delete pdfOpts[k]);
    return await htmlToPdfFile(html, { footer, outPath, pdf: pdfOpts });
  } catch (e) {
    safeUnlink(outPath); // ကျန်ခဲ့သော တစ်စိတ်တစ်ပိုင်း ဖိုင် — မကျန်စေရ
    throw e;
  }
}

// ============================================================
// Branding → PDF options — route တိုင်းတွင် payload ၈ လိုင်း ထပ်မရေးရ
// ------------------------------------------------------------
// routes/ads · agents · clients · properties · reports တို့တွင် PDF builder အတွက်
// companyName / tagline / logo* / moneyUnit ကို တစ်ခုချင်း ရေးထားသဖြင့်
// တူညီသော ၈ လိုင်း ၅ နေရာ ထပ်နေခဲ့သည် — ဤ helper နှစ်ခုဖြင့် တစ်နေရာတည်းသာ ထားသည်။
//
// getBranding() သည် default များ ('rounded' / '40' / '4' / 'lakh') ကို ဖြည့်ပြီးသား
// ဖြစ်သဖြင့် `renderPdfHtml()` ၏ default များနှင့် တူညီသည် — payload တန်ဖိုး မပြောင်းပါ။
// ============================================================

// ============================================================
// 📄 PDF စာမျက်နှာ ဆက်တင် — အရွယ်အစား (A4/Legal/…) + အပြင်အဆင် (Portrait/Landscape)
// ------------------------------------------------------------
// Client က `?format=Legal&landscape=1` (download) သို့မဟုတ် body `{format, landscape}`
// (email) ဖြင့် ပို့လာသည်ကို route တိုင်း တစ်နေရာတည်းမှ ဖတ်သည် — route တစ်ခုချင်း
// parse ရေးစရာ မလိုအပ်စေရ။
// ⚠️ ခွင့်ပြုထားသော တန်ဖိုးသာ လက်ခံသည် — မမှန်ကန်လျှင် **မူလ (A4 · Portrait)** သို့
//    တိတ်တဆိတ် ပြန်ကျသည် (Puppeteer က မမှန်သော format ဖြင့် throw လုပ်မည် မဟုတ်စေရ၊
//    သုံးသူက URL ကို ကိုယ်တိုင် ပြင်ရိုက်လျှင်လည်း အလုပ်မပျက်စေရ)။
// ============================================================
export const PDF_FORMATS = ['A4', 'A5', 'A3', 'Letter', 'Legal', 'Tabloid'];
const LANDSCAPE_VALUES = new Set(['1', 'true', 'yes', 'on', 'landscape', 'horizontal']);

/**
 * route ၏ query/body မှ PDF page option ကို ထုတ်သည်။
 * @param {object} src — req.query သို့မဟုတ် req.body (သို့) filter object
 * @returns {{format?: string, landscape?: boolean}} `buildPdfFile()` သို့ တိုက်ရိုက် ဖြန့်ထည့်နိုင်
 */
export function pdfPageOptions(src = {}) {
  const raw = String(src?.format ?? src?.page_size ?? src?.pageSize ?? '').trim();
  const hit = PDF_FORMATS.find((f) => f.toLowerCase() === raw.toLowerCase());
  const landscape = LANDSCAPE_VALUES.has(String(src?.landscape ?? src?.orientation ?? '').trim().toLowerCase());
  const out = {};
  if (hit) out.format = hit; // A4 သည် မူလဖြစ်၍ ထည့်မထည့် ရလဒ် တူသည်
  if (landscape) out.landscape = true;
  return out;
}

/** branding settings → PDF builder ရဲ့ branding fields (sync — query ထပ်မခေါ်ရ) */
export function brandingPdfFields(b) {
  return {
    companyName: b.companyName,
    tagline: b.tagline,
    logoUrl: b.logoUrl,
    logoBg: b.logoBg,
    logoShape: b.logoShape,
    logoSize: b.logoSize,
    logoPadding: b.logoPadding,
    moneyUnit: b.moneyUnit,
  };
}

/** branding ကို ဆွဲပြီး branded PDF ကို disk ပေါ် တည်ဆောက်သည် (opts က အနိုင်ရသည်)
 * @returns {Promise<string>} temp PDF လမ်းကြောင်း — caller က အသုံးပြုပြီးချင်း ဖျက်ရမည် */
export async function buildBrandedPdfFile(opts = {}) {
  const b = await getBranding();
  return buildPdfFile({ ...brandingPdfFields(b), ...opts });
}
