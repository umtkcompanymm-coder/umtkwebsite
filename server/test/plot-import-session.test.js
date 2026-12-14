// ============================================================
//  📡 /api/plots/import/session — ပြန်စနိုင်သည့် (resumable) QGIS တင်သွင်းမှု
//
//  စစ်သည့် အချက်များ —
//   · session ဖွင့် → အပိုင်းလိုက် တင် → resume (တင်ပြီးသား အပိုင်းများ မှတ်ထားသည်)
//   · commit (dry=1) = အကြိုပြ သာ · session ကျန် · commit (တကယ်) = DB ထဲ သွင်း · session ဖျက်
//   · ⭐ အကြိုပြ ပြီးနောက် တကယ် သွင်းချိန် **ဖိုင် ပြန်မတင်** — ဆာဗာပေါ်က အပိုင်းများကိုသာ စု
//   · အမှား ကန့်သတ်ချက်များ — အပိုင်း အရွယ်အစား မကိုက် · အပိုင်း မပြည့် · session မရှိ (410)
//   · ခွင့်ပြုချက် — properties.import မရှိသူ (staff) → 403
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ZipWriter, BlobWriter, TextReader } from '@zip.js/zip.js/index-native.js';
import { setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request } from './helpers.js';
import * as sessMain from '../src/lib/importSessions.js';
// 🔀 production တွင် instance ၂ ခု (3001 · 3002) တပြိုင်နက် တက်သည် — module တစ်ခုစီ = process တစ်ခုစီ
// ကဲ့သို့ သီးခြား Map ရှိရန် query ဖြင့် ဒုတိယ မိတ္တူ ဖွင့်သည် (ESM က URL အလိုက် cache လုပ်သည်)
const sessOther = await import('../src/lib/importSessions.js?instance=2');

const PLOT_GEOJSON = {
  type: 'FeatureCollection',
  name: 'DagonSeikkangrid_1',
  features: [{
    type: 'Feature',
    properties: { Plot_No: 773 },
    geometry: { type: 'Polygon', coordinates: [[[96.253913, 16.839554], [96.254096, 16.839554], [96.254096, 16.839805], [96.253913, 16.839805], [96.253913, 16.839554]]] },
  }],
};
const WARD_GEOJSON = {
  type: 'FeatureCollection',
  name: 'Wards_2',
  features: [{
    type: 'Feature',
    properties: { Ward: '59 Ward' },
    geometry: { type: 'Polygon', coordinates: [[[96.2520, 16.8350], [96.2563, 16.8350], [96.2563, 16.8402], [96.2520, 16.8402], [96.2520, 16.8350]]] },
  }],
};
const STYLE_PLOT = `var style_X = {"Polygon": [new ol.style.Style({
  stroke: new ol.style.Stroke({color: 'rgba(27,197,27,1.0)', width: 0.988}),
  fill: new ol.style.Fill({color: 'rgba(15,225,0,0.807843137254902)'})
})]};
var labelFont = "13.0px \\'Open Sans\\', sans-serif";`;
const STYLE_WARD = `var style_W = {"Polygon": [new ol.style.Style({
  stroke: new ol.style.Stroke({color: 'rgba(25,25,183,1.0)', width: 0.988}),
  fill: new ol.style.Fill({color: 'rgba(27,155,255,0.6666666666666667)'})
})]};
var labelFont = "130.0px \\'Cambria\\', sans-serif";`;
const LAYERS_JS = `var lyr_DagonSeikkangrid_1 = new ol.layer.Vector({ source: new ol.source.Vector(), style: style_X, visible: true, maxResolution: 1.4 });
lyr_DagonSeikkangrid_1.set('fieldLabels', {'Plot_No': 'no label'});
var lyr_Wards_2 = new ol.layer.Vector({ source: new ol.source.Vector(), style: style_W, visible: true, minResolution: 1.4 });
lyr_Wards_2.set('fieldLabels', {'Ward': 'Ward'});`;
const varJs = (name, gj) => `var json_${name} = ${JSON.stringify(gj)};`;

/** QGIS export zip (အပိုင်း ဖြတ်စမ်းရန် bytes အဖြစ်) */
async function qgisZip() {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  await writer.add('export/layers/layers.js', new TextReader(LAYERS_JS));
  await writer.add('export/layers/DagonSeikkangrid_1.js', new TextReader(varJs('DagonSeikkangrid_1', PLOT_GEOJSON)));
  await writer.add('export/styles/DagonSeikkangrid_1_style.js', new TextReader(STYLE_PLOT));
  await writer.add('export/layers/Wards_2.js', new TextReader(varJs('Wards_2', WARD_GEOJSON)));
  await writer.add('export/styles/Wards_2_style.js', new TextReader(STYLE_WARD));
  const blob = await writer.close();
  return Buffer.from(await blob.arrayBuffer());
}

/** zip bytes → manifest (အပိုင်း ၃ ခု) — client ၏ buildManifest ကဲ့သို့ */
function manifestFor(buf, count = 3) {
  const size = Math.ceil(buf.length / count);
  const parts = [];
  for (let i = 0; i < count; i++) {
    const slice = buf.subarray(i * size, Math.min(buf.length, (i + 1) * size));
    if (slice.length) parts.push({ name: `qgis.zip #${i + 1}/${count}`, size: slice.length });
  }
  return { kind: 'zip', name: 'qgis.zip', hash: `qgis.zip:${buf.length}`, parts };
}

const partForm = (slice, name = 'chunk.bin') => {
  const form = new FormData();
  form.append('chunk', new Blob([slice]), name);
  return form;
};

let port, admin, adminCsrf, staff, staffCsrf;
let buf, manifest;

describe('📡 /api/plots/import/session — ပြန်စနိုင်သည့် တင်သွင်းမှု', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const [a, s] = await Promise.all([
      login(port, 'admin', 'admin123'),
      login(port, 'staff', 'staff123'),
    ]);
    admin = a.cookie; adminCsrf = a.csrf;
    staff = s.cookie; staffCsrf = s.csrf;
    buf = await qgisZip();
    manifest = manifestFor(buf, 3);
  });
  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('staff (properties.import မရှိ) → session ဖွင့်ခြင်း 403', async () => {
    const r = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, body: manifest,
    });
    assert.equal(r.status, 403);
  });

  it('session ဖွင့် → manifest အတိုင်း အပိုင်း စာရင်း (received အားလုံး false)', async () => {
    const r = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: manifest,
    });
    assert.equal(r.status, 200);
    assert.ok(r.body.session.id);
    assert.equal(r.body.session.partCount, manifest.parts.length);
    assert.deepEqual(r.body.session.received, []);
    assert.equal(r.body.session.complete, false);
    assert.equal(r.body.session.totalBytes, buf.length);
    assert.ok(r.body.session.ttlMs > 60_000); // သက်တမ်း ရှိသည် (resume ရနိုင်ရန်)
  });

  it('⭐ resume — အပိုင်း 1,3 တင် · အပိုင်း 2 ချန် → status က ကျန်သည့် အပိုင်းကို ပြသည်', async () => {
    const open = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: manifest,
    });
    const id = open.body.session.id;
    const size = manifest.parts[0].size;
    // ကွန်နက် ပြတ်သည့် ပုံစံ — အပိုင်း 1 နှင့် 3 သာ ရောက်
    for (const i of [0, 2]) {
      const slice = buf.subarray(i * size, Math.min(buf.length, (i + 1) * size));
      const up = await request(port, `/api/plots/import/session/${id}/part/${i}`, {
        method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: partForm(slice),
      });
      assert.equal(up.status, 200, up.body?.error);
    }
    // ⚠️ အပိုင်း မပြည့်သေး — commit ငြင်းရမည် (တန်ဖိုးမရှိတဲ့ parse မလုပ်ရ)
    const early = await request(port, `/api/plots/import/session/${id}/commit`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { dry: '1' },
    });
    assert.equal(early.status, 409);
    assert.match(early.body.error, /မတင်ရသေးပါ/);

    // အင်တာနက် ပြန်လာ — client က status ဖတ်၍ ကျန်သည့် အပိုင်းသာ တင်
    const st = await request(port, `/api/plots/import/session/${id}`, { cookie: admin });
    assert.equal(st.status, 200);
    assert.deepEqual(st.body.session.received.sort(), [0, 2]);
    assert.equal(st.body.session.complete, false);
    const missing = [0, 1, 2].filter((i) => !st.body.session.received.includes(i));
    assert.deepEqual(missing, [1]);

    const slice = buf.subarray(size, Math.min(buf.length, 2 * size));
    const done = await request(port, `/api/plots/import/session/${id}/part/${missing[0]}`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: partForm(slice),
    });
    assert.equal(done.status, 200);
    assert.equal(done.body.session.complete, true);

    // အပိုင်း အားလုံး ရောက်ပြီ — commit (dry=1) = အကြိုပြ (DB မထိ)
    const preview = await request(port, `/api/plots/import/session/${id}/commit`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { dry: '1', styleFrom: 'qgis' },
    });
    assert.equal(preview.status, 200, preview.body?.error);
    assert.equal(preview.body.preview, true);
    assert.equal(preview.body.plots, 1);
    assert.equal(preview.body.sets.length, 2);
    const plot = preview.body.sets.find((s) => s.kind === 'plot');
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(plot.minZoom, 17);

    // ⭐ အကြိုပြ ပြီးနောက် တကယ် သွင်း — **ဖိုင် ပြန်မတင်** (session ကို ဒုတိယ အကြိမ် ခေါ်ရုံ)
    const applied = await request(port, `/api/plots/import/session/${id}/commit`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { styleFrom: 'qgis' },
    });
    assert.equal(applied.status, 200, applied.body?.error);
    assert.equal(applied.body.preview, false);
    assert.equal(applied.body.plots, 1);

    const idx = await request(port, '/plots/index.json');
    assert.equal(idx.status, 200);
    assert.equal(idx.body.source, 'db');

    // import ပြီး → session ဖျက် (ဖိုဒါ မကျန် · ပြန်သုံး၍ မရ)
    const gone = await request(port, `/api/plots/import/session/${id}`, { cookie: admin });
    assert.equal(gone.status, 410);
  });

  it('နောက် import တွင် ယခင် layer များ ရှင်းသည် (session လမ်းကြောင်းလည်း /import နှင့် တူ)', async () => {
    const open = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: manifest,
    });
    const id = open.body.session.id;
    const size = manifest.parts[0].size;
    for (let i = 0; i < manifest.parts.length; i++) {
      const slice = buf.subarray(i * size, Math.min(buf.length, (i + 1) * size));
      await request(port, `/api/plots/import/session/${id}/part/${i}`, {
        method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: partForm(slice),
      });
    }
    const applied = await request(port, `/api/plots/import/session/${id}/commit`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(applied.status, 200, applied.body?.error);
    assert.equal(applied.body.sets.length, 2);
  });

  it('⚠️ အပိုင်း အရွယ်အစား မကိုက် → 400 (မှားယွင်းသည့် session နှင့် ရောမတင်စေရ)', async () => {
    const open = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: manifest,
    });
    const id = open.body.session.id;
    const wrong = Buffer.alloc(manifest.parts[0].size + 5, 7);
    const r = await request(port, `/api/plots/import/session/${id}/part/0`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: partForm(wrong),
    });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /အရွယ်အစား မကိုက်ပါ/);
    await request(port, `/api/plots/import/session/${id}`, { method: 'DELETE', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
  });

  it('⚠️ အပိုင်း အညွှန်း မမှန် → 400 · session မရှိ → 410', async () => {
    const open = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: manifest,
    });
    const id = open.body.session.id;
    const bad = await request(port, `/api/plots/import/session/${id}/part/99`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: partForm(Buffer.from('x')),
    });
    assert.equal(bad.status, 400);
    const unknown = await request(port, '/api/plots/import/session/does-not-exist/commit', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { dry: '1' },
    });
    assert.equal(unknown.status, 410);
    await request(port, `/api/plots/import/session/${id}`, { method: 'DELETE', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
  });

  it('⚠️ manifest ကန့်သတ်ချက် — အပိုင်း အလွန်များ · အပိုင်း ကြီးလွန် → 400', async () => {
    const tooMany = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { kind: 'files', name: 'exp', parts: Array.from({ length: 3001 }, (_, i) => ({ name: `f${i}.js`, size: 10 })) },
    });
    assert.equal(tooMany.status, 400);

    const tooBig = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { kind: 'zip', name: 'a.zip', parts: [{ name: 'c1', size: 9 * 1024 * 1024 }] },
    });
    assert.equal(tooBig.status, 400);
  });

  it('⭐ ဖိုဒါ (files) — နှိုင်းရ path များ မပျောက်ရ (styles/ · layers/layers.js မှ အရောင်/zoom ရရမည်)', async () => {
    const entry = (path, text) => ({ path, text });
    const files = [
      entry('export/layers/layers.js', LAYERS_JS),
      entry('export/layers/DagonSeikkangrid_1.js', varJs('DagonSeikkangrid_1', PLOT_GEOJSON)),
      entry('export/styles/DagonSeikkangrid_1_style.js', STYLE_PLOT),
      entry('export/layers/Wards_2.js', varJs('Wards_2', WARD_GEOJSON)),
      entry('export/styles/Wards_2_style.js', STYLE_WARD),
    ];
    const bytes = files.map((f) => Buffer.from(f.text, 'utf8'));
    const manifest2 = {
      kind: 'files', name: 'export', hash: 'export:5',
      parts: [{ name: 'export · 5 ဖိုင်', size: bytes.reduce((n, b) => n + b.length, 0) }],
    };
    const open = await request(port, '/api/plots/import/session', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: manifest2,
    });
    assert.equal(open.status, 200, open.body?.error);
    const id = open.body.session.id;
    const form = new FormData();
    files.forEach((f, i) => form.append('files', new Blob([bytes[i]]), f.path));
    const up = await request(port, `/api/plots/import/session/${id}/part/0`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form,
    });
    assert.equal(up.status, 200, up.body?.error);
    const preview = await request(port, `/api/plots/import/session/${id}/commit`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { dry: '1' },
    });
    assert.equal(preview.status, 200, preview.body?.error);
    assert.equal(preview.body.plots, 1);
    assert.equal(preview.body.sets.length, 2);
    // ⚠️ ဖိုဒါ တင်လျှင် **နှိုင်းရ path** (`export/styles/…_style.js` · `export/layers/layers.js`) မပျောက်ရ —
    // မူလ bug: multer သည် `preservePath` ပုံသေ false ဖြစ်သဖြင့် ဖိုင်နာမည်မှ ဖိုဒါကို ဖျက်လိုက်သည် →
    // `styles/`/`layers/layers.js` ကို မရှာနိုင်တော့ဘဲ QGIS အရောင် · zoom · label ဆက်တင် အားလုံး ဆုံးရှုံးသည်
    // (zip တင်လျှင် path ပါလာသဖြင့် ထို လမ်းတွင်သာ မှန်သည် — ဖိုဒါ လမ်း မကိုက်ညီမှုကို ဤတွင် ဖမ်းသည်)။
    const plot = preview.body.sets.find((s) => s.kind === 'plot');
    const ward = preview.body.sets.find((s) => s.kind === 'area');
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(plot.style.stroke, 'rgba(27,197,27,1.0)');
    assert.equal(plot.style.weight, 0.988);
    assert.equal(plot.style.labelColor, null); // OL — label အရောင် styles/ မှ မရလျှင် null (zip လမ်းနှင့် တူ)
    assert.equal(plot.minZoom, 17); // layers/layers.js မှ (maxResolution 1.4)
    assert.equal(ward.style.fill, 'rgba(27,155,255,0.6666666666666667)');
    assert.equal(ward.maxZoom, 16); // layers/layers.js မှ (minResolution 1.4)
    await request(port, `/api/plots/import/session/${id}`, { method: 'DELETE', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
  });

  it('🔀 instance ၂ ခု — B အဟောင်း မိတ္တူ ရှိစဉ် A သိမ်းသည့် အပိုင်းကို B က မြင်ရမည် (409 မဖြစ်ရ)', async () => {
    const m = { kind: 'zip', name: 'two-instance.zip', hash: 'two-instance:5', parts: [{ name: 'p0', size: 5 }] };
    const opened = await sessMain.openSession(m);
    // B က status ဖတ်သည် → B ၏ Map ထဲ received:false မိတ္တူ ရှိသွားသည် (production တွင် GET status ပြီး
    // နောက် part upload က အခြား instance သို့ ရောက်သည့် အခြေနှင့် တူ)
    const before = await sessOther.statusOf(opened.id);
    assert.deepEqual(before.received, []);
    // A က အပိုင်း သိမ်း (B မသိ)
    await sessMain.savePart(opened.id, 0, { chunk: { buffer: Buffer.from('hello'), originalname: 'chunk.bin' } });
    // 🐛 ယခင် အမှား — B ၏ assemble က မိတ္တူ (received:false) ကို ကြည့်၍ 409 “အပိုင်း 1 ခု မတင်ရသေးပါ”
    const asm = await sessOther.assemble(opened.id);
    assert.equal(asm.zip.buffer.toString(), 'hello');
    assert.equal(await sessOther.closeSession(opened.id), true);
  });
});
