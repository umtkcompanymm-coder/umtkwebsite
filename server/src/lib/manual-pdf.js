// ============================================================
// အသုံးပြုသူ လက်စွဲ (User Manual) PDF — HTML → Chromium engine
// ------------------------------------------------------------
// မြန်မာစာ မှန်ကန်စွာ ပုံဖော်ရန် htmlToPdf (Puppeteer/HarfBuzz) ကို သုံးသည်။
// CHAPTERS အကြောင်းအရာကို routes/help.js မှ parameter အဖြစ် လက်ခံသည်။
//
// ရှာဖွေမှု / ခုန်ကူးမှု (Search & Jump):
//   · စာမျက်နှာ (TOC) အတန်းများ → #ch-{key} anchor link (နှိပ်၍ ခုန်နိုင်)
//   · အခန်းခေါင်းစဉ်များကို <h1> ဖြင့် ထုတ်သည် → PDF bookmarks (outline)
//     panel တွင် အခန်းများ စာရင်းပေါ်ပြီး နှိပ်၍ တိုက်ရိုက် ခုန်နိုင်သည်
//   · နောက်ဆုံးတွင် သော့ချက်စာလုံး အညွှန်း (keyword index) စာမျက်နှာ —
//     စာလုံးတစ်လုံးချင်းစီကို နှိပ်၍ သက်ဆိုင်ရာ အခန်းသို့ ခုန်နိုင်သည်
//   · PDF viewer ၏ ကိုယ်ပိုင် ရှာဖွေရေး (Ctrl+F / ⌘F) လည်း သုံးနိုင်သည်
// ============================================================
import { htmlToPdfFile, logoDataUri, logoBoxHtml, esc } from './pdf-html.js';
import { newTempPath, safeUnlink } from './tempArtifacts.js';

function tipBoxHtml(type, text) {
  const isWarn = type === 'warn';
  const bg = isWarn ? '#fef2f2' : '#f0fdf4';
  const border = isWarn ? '#fecaca' : '#bbf7d0';
  const color = isWarn ? '#b91c1c' : '#166534';
  const icon = isWarn ? '⚠️' : '💡';
  const prefix = isWarn ? 'သတိထားရန် — ' : 'အကြံပြုချက် — ';
  return `<div style="background:${bg};border:1px solid ${border};border-radius:5pt;padding:7pt 9pt;margin:6pt 0;font-size:9.5pt;color:${color};line-height:1.5;page-break-inside:avoid;">${icon}&nbsp; ${prefix}${esc(text)}</div>`;
}

// စာလုံး စစ်ထုတ်ရန် — keyword → အခန်း(များ) အညွှန်း တည်ဆောက်သည်
function buildIndexEntries(chapters) {
  const map = new Map(); // keyword → [chapterKey...]
  for (const c of chapters) {
    for (const raw of c.keywords || []) {
      const kw = String(raw).trim().replace(/\s+/g, ' ').toLowerCase();
      if (!kw) continue;
      if (!map.has(kw)) map.set(kw, []);
      if (!map.get(kw).includes(c.key)) map.get(kw).push(c.key);
    }
  }
  const entries = [...map.entries()];
  // English (ASCII) စာလုံးများကို အက္ခရာစဉ် → မြန်မာစာလုံးများကို code point စဉ်
  const isAscii = (s) => /^[\x00-\x7F]/.test(s);
  const en = entries.filter(([k]) => isAscii(k)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const my = entries.filter(([k]) => !isAscii(k)).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return { en, my };
}

// အခန်းခေါင်းစဉ်မှ အခန်းနံပါတ် (ဥပမာ "၁၂.") ထုတ်ယူသည်
function chapterNum(c) {
  const m = /^\s*([၀-၉0-9]+)[.။]/.exec(c.title || '');
  return m ? m[1] : '';
}

/**
 * လက်စွဲ PDF ကို **disk** ပေါ်သို့ တိုက်ရိုက် တည်ဆောက်သည် (RAM ထဲ PDF buffer မစု)။
 * @returns {Promise<string>} temp PDF လမ်းကြောင်း — caller က အသုံးပြုပြီးချင်း ဖျက်ရမည်
 */
export async function buildManualPdfFile({ chapters = [], companyName, tagline, logoUrl, logoBg, logoShape, logoSize, logoPadding, user, format, landscape }) {
  const logo = await logoDataUri(logoUrl);

  const logoCoverHtml = logo
    ? `<div style="display:flex;justify-content:center;margin-bottom:8pt;">${logoBoxHtml(logo, logoBg, logoShape, 86, logoPadding)}</div>`
    : `<div style="font-size:54pt;text-align:center;margin-bottom:8pt;">🏠</div>`;

  // အကြောင်းအရာများ (TOC) — အတန်းတိုင်း clickable (အခန်းသို့ ခုန်နိုင်သည်)
  const tocHtml = chapters.map((c) =>
    `<a href="#ch-${esc(c.key)}" style="text-decoration:none;color:inherit;display:block;">
       <div style="display:flex;align-items:center;gap:8pt;padding:5pt 0;page-break-inside:avoid;">
         <div style="width:3pt;height:9pt;background:#14532d;flex:none;border-radius:1pt;"></div>
         <div style="font-size:10.5pt;color:#0f172a;">${esc(c.title)}</div>
         <div style="margin-left:auto;font-size:8.5pt;color:#94a3b8;">→</div>
       </div>
     </a>`).join('');

  const chapterHtml = chapters.map((c) => {
    const steps = (c.steps || []).map((s, i) =>
      `<div style="background:#f8fafc;border:1px solid #eef2f7;border-radius:5pt;padding:6pt 9pt;margin:0 0 5pt 22pt;font-size:9.8pt;color:#0f172a;line-height:1.55;page-break-inside:avoid;">${i + 1}.&nbsp;&nbsp;${esc(s)}</div>`).join('');
    const tips = (c.tips || []).map((t) => tipBoxHtml('tip', t)).join('');
    const warns = (c.warnings || []).map((w) => tipBoxHtml('warn', w)).join('');
    // <h1> — PDF bookmarks (outline) အတွက် heading အဖြစ် ထုတ်သည် (margin ကို သုညထားရန်)
    return `<div id="ch-${esc(c.key)}" style="page-break-before:always;border-top:10pt solid #14532d;padding-top:8pt;">
      <h1 style="margin:0;display:flex;align-items:center;gap:8pt;font-size:14pt;font-weight:bold;color:#14532d;">
        <div style="width:4pt;height:16pt;background:#14532d;flex:none;border-radius:1pt;"></div>
        <div>${esc(c.title)}</div>
      </h1>
      <div style="font-size:9.5pt;color:#64748b;margin:7pt 0 9pt;line-height:1.55;">${esc(c.intro || '')}</div>
      ${steps}
      ${tips}
      ${warns}
    </div>`;
  }).join('');

  // သော့ချက်စာလုံး အညွှန်း — keyword တစ်ခုချင်းစီမှ သက်ဆိုင်ရာ အခန်းသို့ ခုန်နိုင်သည်
  const { en, my } = buildIndexEntries(chapters);
  const keyToTitle = new Map(chapters.map((c) => [c.key, c]));
  const indexRow = ([kw, keys]) => {
    const links = keys.map((k) => {
      const c = keyToTitle.get(k);
      const num = chapterNum(c);
      return `<a href="#ch-${esc(k)}" style="text-decoration:none;color:#14532d;font-weight:bold;">ခ. ${esc(num || k)}${c ? ` ${esc(c.title.replace(/^\s*[၀-၉0-9]+[.။]\s*/, ''))}` : ''}</a>`;
    }).join(' &nbsp;·&nbsp; ');
    return `<div style="break-inside:avoid;padding:2.6pt 0;border-bottom:1px solid #f1f5f9;font-size:8.8pt;color:#0f172a;">
      <b style="color:#14532d;">${esc(kw)}</b>
      <span style="color:#cbd5e1;"> — </span>
      ${links}
    </div>`;
  };
  const indexColumns = (rows) => `<div style="column-count:2;column-gap:18pt;">${rows.map(indexRow).join('')}</div>`;
  const indexHtml = `
    <div style="page-break-before:always;padding-top:8pt;">
      <div style="display:flex;align-items:center;gap:8pt;margin-bottom:6pt;">
        <div style="width:4pt;height:16pt;background:#14532d;flex:none;border-radius:1pt;"></div>
        <div style="font-size:14pt;font-weight:bold;color:#14532d;">🔍 သော့ချက်စာလုံး အညွှန်း (Keyword Index)</div>
      </div>
      <div style="font-size:9.5pt;color:#334155;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:5pt;padding:7pt 9pt;margin:0 0 10pt;line-height:1.6;">
        စာလုံးတစ်လုံးကို နှိပ်လျှင် သက်ဆိုင်ရာ အခန်းသို့ တိုက်ရိုက် ခုန်သွားသည်။<br/>
        ထို့ပြင် — PDF viewer ၏ ရှာဖွေရေး အကွက် (<b>Ctrl+F</b> / <b>⌘F</b>) ဖြင့် မည်သည့် စာလုံးမဆို ရှာနိုင်သည်၊ ဘယ်ဘက် <b>Bookmarks</b> panel မှ အခန်းတစ်ခုချင်းစီသို့လည်း ခုန်နိုင်သည်။
      </div>
      ${en.length ? `<div style="font-size:10.5pt;font-weight:bold;color:#334155;margin:6pt 0 4pt;">A–Z</div>${indexColumns(en)}` : ''}
      ${my.length ? `<div style="font-size:10.5pt;font-weight:bold;color:#334155;margin:8pt 0 4pt;">မြန်မာ</div>${indexColumns(my)}` : ''}
    </div>`;

  const cover = `
    <div style="border-top:10pt solid #14532d;padding-top:66pt;">
      ${logoCoverHtml}
      <div style="font-size:26pt;font-weight:bold;color:#14532d;text-align:center;">${esc(companyName || 'အိမ်ခြံမြေ စနစ်')}</div>
      ${tagline ? `<div style="font-size:11pt;color:#64748b;text-align:center;margin-top:6pt;">${esc(tagline)}</div>` : ''}
      <div style="width:180pt;height:1.2pt;background:#cbd5e1;margin:20pt auto 0;"></div>
      <div style="font-size:21pt;color:#0f172a;text-align:center;margin-top:12pt;">အသုံးပြုသူ လက်စွဲ</div>
      <div style="font-size:11pt;color:#64748b;text-align:center;margin-top:8pt;">User Guide — အိမ်ခြံမြေ စီမံခန့်ခွဲမှု စနစ်</div>
      <div style="font-size:9.5pt;color:#94a3b8;text-align:center;margin-top:16pt;">ထုတ်ယူသူ: ${esc(user || '—')}   ·   ထုတ်ယူချိန်: ${new Date().toLocaleString('en-GB')}</div>
      <div style="position:absolute;bottom:0;left:0;right:0;height:10pt;background:#14532d;"></div>
    </div>`;

  const toc = `
    <div style="page-break-before:always;padding-top:8pt;">
      <div style="display:flex;align-items:center;gap:8pt;margin-bottom:10pt;">
        <div style="width:4pt;height:16pt;background:#14532d;flex:none;border-radius:1pt;"></div>
        <div style="font-size:16pt;font-weight:bold;color:#14532d;">အကြောင်းအရာများ</div>
      </div>
      <div style="font-size:9pt;color:#94a3b8;margin:-4pt 0 8pt;line-height:1.5;">အခန်းကို နှိပ်လျှင် ထိုစာမျက်နှာသို့ တိုက်ရိုက် ခုန်သွားသည်။</div>
      ${tocHtml}
    </div>`;

  const html = cover + toc + chapterHtml + indexHtml;

  const footer = `${esc(companyName || 'အိမ်ခြံမြေ စနစ်')}  ·  အသုံးပြုသူ လက်စွဲ  ·  စာမျက်နှာ <span class="pageNumber"></span> / <span class="totalPages"></span>`;
  const outPath = newTempPath('.pdf', 'manual');
  try {
    // စာမျက်နှာ အရွယ်အစား/အပြင်အဆင် — route မှ ?format=Legal&landscape=1 ဖြင့် လာသည်
    // (မပေးလျှင် pdf-html.js ၏ မူလ A4 · Portrait)
    return await htmlToPdfFile(html, { footer, outPath, pdf: { format, landscape } });
  } catch (e) {
    safeUnlink(outPath); // ကျန်ခဲ့သော တစ်စိတ်တစ်ပိုင်း ဖိုင် — မကျန်စေရ
    throw e;
  }
}
