// ============================================================
// 📄 PDF စာမျက်နှာ အရွယ်အစား / အပြင်အဆင် — စစ်ဆေးချက်
// ------------------------------------------------------------
//  ရည်ရွယ်ချက် — PDF ထုတ်သည့် နေရာ တိုင်းတွင် `?format=Legal&landscape=1`
//  (download) / body `{format, landscape}` (email) ဖြင့် ရွေးနိုင်ရန် ထည့်ထားသည်။
//  ဤ test က ① ခွင့်ပြုထားသော တန်ဖိုး ဖတ်ပုံ (မမှန်လျှင် မူလသို့ ကျ) နှင့်
//  ② Chromium ရှိလျှင် တကယ့် PDF ၏ MediaBox (အကျယ်/အမြင့်) ကို တိုက်စစ်သည်။
//  ⚠️ Chromium မရှိသော စက်တွင် ② ကို **skip** လုပ်သည် (ကျသည်ဟု မမှတ်ရ) —
//     export-temp-files.test.js နှင့် တူညီသော စာသားဖြင့်သာ။
// ============================================================
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PDF_FORMATS, pdfPageOptions } from '../src/lib/pdf.js';
// 🧩 R9 — `routes/properties.js` ကို `routes/properties/*.js` ခွဲထားသဖြင့် shim + ဖိုဒါ စာသား ပေါင်းစစ်သည်
import { readRouteSource } from './routeSource.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const PDF_ENGINE_MISSING = /browser ဖွင့်၍မရ|Could not find|Failed to launch|puppeteer launch failed/i;

const made = [];
after(async () => {
  try {
    const m = await import('../src/lib/pdf-html.js');
    await m.closeSharedBrowser(); // Chromium child process ကို ပိတ်ရမည် (မပိတ်လျှင် process မထွက်နိုင်)
  } catch { /* browser မဖွင့်ခဲ့လျှင် */ }
  for (const p of made) { try { fs.rmSync(p, { force: true }); } catch { /* best-effort */ } }
});

/** PDF ထဲမှ ပထမဆုံး MediaBox — [width, height] (pt) */
function firstMediaBox(buf) {
  const text = buf.toString('latin1');
  const m = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(text);
  if (!m) return null;
  return [Number(m[3]) - Number(m[1]), Number(m[4]) - Number(m[2])];
}

describe('pdfPageOptions — query/body မှ ဖတ်ခြင်း', () => {
  it('ခွင့်ပြုထားသော အရွယ်အစား (case မခွဲ) ကို လက်ခံသည်', () => {
    assert.deepEqual(pdfPageOptions({ format: 'Legal' }), { format: 'Legal' });
    assert.deepEqual(pdfPageOptions({ format: 'legal' }), { format: 'Legal' });
    assert.deepEqual(pdfPageOptions({ page_size: 'A3' }), { format: 'A3' });
    assert.deepEqual(pdfPageOptions({ pageSize: 'letter' }), { format: 'Letter' });
  });

  it('landscape / orientation တန်ဖိုး အမျိုးမျိုးကို ဖတ်သည်', () => {
    for (const v of ['1', 'true', 'yes', 'on', 'landscape', 'Landscape']) {
      assert.deepEqual(pdfPageOptions({ landscape: v }), { landscape: true }, `landscape=${v}`);
    }
    assert.deepEqual(pdfPageOptions({ orientation: 'landscape' }), { landscape: true });
    for (const v of ['0', 'false', '', 'portrait']) {
      assert.deepEqual(pdfPageOptions({ landscape: v }), {}, `landscape=${v}`);
    }
  });

  it('မမှန်ကန်သော တန်ဖိုးသည် မူလ (A4 · Portrait) သို့ ပြန်ကျသည်', () => {
    assert.deepEqual(pdfPageOptions({ format: 'B7' }), {});
    assert.deepEqual(pdfPageOptions({ format: '../../etc/passwd' }), {});
    assert.deepEqual(pdfPageOptions({}), {});
    assert.deepEqual(pdfPageOptions(), {});
    assert.ok(PDF_FORMATS.includes('A4') && PDF_FORMATS.includes('Legal'));
  });
});

describe('PDF ထုတ်လုပ်မှု — တကယ့် စာမျက်နှာ အရွယ်အစား', () => {
  it('A4 portrait / A4 landscape / Legal portrait / Legal landscape ကို မှန်ကန်စွာ ထုတ်သည်', async () => {
    const { buildPdfFile } = await import('../src/lib/pdf.js');
    const base = {
      companyName: 'Test',
      title: 'Page size test',
      columns: [{ header: 'A', key: 'a', width: 50 }, { header: 'B', key: 'b', width: 50 }],
      rows: [{ a: 'x', b: 'y' }],
    };

    // A4 = 595.28 × 841.89 pt (portrait) · Legal = 612 × 1008 pt
    const cases = [
      { opts: { format: 'A4' }, expect: [595.28, 841.89] },
      { opts: { format: 'A4', landscape: true }, expect: [841.89, 595.28] },
      { opts: { format: 'Legal' }, expect: [612, 1008] },
      { opts: { format: 'Legal', landscape: true }, expect: [1008, 612] },
    ];

    for (const c of cases) {
      let out;
      try {
        out = await buildPdfFile({ ...base, ...c.opts });
      } catch (e) {
        if (PDF_ENGINE_MISSING.test(e.message)) return; // Chromium မရှိ — skip (ကျ မဟုတ်)
        throw e;
      }
      made.push(out);
      const box = firstMediaBox(fs.readFileSync(out));
      assert.ok(box, `MediaBox မတွေ့ပါ (${JSON.stringify(c.opts)})`);
      const [w, h] = box;
      assert.ok(Math.abs(w - c.expect[0]) < 2, `${JSON.stringify(c.opts)}: width ${w} ≠ ${c.expect[0]}`);
      assert.ok(Math.abs(h - c.expect[1]) < 2, `${JSON.stringify(c.opts)}: height ${h} ≠ ${c.expect[1]}`);
    }
  });
});

// route များက `pdfPageOptions(src)` ကို ခေါ်ကြောင်း (တစ်နေရာ လွတ်ကျလျှင် ဖမ်းရန်)
describe('PDF route အားလုံး စာမျက်နှာ ဆက်တင်ကို ဖတ်သည်', () => {
  // 🧩 `properties` သည် ဖိုဒါ (shim + properties/*) — ကျန်သည် ဖိုင် တစ်ခုတည်း
  const files = ['properties', 'reports', 'clients', 'agents', 'ads', 'help'];
  it('route တိုင်းတွင် pdfPageOptions ခေါ်ထားသည်', () => {
    for (const f of files) {
      const src = readRouteSource(f);
      assert.match(src, /pdfPageOptions\(/, `${f} တွင် pdfPageOptions() မခေါ်ရသေးပါ`);
    }
  });
});
