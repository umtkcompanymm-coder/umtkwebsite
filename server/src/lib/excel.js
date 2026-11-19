import ExcelJS from 'exceljs';
import fs from 'fs';
import { newTempPath, safeUnlink } from './tempArtifacts.js';
import { runTask, cpuPoolEnabled } from './cpuPool.js';

/** xlsx ဖိုင်၏ MIME type — route တိုင်းတွင် ထပ်မရေးရ */
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ⚠️ xlsx (SheetJS npm/CDN) အစား exceljs (npm registry, maintained) သို့ ပြောင်းသည် — security scan များက
// xlsx package အဟောင်းများကို CVE (prototype pollution / ReDoS) အဖြစ် flag လုပ်သောကြောင့်။
// exceljs က cell styles ကို မူလပင် ထောက်ပံ့သောကြောင့် ယခင် xlsx-style.js (JSZip patch) မလိုတော့။

// cell တစ်ခု ဗလာဟုတ်မဟုတ် — 0 / false / '0' / 'false' များကိုလည်း ဗလာအဖြစ် သတ်မှတ်သည်
// (template တွင် formula/0 ကြိုဖြည့်ထားသော ဗလာတန်းများ error မဖြစ်စေရန်)
export function isBlankCell(v) {
  if (v === undefined || v === null || v === 0 || v === false) return true;
  if (typeof v === 'string') {
    const s = v.trim();
    return s === '' || s === '0' || s.toLowerCase() === 'false';
  }
  return false;
}

// exceljs သည် formula/richText/hyperlink များကို object ပြန်ပေးတတ်သည် — ဖတ်နိုင်သော တန်ဖိုးအဖြစ် ပြောင်းသည်
function cellToRaw(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.result !== undefined && v.result !== null) return cellToRaw(v.result); // formula cell
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text || '').join('');
    if (v.text !== undefined && v.text !== null) return v.text; // hyperlink cell
    if (v.error) return ''; // error cell (#DIV/0! …)
    return '';
  }
  return v;
}

// ---- CSV fallback (exceljs က .xlsx သာ ဖတ်နိုင်သည် — .csv အတွက် ရိုးရှင်းသော parser) ----
function parseCsv(buffer) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, ''); // BOM ဖယ်
  const rows = [];
  let row = [];
  let cell = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else inQ = false;
      } else cell += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/**
 * Sheet တစ်ခုကို header row + data rows နှစ်မျိုး ဖတ်သည် (header:1 မှ headers ရယူ၊ sheet_to_json မှ data rows)
 * header ထပ်နေလျှင် _1, _2… suffix · header မရှိသော ကော်လံများကို __colN အဖြစ် မှတ်သည်
 * (Properties + Sales Stats နှစ်နေရာစလုံး ဤ helper ကို သုံးသည်)
 * .xlsx → exceljs · .csv → CSV parser (fallback) · .xls (legacy binary) ကို မထောက်ပံ့တော့
 * @param {Buffer} buffer
 * @returns {Promise<{headerRow: string[], rows: Object[]}>}
 */
export async function readSheetDirect(buffer) {
  let aoa = [];
  if (buffer && buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
    // xlsx (zip) — exceljs ဖြင့် ဖတ်သည်
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    if (ws) {
      const colCount = Math.max(ws.columnCount || 0, 1);
      ws.eachRow({ includeEmpty: false }, (row) => {
        const cells = [];
        for (let j = 1; j <= colCount; j++) cells.push(cellToRaw(row.getCell(j).value));
        aoa.push({ cells, num: row.number });
      });
    }
  } else {
    // csv / အခြား text — CSV parser
    const parsed = parseCsv(buffer || Buffer.alloc(0));
    aoa = parsed.map((cells, i) => ({ cells, num: i + 1 }));
  }
  const headerRow = aoa[0]?.cells || [];
  const seen = {};
  const keys = headerRow.map((h, j) => {
    const base = String(h ?? '').trim();
    if (!base) return `__col${j}`; // ဗလာ header → ထူးခြားသော အမည်
    const n = (seen[base] = (seen[base] || 0) + 1);
    return n === 1 ? base : `${base}_${n - 1}`;
  });
  const realKeys = keys.filter((k) => !k.startsWith('__col'));
  const rows = [];
  for (let i = 1; i < aoa.length; i++) {
    const { cells, num } = aoa[i];
    const obj = {};
    keys.forEach((k, j) => {
      obj[k] = cells[j] === undefined || cells[j] === null ? '' : cells[j];
    });
    // (၁) ဗလာတန်း နှင့် (၂) header မရှိသော ကော်လံ၌သာ အကြောင်းအရာရှိသော တန်း — ကျော်သည်
    // (header မရှိသော ကော်လံမှ ဒေတာကို import မလုပ်နိုင်သောကြောင့် ဗလာတန်းအဖြစ် သတ်မှတ်သည်)
    const realHasData = realKeys.some((k) => !isBlankCell(obj[k]));
    if (!realHasData) continue;
    Object.defineProperty(obj, '__excelRow', { value: num ?? i + 1, enumerable: false }); // header/preview မှာ မပေါ်စေရန်
    rows.push(obj);
  }
  return { headerRow, rows };
}

/**
 * Workbook ကို တည်ဆောက်သည် (buffer ရေ stream ရေ တူညီသော စာ — ဤတစ်နေရာတည်း)။
 * header row (row 1) ကို bold + အစိမ်းနောက်ခံ + အလယ်တည့် အကုန်လုပ်ပေးသည် (xlsx-style.js နေရာတွင်)။
 * @param {Array<{name: string, rows: Array<Object|Array>, colWidths?: number[], rowHeights?: number[], wrapText?: boolean}>} sheets
 */
function buildWorkbook({ sheets }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'RE App';
  for (const s of sheets) {
    const ws = wb.addWorksheet(String(s.name || 'Sheet1').slice(0, 31)); // Excel sheet name max 31 chars
    const rows = Array.isArray(s.rows) ? s.rows : [];
    const isObjectRows = rows.length > 0 && typeof rows[0] === 'object' && !Array.isArray(rows[0]);
    if (isObjectRows) {
      const keys = Object.keys(rows[0]);
      ws.columns = keys.map((k, i) => ({ header: k, key: k, width: s.colWidths ? s.colWidths[i] : undefined }));
      for (const r of rows) {
        ws.addRow(keys.map((k) => (r[k] === undefined || r[k] === null ? '' : r[k])));
      }
    } else {
      if (s.colWidths) ws.columns = s.colWidths.map((w) => ({ width: w }));
      for (const r of rows) ws.addRow((Array.isArray(r) ? r : []).map((c) => (c === undefined || c === null ? '' : c)));
    }
    // ရှည်လျားသော စာသား (ဥပမာ ကြော်ငြာမှတ်တမ်း) — wrapText + row heights
    if (s.wrapText) {
      ws.eachRow({ includeEmpty: false }, (row) => {
        row.eachCell((cell) => { cell.alignment = { wrapText: true, vertical: 'top' }; });
      });
    }
    if (s.rowHeights) {
      s.rowHeights.forEach((h, i) => {
        const row = ws.getRow(i + 1);
        if (row) row.height = h;
      });
    }
    // header row style
    if (s.styleHeader !== false && ws.rowCount > 0) {
      const h = ws.getRow(1);
      h.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
      h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14532D' } };
      h.alignment = { horizontal: 'center', vertical: 'middle' };
      h.height = s.rowHeights ? (s.rowHeights[0] || 22) : 22;
    }
  }
  return wb;
}

/**
 * Excel (xlsx) buffer ထုတ်လုပ်သည် — ဇယားများစွာ (sheets) ထည့်နိုင်သည်။
 * ⚠️ ဖိုင်တစ်ခုလုံးကို RAM ထဲ ထားသဖြင့် **template/အသေးစားဖိုင်များတွင်သာ** သုံးပါ။
 * export (ဒေတာ အမြောက်အမြား) များအတွက် `xlsxFile()` ကို သုံးပါ။
 * @returns {Promise<Buffer>}
 */
/**
 * Excel ကို **disk** ပေါ်သို့ တိုက်ရိုက် ရေးပြီး temp လမ်းကြောင်း ပြန်သည် —
 * serialized xlsx buffer ကို RAM ထဲ မစုပါ။
 * caller က `streamFileAndDelete(res, path, ...)` ဖြင့် ပို့ပြီး ဖျက်ရမည်။
 * @returns {Promise<string>} temp xlsx လမ်းကြောင်း
 */
export async function xlsxFileDirect({ sheets }) {
  const outPath = newTempPath('.xlsx', 'report');
  // mode 0600 — company/client အချက်အလက် ပါနိုင်သဖြင့် အခြားသူ မဖတ်နိုင်ရ
  const ws = fs.createWriteStream(outPath, { mode: 0o600 });
  try {
    await buildWorkbook({ sheets }).xlsx.write(ws);
    // ⚠️ exceljs ၏ write(stream) သည် stream ကို **ကိုယ်တိုင် end() မလုပ်ပါ** — flush ပြီးသည့်
    // အထိလည်း မစောင့်ပါ။ ထို့ကြောင့် ကိုယ်တိုင် end() လုပ်ပြီး 'finish' ကို စောင့်ရသည်။
    // မစောင့်လျှင် caller က ဖိုင်ကို ချက်ချင်း stat() လုပ်ချိန် size = 0 ဖြစ်နေနိုင်ပြီး
    // Content-Length မှား၍ download တစ်ပိုင်းတစ်ပြက် ဖြစ်သည် (test/export-temp-files.test.js က ဖမ်းခဲ့သည်)။
    await new Promise((resolve, reject) => {
      ws.once('finish', resolve);
      ws.once('error', reject);
      ws.end();
    });
    return outPath;
  } catch (e) {
    ws.destroy();
    safeUnlink(outPath); // ကျန်ခဲ့သော တစ်စိတ်တစ်ပိုင်း ဖိုင် — မကျန်စေရ
    throw e;
  }
}

// ============================================================
//  ⚙️ Public API — CPU-bound အလုပ်များကို worker thread သို့ ပို့သည်
// ------------------------------------------------------------
//  ExcelJS သည် row ၁၀,ဝဝဝ+ ကို JS ဖြင့် serialize လုပ်သဖြင့် event loop ကို
//  စက္ကန့်ပိုင်း ရပ်စေသည် (ထို အချိန်အတွင်း API တစ်ခုလုံး စောင့်နေရသည်)။
//  ထို့ကြောင့် xlsx တည်ဆောက်ခြင်း/ဖတ်ခြင်းကို worker သို့ ပို့သည် —
//  worker မ ရနိုင်လျှင် (dev · CPU_POOL=0) ယခင် အတိုင်း inline ဆက် လုပ်သည်။
// ============================================================

/**
 * Excel (xlsx) buffer ထုတ်လုပ်သည် — **တိုက်ရိုက်** (worker ထဲတွင် ဤဟာကို ပြေးသည်)
 * @returns {Promise<Buffer>}
 */
export const xlsxBufferDirect = async ({ sheets }) => {
  const buf = await buildWorkbook({ sheets }).xlsx.writeBuffer();
  return Buffer.from(buf);
};

/** Excel buffer ထုတ်လုပ်သည် (worker pool မှတဆင့် — loop မ ရပ်) — @see xlsxBufferDirect */
export async function xlsxBuffer(opts) {
  if (!cpuPoolEnabled()) return xlsxBufferDirect(opts);
  return runTask('xlsx.buffer', { sheets: opts.sheets });
}

/** disk သို့ xlsx ရေးသည် (worker pool မှတဆင့်) */
export async function xlsxFile(opts) {
  if (!cpuPoolEnabled()) return xlsxFileDirect(opts);
  return runTask('xlsx.file', { sheets: opts.sheets });
}

/** xlsx/csv ဖတ်သည် (worker pool မှတဆင့် — upload parse က loop မ ရပ်) */
export async function readSheet(buffer) {
  if (!cpuPoolEnabled()) return readSheetDirect(buffer);
  return runTask('xlsx.read', { buffer });
}
