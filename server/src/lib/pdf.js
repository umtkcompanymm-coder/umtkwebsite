// ============================================================
// Report PDF builder — HTML → headless Chromium (Puppeteer)
// ------------------------------------------------------------
// မြန်မာစာ (complex script) မှန်ကန်စွာ ပုံဖော်ရန် Chromium/HarfBuzz ကို သုံးသည်
// (PDFKit သည် သရ/ဗျည်းတွဲစပ်မှုကို မှားယွင်းစွာ ထုတ်ပေးသည်)။
// buildPdf ၏ signature ကို မပြောင်းပါ — reports/properties/ads routes များ
// ပြောင်းစရာမလိုဘဲ ဆက်သုံးနိုင်သည်။
// ============================================================
import { htmlToPdf, logoDataUri, logoBoxHtml, esc } from './pdf-html.js';
import { getBranding } from './branding.js';

// moneyUnit: 'lakh' (သိန်း) / 'million' (သန်း) / 'crore' (ကုဋေ) — Admin ရွေးထားသည့်အတိုင်း client နှင့် တစ်ပြေးညီ
export function fmtMoney(v, currency = 'MMK', moneyUnit = 'lakh') {
  if (v === null || v === undefined || v === '') return '—';
  const num = Number(v);
  if (isNaN(num)) return '—';
  const sym = currency === 'USD' ? '$ ' : currency === 'THB' ? '฿ ' : currency === 'SGD' ? 'S$ ' : '';
  const abs = Math.abs(num);
  if (moneyUnit === 'million') {
    if (abs >= 1e6) return `${sym}${(num / 1e6).toLocaleString('en-US', { maximumFractionDigits: 1 })} သန်း`;
    return `${sym}${num.toLocaleString()}`;
  }
  if (moneyUnit === 'crore') {
    if (abs >= 1e7) return `${sym}${(num / 1e7).toLocaleString('en-US', { maximumFractionDigits: 2 })} ကုဋေ`;
    if (abs >= 1e5) return `${sym}${(num / 1e5).toLocaleString('en-US', { maximumFractionDigits: 1 })} သိန်း`;
    return `${sym}${num.toLocaleString()}`;
  }
  // lakh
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
 * Build a polished PDF report.
 * columns: [{ header, width (pt), key, align ('left'|'center'|'right'), money, date }]
 * rows:    array of plain objects
 */
export async function buildPdf({ companyName = '', tagline = '', logoUrl = null, logoBg = '', logoShape = 'rounded', logoSize = 40, logoPadding = 4,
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
  return htmlToPdf(html, { footer });
}

// ============================================================
// Branding → PDF options — route တိုင်းတွင် payload ၈ လိုင်း ထပ်မရေးရ
// ------------------------------------------------------------
// routes/ads · agents · clients · properties · reports တို့တွင် buildPdf အတွက်
// companyName / tagline / logo* / moneyUnit ကို တစ်ခုချင်း ရေးထားသဖြင့်
// တူညီသော ၈ လိုင်း ၅ နေရာ ထပ်နေခဲ့သည် — ဤ helper နှစ်ခုဖြင့် တစ်နေရာတည်းသာ ထားသည်။
//
// getBranding() သည် default များ ('rounded' / '40' / '4' / 'lakh') ကို ဖြည့်ပြီးသား
// ဖြစ်သဖြင့် buildPdf ၏ default များနှင့် တူညီသည် — payload တန်ဖိုး မပြောင်းပါ။
// ============================================================

/** branding settings → buildPdf ရဲ့ branding fields (sync — query ထပ်မခေါ်ရ) */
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

/** branding ကို ဆွဲပြီး branded PDF တည်ဆောက်သည် (opts က အနိုင်ရသည်) */
export async function buildBrandedPdf(opts = {}) {
  const b = await getBranding();
  return buildPdf({ ...brandingPdfFields(b), ...opts });
}
