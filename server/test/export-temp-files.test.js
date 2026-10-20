// ============================================================
// 🗂️ Export → disk (RAM ပေါ်တွင် ဒေတာ မစုရ) — စစ်ဆေးချက်
//
//  ရည်ရွယ်ချက် (2026-10-14 — production OOM ဖြစ်ပြီးနောက်):
//   ① PDF/report (xlsx) ကို **disk** ပေါ်သို့ stream ရေးသည် — buffer အဖြစ် မစုပါ
//   ② client/email သို့ ပို့ပြီးချင်း **ဖျက်သည်** (ကျသည်ပါစေ)
//   ③ crash/restart ကြောင့် ကွက်ကျန်ခဲ့သော staging ဖိုဒါများကို sweeper က ရှင်းသည်
//      (uploads/ · DB ကို လုံးဝ မထိ)
//
//  ⚠️ PDF စစ်ဆေးချက်သည် Chromium (Puppeteer) လိုသည်။ Server ပေါ်တွင် မရှိလျှင်
//     **ကျသည်ဟု အမှား မမှတ်စေရ** — သို့သော် အခြား error တစ်ခုခုဆိုလျှင် ကျရမည်
//     (အောက်တွင် `PDF_ENGINE_MISSING` ဖြင့်သာ skip ဖြစ်သည် — အခြား အခြေအနေတွင် မဟုတ်)။
// ============================================================
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Writable } from 'stream';
import { xlsxFile, XLSX_MIME, readSheet } from '../src/lib/excel.js';
import { TEMP_ROOT, streamFileAndDelete } from '../src/lib/tempArtifacts.js';
import { IMPORT_TMP_ROOT, SESSION_TTL_MS, sweepOrphanedSessions } from '../src/lib/importSessions.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const ROUTES = path.join(SRC, 'routes');

// Chromium/Chrome မရှိသော စက်တွင် PDF စမ်းသပ်မှု skip ဖြစ်စေရန် — **ဤစာသားအတိအကျ** သာ
// (pdf-html.js ၏ launchOnce() က browser ဖွင့်၍မရလျှင် ဤစာသားဖြင့် throw သည်)
const PDF_ENGINE_MISSING = /browser ဖွင့်၍မရ|Could not find|Failed to launch|puppeteer launch failed/i;

const made = [];
const track = (p) => { made.push(p); return p; };
after(async () => {
  // ⚠️ Chromium child process ကို ပိတ်ရမည် — မပိတ်လျှင် ဤ test process က event loop အလွတ် မဖြစ်ဘဲ
  // suite တစ်ခုလုံး တွယ်နေမည် (`npm test` သည် file တစ်ခုချင်း child process ဖြင့် run သည်)
  try {
    const m = await import('../src/lib/pdf-html.js');
    await m.closeSharedBrowser();
  } catch { /* browser မဖွင့်ခဲ့လျှင် / module မရှိ — မပေါက်စေရ */ }
  for (const p of made) { try { fs.rmSync(p, { force: true, recursive: true }); } catch { /* best-effort */ } }
});

/** response တု — header + chunks ကို မှတ်သည် */
function mkRes() {
  const chunks = [];
  const headers = {};
  const res = new Writable({ write(c, e, cb) { chunks.push(c); cb(); } });
  res.setHeader = (k, v) => { headers[k] = v; };
  return { res, chunks, headers, body: () => Buffer.concat(chunks) };
}

// ============================================================
//  ① Excel export — disk ပေါ် ရေးပြီး ပို့ပြီးချင်း ဖျက်
// ============================================================
describe('export → disk — Excel (xlsxFile)', () => {
  it('xlsxFile သည် TEMP_ROOT ထဲ ဖိုင် တကယ် ရေးပြီး ဖတ်နိုင်သော xlsx ဖြစ်သည် (buffer မပြန်ပါ)', async () => {
    const out = await xlsxFile({ sheets: [{ name: 'Clients', rows: [{ name: 'ကိုအောင်', phone: '09' }] }] });
    track(out);

    assert.equal(typeof out, 'string', 'xlsxFile သည် လမ်းကြောင်း (string) ပြန်ရမည် — buffer မဟုတ်');
    assert.ok(out.startsWith(TEMP_ROOT), `temp သည် TEMP_ROOT ထဲ ဖြစ်ရမည်: ${out}`);
    assert.ok(fs.statSync(out).size > 0);
    assert.deepEqual([...fs.readFileSync(out).subarray(0, 2)], [0x50, 0x4b], 'xlsx = PK zip magic');

    // တကယ် ဖတ်နိုင်သည် — readSheet သည် { headerRow, rows } ပြန်သည် (rows တွင် header မပါ)
    const { headerRow, rows } = await readSheet(fs.readFileSync(out));
    assert.deepEqual(headerRow, ['name', 'phone']);
    assert.equal(rows.length, 1, 'ဒေတာ ၁ တန်း');
    assert.equal(rows[0].name, 'ကိုအောင်', 'မြန်မာစာ မပျက်ရ');
    assert.equal(rows[0].phone, '09');
  });

  it('route ပုံစံ — streamFileAndDelete ဖြင့် ပို့ပြီးချင်း ဖိုင် ဖျက်ခံသည် (Content-Length တိကျ)', async () => {
    const p = track(await xlsxFile({ sheets: [{ name: 'S', rows: [{ a: 1 }, { a: 2 }] }] }));
    const size = fs.statSync(p).size;

    const { res, headers, body } = mkRes();
    await streamFileAndDelete(res, p, { filename: 'clients.xlsx', contentType: XLSX_MIME });

    assert.equal(body().length, size, 'bytes အားလုံး ရောက်ရမည်');
    assert.equal(headers['Content-Length'], String(size));
    assert.equal(headers['Content-Type'], XLSX_MIME);
    assert.ok(headers['Content-Disposition'].includes('clients.xlsx'));
    assert.equal(fs.existsSync(p), false, 'ပို့ပြီးချင်း ဖျက်ရမည်');
  });
});

// ============================================================
//  ② PDF export — disk သို့ stream (RAM ထဲ PDF တစ်ခုလုံး မစု)
// ============================================================
describe('export → disk — PDF (stream)', () => {
  it('buildPdfFile သည် PDF ကို disk ပေါ် အပြည့်အစုံ ရေးသည် (truncate မဖြစ် · %PDF- … %%EOF)', async (t) => {
    const { buildPdfFile } = await import('../src/lib/pdf.js');
    let pdfPath;
    try {
      pdfPath = await buildPdfFile({
        title: 'စမ်းသပ် အစီရင်ခံစာ',
        columns: [{ header: 'အမည်', width: 120, key: 'name' }, { header: 'ဖုန်း', width: 80, key: 'phone' }],
        rows: Array.from({ length: 40 }, (_, i) => ({ name: `အမည် ${i + 1}`, phone: `09-${i}` })),
      });
    } catch (e) {
      if (PDF_ENGINE_MISSING.test(e.message)) return t.skip(`PDF engine မရှိ — ${e.message.slice(0, 120)}`);
      throw e;
    }
    track(pdfPath);

    const st = fs.statSync(pdfPath);
    assert.ok(pdfPath.startsWith(TEMP_ROOT), `temp သည် TEMP_ROOT ထဲ ဖြစ်ရမည်: ${pdfPath}`);
    assert.ok(st.size > 1000, `PDF ကြီးလွန်း/သေးလွန်း: ${st.size}`);
    assert.equal(fs.readFileSync(pdfPath).subarray(0, 5).toString(), '%PDF-', 'PDF magic');
    // 🔎 အရေးကြီး — stream ဖြင့် ရေးသဖြင့် ဖိုင် မပြတ်ရ (အဆုံး %%EOF ပါရမည)
    assert.match(fs.readFileSync(pdfPath).subarray(-64).toString('latin1'), /%%EOF/, 'PDF အဆုံး marker — ဖိုင် အပြည့်အစုံ ရေးခဲ့သည်');

    // လမ်းကြောင်း တစ်ခုတည်း — buffer ပြန်သည့် path မဟုတ်
    assert.equal(typeof pdfPath, 'string');
  });

  it('route ပုံစံ — PDF ကို disk မှ stream ပို့ပြီး ဖျက်သည်', async (t) => {
    const { buildPdfFile } = await import('../src/lib/pdf.js');
    let pdfPath;
    try {
      pdfPath = await buildPdfFile({
        title: 'T',
        columns: [{ header: 'a', width: 100, key: 'a' }],
        rows: [{ a: 'x' }],
      });
    } catch (e) {
      if (PDF_ENGINE_MISSING.test(e.message)) return t.skip(`PDF engine မရှိ — ${e.message.slice(0, 120)}`);
      throw e;
    }
    track(pdfPath);
    const size = fs.statSync(pdfPath).size;

    const { res, headers, body } = mkRes();
    await streamFileAndDelete(res, pdfPath, { filename: 'report.pdf', contentType: 'application/pdf' });

    assert.equal(body().length, size);
    assert.equal(headers['Content-Type'], 'application/pdf');
    assert.equal(fs.existsSync(pdfPath), false);
  });
});

// ============================================================
//  ③ Crash/restart ကြောင့် ကွက်ကျန်ခဲ့သော import staging ဖိုဒါများ
// ============================================================
describe('import staging — orphan sweep', () => {
  it('TTL ၏ ၂ ဆ ထက် ဟောင်းသော session ဖိုဒါကို ဖျက် · အသစ်ကို မထိ · အပြင်ဘက် လုံးဝ မထိ', async () => {
    fs.mkdirSync(IMPORT_TMP_ROOT, { recursive: true });
    const oldDir = track(fs.mkdtempSync(path.join(IMPORT_TMP_ROOT, 'session-old-')));
    const freshDir = track(fs.mkdtempSync(path.join(IMPORT_TMP_ROOT, 'session-fresh-')));
    fs.writeFileSync(path.join(oldDir, 'part-0'), 'chunk');
    fs.writeFileSync(path.join(freshDir, 'part-0'), 'chunk');

    // အဟောင်း — TTL (၃၀ မိနစ်) ၏ ၂ ဆ + ၁ နာရီ ထက် ဟောင်းသည်
    const past = new Date(Date.now() - (SESSION_TTL_MS * 2 + 60 * 60 * 1000));
    fs.utimesSync(path.join(oldDir, 'part-0'), past, past);
    fs.utimesSync(oldDir, past, past);

    const { removed, root } = await sweepOrphanedSessions();

    assert.equal(root, IMPORT_TMP_ROOT, 'sweep သည် သတ်မှတ် root တစ်ခုတည်းကိုသာ ထိရမည်');
    assert.equal(fs.existsSync(oldDir), false, 'ကွက်ကျန်ခဲ့သော session ဖိုဒါ ဖျက်ခံရမည်');
    assert.ok(fs.existsSync(freshDir), 'အသက်ရှင်နေသော session ဖိုဒါ မထိရ');
    assert.ok(removed >= 1);
  });
});

// ============================================================
//  ④ Static guard — "RAM ပေါ်တွင် ဒေတာ မစုရ" မူ ပြန်မချိုးစေရ
//     (ကုဒ် ပြန်ပြင်၍ PDF/report ကို buffer ဖြင့် ပို့ပြန်လျှင် ဤစစ်ဆေးချက် ကျမည်)
// ============================================================
describe('RAM guard — export သည် buffer ဖြင့် ပြန်မပို့ရ (static)', () => {
  const routeFiles = fs.readdirSync(ROUTES).filter((f) => f.endsWith('.js'));
  const read = (f) => fs.readFileSync(path.join(ROUTES, f), 'utf8');

  it('guard ကိုယ်တိုင် အလုပ်လုပ်နေသည် (ဖိုင် ရှာမတွေ့လျှင် အလွတ် pass မဖြစ်စေရ)', () => {
    assert.ok(routeFiles.length >= 25, `route ဖိုင် ရှာမတွေ့သလောက် (${routeFiles.length})`);
  });

  it('PDF response သည် buffer မဟုတ် — `application/pdf` ကို res.send(buf) ဖြင့် ပို့ခြင်း မရှိရ', () => {
    const bad = routeFiles.filter((f) => /Content-Type',\s*'application\/pdf'[\s\S]{0,400}?res\.send\(buf\)/.test(read(f)));
    assert.deepEqual(bad, [], `PDF ကို RAM ထဲ buffer မှ ပို့နေသည် — streamFileAndDelete() သုံးပါ: ${bad.join(', ')}`);
  });

  it('email attachment သည် buffer မဟုတ်ဘဲ path ဖြင့် ပို့သည် (nodemailer က disk မှ ဖတ်သည်)', () => {
    const bad = routeFiles.filter((f) => /attachments:\s*\[\{[^}]*content:\s*buf/.test(read(f)));
    assert.deepEqual(bad, [], `attachment ကို buffer အဖြစ် ထည့်နေသည် — { path } သုံးပါ: ${bad.join(', ')}`);
  });

  it('PDF builder များသည် disk path ပြန်သည် — buffer builder ကို route များမှ မခေါ်ရ', () => {
    const bad = routeFiles.filter((f) => /\b(buildPdf|buildBrandedPdf|buildManualPdf)\s*\(/.test(read(f)));
    assert.deepEqual(bad, [], `buffer builder ကို route မှ ခေါ်နေသည် — *File variant သုံးပါ: ${bad.join(', ')}`);
  });
});
