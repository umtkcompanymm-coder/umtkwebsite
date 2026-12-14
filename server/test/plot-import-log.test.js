// ============================================================
//  🗺 /api/plots/import-log — QGIS import မှတ်တမ်း + တစ်ချက်နှိပ် rollback
//
//  စစ်သည့် အချက်များ —
//   · import (တကယ်) တိုင်း **မလုပ်မီ** snapshot သိမ်း — log row ပေါ်သည်
//     (ဘယ်သူ · ဘယ် export · ဘယ် layer · layer/အကွက် အရေအတွက်)
//   · dry=1 preview သည် snapshot လုံးဝ မယူ (မှတ်တမ်း မညစ်ရ)
//   · rollback — snapshot အချိန်က ဇယား အတိအကျ ပြန်ရ
//     (rollback ပြီးလျှင် snapshot ကုန် — ဒုတိယ rollback 404)
//   · snapshot မရှိ log row (rollback ပြီးသား) ကို ပြန်ခေါက် → 404
//   · staff (properties.import မရှိ) → 403
//  ⚠️ plots-api.test.js မှ DB ကို အသုံးပြုသဖြင့် သီးသန့် test DB ဖြင့် လည်ပါသည်
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ZipWriter, BlobWriter, TextReader } from '@zip.js/zip.js/index-native.js';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request,
} from './helpers.js';

const PLOT_GEOJSON = {
  type: 'FeatureCollection',
  name: 'DagonSeikkangrid_1',
  features: [{
    type: 'Feature',
    properties: { Plot_No: 773 },
    geometry: { type: 'Polygon', coordinates: [[[96.253913, 16.839554], [96.254096, 16.839554], [96.254096, 16.839805], [96.253913, 16.839805], [96.253913, 16.839554]]] },
  }],
};
const STYLE_PLOT = `var style_X = {"Polygon": [new ol.style.Style({
  stroke: new ol.style.Stroke({color: 'rgba(27,197,27,1.0)', width: 0.988}),
  fill: new ol.style.Fill({color: 'rgba(15,225,0,0.807843137254902)'})
})]};
var labelText = String(feature.get("Plot_No"));`;
const LAYERS_JS = `var lyr_DagonSeikkangrid_1 = new ol.layer.Vector({
  source: new ol.source.Vector(), style: style_X, visible: true,
  maxResolution: 1.4002046010330224
});
lyr_DagonSeikkangrid_1.set('fieldLabels', {'Plot_No': 'no label'});`;

const varJs = (name, gj) => `var json_${name} = ${JSON.stringify(gj)};`;

/** QGIS export zip — ဖိုဒါ root ကို ပြောင်းလဲနိုင် (export နှစ်ခု ခွဲရန်) */
async function qgisZip(root = 'export') {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  await writer.add(`${root}/layers/layers.js`, new TextReader(LAYERS_JS));
  await writer.add(`${root}/layers/DagonSeikkangrid_1.js`, new TextReader(varJs('DagonSeikkangrid_1', PLOT_GEOJSON)));
  await writer.add(`${root}/styles/DagonSeikkangrid_1_style.js`, new TextReader(STYLE_PLOT));
  const blob = await writer.close();
  return Buffer.from(await blob.arrayBuffer());
}

const zipForm = (buf) => {
  const form = new FormData();
  form.append('file', new Blob([buf]), 'qgis.zip');
  return form;
};

let port, admin, adminCsrf, staff, staffCsrf;
const imp = async (root, dry) => {
  const form = zipForm(await qgisZip(root));
  if (dry) form.append('dry', '1');
  return request(port, '/api/plots/import', {
    method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form,
  });
};

describe('🗺 /api/plots/import-log — မှတ်တမ်း + rollback', () => {
  before(async () => {
    await setupTestDb();
    port = await startTestServer();
    const [a, s] = await Promise.all([
      login(port, 'admin', 'admin123'),
      login(port, 'staff', 'staff123'),
    ]);
    admin = a.cookie;
    adminCsrf = a.csrf;
    staff = s.cookie;
    staffCsrf = s.csrf;
  });
  after(async () => {
    await stopTestServer();
    await dropTestDb();
  });

  it('dry=1 preview — snapshot မယူ (မှတ်တမ်း ဗလာ)', async () => {
    const r = await imp('export-a', true);
    assert.equal(r.status, 200);
    const lg = await request(port, '/api/plots/import-log', { cookie: admin });
    assert.deepEqual(lg.body.items, []);
  });

  it('import #1 — snapshot သိမ်း · မှတ်တမ်းပေါ် (ဘယ်သူ/ဘယ် export/ဘယ် layer)', async () => {
    const r = await imp('export-a');
    assert.equal(r.status, 200);
    const lg = await request(port, '/api/plots/import-log', { cookie: admin });
    assert.equal(lg.body.items.length, 1);
    const it1 = lg.body.items[0];
    assert.equal(it1.username, 'admin');
    assert.equal(it1.exportRoot, 'export-a');
    assert.equal(it1.layerCount, 1); // တင်မည့် layer အရေအတွက်
    assert.equal(it1.plotCount, 1);  // တင်မည့် အကွက်
    assert.equal(it1.snapshotLayers, 0); // import **မလုပ်မီ** — ဇယား ဗလာ (rollback ပြန်လျှင် ဗလာ ရမည်)
    assert.equal(it1.snapshotPlots, 0);
    assert.equal(it1.hasSnapshot, true);
    // layer_ids — set_id (slug) များ · export root မဟုတ်
    assert.ok(it1.layerIds.includes('dagonseikkangrid-1'), `set_id မှတ်ရမည် (${it1.layerIds.join(',')})`);
  });

  it('import #2 — နောက် snapshot သည် #1 က အခြေအနေ (layer 1) မှတ်သည်', async () => {
    const r = await imp('export-b');
    assert.equal(r.status, 200);
    const lg = await request(port, '/api/plots/import-log', { cookie: admin });
    assert.equal(lg.body.items.length, 2);
    const it2 = lg.body.items[0]; // အသစ်ဆုံး ရှေ့ဆုံး
    assert.equal(it2.exportRoot, 'export-b');
    assert.equal(it2.layerCount, 1);  // တင်မည့်
    assert.equal(it2.snapshotLayers, 1); // #1 က ထည့်ပြီးသား layer — ပြန်ရမည့် အရေအတွက်
  });

  it('staff → 403 (မှတ်တမ်း/rollback ခွင့်ပြုချက် အတူ)', async () => {
    const r = await request(port, '/api/plots/import-log', { cookie: staff });
    assert.equal(r.status, 403);
    const rb = await request(port, '/api/plots/import-log/1/rollback', {
      method: 'POST', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, body: {},
    });
    assert.equal(rb.status, 403);
  });

  it('rollback → #1 မလုပ်မီ အခြေ (ဇယား ဗလာ) ပြန်ရ · snapshot ကုန်သည်', async () => {
    // လက်ရှိ — export-b layer (index.json source: db)
    const idxBefore = await request(port, '/plots/index.json');
    assert.equal(idxBefore.body.source, 'db');

    const lg = await request(port, '/api/plots/import-log', { cookie: admin });
    const first = lg.body.items.find((x) => x.exportRoot === 'export-a'); // ဇယား ဗလာချိန် snapshot
    const rb = await request(port, `/api/plots/import-log/${first.id}/rollback`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(rb.status, 200);
    assert.equal(rb.body.restored, 0); // ဗလာ ဇယား ပြန်ရ

    const idx = await request(port, '/plots/index.json');
    assert.equal(idx.body.source, 'db'); // 2026-12-14 — bundle ပြန်မကျွေး · view ဗလာ
    assert.equal(idx.body.sets.length, 0);

    // snapshot တစ်ခါသုံး — ဒုတိယ rollback → 404
    const again = await request(port, `/api/plots/import-log/${first.id}/rollback`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(again.status, 404);
  });

  it('rollback မှား — မရှိသည့် id → 404 · မမှန်သည့် id → 400', async () => {
    const nf = await request(port, '/api/plots/import-log/99999/rollback', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(nf.status, 404);
    const bad = await request(port, '/api/plots/import-log/abc/rollback', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(bad.status, 400);
  });

  it('rollback ပြန်ရမှု — snapshot က လက်ရှိ အခြေ (layer ရှိချိန်) ကို အတိအကျ ပြန်သည်', async () => {
    // ① layer သွင်း (ဇယား ဗလာမှ)
    const i1 = await imp('export-c');
    assert.equal(i1.status, 200);
    // ② ထပ်သွင်း — ဒုတိယ import ၏ snapshot သည် layer 1 အခြေ (① ပြီးချိန်) ကို မှတ်သည်
    const i2 = await imp('export-c');
    assert.equal(i2.status, 200);
    const lg = await request(port, '/api/plots/import-log', { cookie: admin });
    const snap2 = lg.body.items.find((x) => x.exportRoot === 'export-c' && x.snapshotLayers === 1);
    assert.ok(snap2, `layer 1 အခြေ snapshot ရှိရမည် (${lg.body.items.map((x) => `${x.exportRoot}:${x.snapshotLayers}`).join(', ')})`);

    // ③ အားလုံး ဖျက် (ဇယား ဗလာ) — snapshot #② က ယခင် အခြေကို ပြန်ပေးမည်
    await request(port, '/api/plots', { method: 'DELETE', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    const rb = await request(port, `/api/plots/import-log/${snap2.id}/rollback`, {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(rb.status, 200);
    assert.equal(rb.body.restored, 1);
    const idx = await request(port, '/plots/index.json');
    assert.equal(idx.body.source, 'db');
    // set_id = slug(layer name) → `dagonseikkangrid-1` (export root မဟုတ်)
    assert.ok(idx.body.sets.some((s) => s.id === 'dagonseikkangrid-1'), 'ဖျက်ပြီး layer ပြန်ရမည်');
    const list = await request(port, '/api/plots', { cookie: admin });
    assert.equal(list.body.sets.length, 1);
  });
});
