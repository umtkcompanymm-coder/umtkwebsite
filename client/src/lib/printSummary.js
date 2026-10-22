// ============================================================
//  🖨️ Printable summary (History / မှတ်တမ်းများ)
// ------------------------------------------------------------
//  ဘာကြောင့် — ရက်/လ/နှစ် အလိုက် အကျဉ်းချုပ်ကို "Print Out" လုပ်နိုင်ရန်။
//  App ၏ CSS/print styles ကို မှီခိုခြင်း မရှိစေရ — window အသစ်တွင် ကိုယ်ပိုင်
//  သန့်ရှင်းသော table markup ရေး၍ ပြသည် (sidebar/theme ပါ ပါဝင်မည် မ ဟုတ်)။
//
//  ⚠️ စာသားအားလုံးကို HTML-escape လုပ်သည် — username · property title စသည်
//     DB မှ လာသဖြင့် `<` `&` ပါလျှင် print window ပျက်နိုင်/အန္တရာယ် ရှိနိုင်။
// ============================================================

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * ရက်စွဲ အပိုင်းအခြား (မှ → ထိ) ကို ပုံနှိပ် ခေါင်းစဉ်အောက် စာသား အဖြစ် ပြုလုပ်သည်။
 * တစ်ဖက် သာ ရွေးထားလျှင်လည်း မှန်ကန်စွာ ပြသည် (ဥပမာ `2026-10-01 →`)။
 * @param {string} from `YYYY-MM-DD` သို့မဟုတ် ဗလာ
 * @param {string} to `YYYY-MM-DD` သို့မဟုတ် ဗလာ
 * @param {string} allLabel နှစ်ခုလုံး ဗလာ ဖြစ်လျှင် ပြမည့် စာသား (ဥပမာ "အားလုံး")
 */
export function rangeLabel(from, to, allLabel = '') {
  const f = String(from || '').trim();
  const t = String(to || '').trim();
  if (f && t) return `${f} → ${t}`;
  if (f) return `${f} →`;
  if (t) return `→ ${t}`;
  return allLabel;
}

/**
 * ဇယားတစ်ခုကို window အသစ်တွင် ရေးပြီး print dialog ဖွင့်သည်။
 * @param {{ title: string, subtitle?: string, headers: string[], rows: Array<Array<string|number>>, footer?: string }} opts
 * @returns {boolean} window ဖွင့်နိုင်ခဲ့သလား (popup blocker ဖြစ်လျှင် false)
 */
export function printSummary({ title, subtitle = '', headers = [], rows = [], footer = '' }) {
  const w = typeof window !== 'undefined' ? window.open('', '_blank', 'width=960,height=720') : null;
  if (!w) return false;
  const head = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const body = rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
  w.document.write(`<!doctype html>
<html lang="my">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: "Pyidaungsu", "Myanmar Text", Arial, sans-serif; color: #0f172a; margin: 28px; }
  h1 { font-size: 18px; margin: 0 0 4px; }
  .sub { color: #475569; font-size: 12px; margin-bottom: 14px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 12px; text-align: left; vertical-align: top; }
  th { background: #f1f5f9; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  .foot { margin-top: 12px; color: #475569; font-size: 11px; }
  .bar { margin-bottom: 14px; }
  button { font-size: 12px; padding: 6px 12px; border-radius: 6px; border: 1px solid #94a3b8; background: #fff; cursor: pointer; }
  @media print { .bar { display: none; } body { margin: 0; } }
</style>
</head>
<body>
  <div class="bar"><button onclick="window.print()">🖨️ Print / ပုံနှိပ်</button></div>
  <h1>${esc(title)}</h1>
  ${subtitle ? `<div class="sub">${esc(subtitle)}</div>` : ''}
  <table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${headers.length || 1}">—</td></tr>`}</tbody></table>
  ${footer ? `<div class="foot">${esc(footer)}</div>` : ''}
</body>
</html>`);
  w.document.close();
  w.focus();
  // print dialog ကို အလိုအလျောက် ဖွင့် — အသုံးပြုသူက bar မှ ပြန်နှိပ်လည်း ရသည်
  setTimeout(() => { try { w.print(); } catch { /* ပိတ်သွားလျှင် မတားရ */ } }, 350);
  return true;
}
