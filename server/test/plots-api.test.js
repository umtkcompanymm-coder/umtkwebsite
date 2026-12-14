// ============================================================
//  🗺 /api/plots — QGIS export upload (Admin) + /plots data routes
//
//  စစ်သည့် အချက်များ —
//   · ခွင့်ပြုချက် — properties.import မရှိလျှင် 403 (staff) · admin သာ တင်သည်
//   · zip upload (dry=1) — preview သာ · DB ထဲ မရောက်
//   · zip upload (တကယ်) — DB ထဲ သိမ်း → /plots/index.json + <id>.geojson ကျွေးသည်
//     (QGIS အရောင်/label/zoom အတိအကျ · client PlotsLayer format)
//   · folder (loose files) upload — `files` field
//   · အဟောင်း layer များ — တစ် export လုံး ပြောင်းလျှင် ရှင်း · DELETE :id / DELETE /
//   · /plots/index.json — ဇယား မရှိလျှင်သာ build bundle (public/plots/) ဆက်ကျွေး · ဇယား ရှိ၍ ဗလာ = view ဗလာ (200)
// ============================================================
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { ZipWriter, BlobWriter, TextReader } from '@zip.js/zip.js/index-native.js';
import {
  setupTestDb, dropTestDb, startTestServer, stopTestServer, login, request,
} from './helpers.js';

// ---------- test fixtures (parser tests ရှိပြီးသား တန်ဖိုးများနှင့် တူ) ----------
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
var labelText = String(feature.get("Plot_No"));
var labelFont = "13.0px \\'Open Sans\\', sans-serif";
var labelFill = "#323232";
var bufferColor = "#fafafa";
var bufferWidth = 3.0;
var textAlign = 'center';`;
const STYLE_WARD = `var style_W = {"Polygon": [new ol.style.Style({
  stroke: new ol.style.Stroke({color: 'rgba(25,25,183,1.0)', width: 0.988}),
  fill: new ol.style.Fill({color: 'rgba(27,155,255,0.6666666666666667)'})
})]};
var labelText = "";
if (feature.get("Ward") !== null) { labelText = String(feature.get("Ward")); }
var labelFont = "130.0px \\'Cambria\\', sans-serif";
var labelFill = "#0091ca";
var bufferColor = "#ffffff";
var bufferWidth = 3.0;`;
const LAYERS_JS = `var lyr_DagonSeikkangrid_1 = new ol.layer.Vector({
  source: new ol.source.Vector(), style: style_X, visible: true,
  maxResolution: 1.4002046010330224
});
lyr_DagonSeikkangrid_1.set('fieldLabels', {'Plot_No': 'no label'});
var lyr_Wards_2 = new ol.layer.Vector({
  source: new ol.source.Vector(), style: style_W, visible: true,
  minResolution: 1.4002046010330224
});
lyr_Wards_2.set('fieldLabels', {'Ward': 'Ward'});`;

const varJs = (name, gj) => `var json_${name} = ${JSON.stringify(gj)};`;

/** QGIS export ဖိုဒါပုံစံ → zip buffer */
async function qgisZip() {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  await writer.add('export/layers/layers.js', new TextReader(LAYERS_JS));
  await writer.add('export/layers/DagonSeikkangrid_1.js', new TextReader(varJs('DagonSeikkangrid_1', PLOT_GEOJSON)));
  await writer.add('export/styles/DagonSeikkangrid_1_style.js', new TextReader(STYLE_PLOT));
  await writer.add('export/layers/Wards_2.js', new TextReader(varJs('Wards_2', WARD_GEOJSON)));
  await writer.add('export/styles/Wards_2_style.js', new TextReader(STYLE_WARD));
  await writer.add('export/images/dummy.png', new TextReader('x')); // ပုံ — parser က ချန်ရမည်
  const blob = await writer.close();
  return Buffer.from(await blob.arrayBuffer());
}

// ---------- qgis2web **Leaflet** export (data/ + index.html — styles/layers ဖိုဒါ မရှိ) ----------
const LEAFLET_INDEX_HTML = `<!DOCTYPE html><html><head><style>
.css_DagonSeikkangrid_1 { text-shadow: -3px -3px #fafafa, 3px -3px #fafafa; }
</style></head><body><div id="map"></div>
<script src="js/leaflet.js"></script><script src="data/DagonSeikkangrid_1.js"></script>
<script>
function style_DagonSeikkangrid_1_0() {
return {
pane: 'pane_DagonSeikkangrid_1',
color: 'rgba(27,197,27,1.0)',
weight: 0.988,
fillColor: 'rgba(15,225,0,0.807843137254902)'
}
}
function style_Wards_2_0() {
return {
pane: 'pane_Wards_2',
color: 'rgba(25,25,183,1.0)',
weight: 0.988,
fillColor: 'rgba(27,155,255,0.6666666666666667)'
}
}
var layer_DagonSeikkangrid_1 = new L.geoJson(json_DagonSeikkangrid_1, {
interactive: true,
dataVar: 'json_DagonSeikkangrid_1',
layerName: 'layer_DagonSeikkangrid_1',
style: style_DagonSeikkangrid_1_0,
});
map.addLayer(layer_DagonSeikkangrid_1);
layer_DagonSeikkangrid_1.eachLayer(function(layer) {
var context = { feature: layer.feature, variables: {} };
layer.bindTooltip((layer.feature.properties['Plot_No'] !== null?String('<div style="color: #323232; font-size: 10pt; font-family: \\'Open Sans\\', sans-serif;">' + layer.feature.properties['Plot_No'] + '</div>'):''), {permanent: true, offset: [-0, -16], className: 'css_DagonSeikkangrid_1'});
labels.push(layer);
totalMarkers += 1;
layer.added = true;
addLabel(layer, i);
i++;
});
var layer_Wards_2 = new L.geoJson(json_Wards_2, {
interactive: true,
style: style_Wards_2_0,
});
map.addLayer(layer_Wards_2);
layer_Wards_2.eachLayer(function(layer) {
var context = { feature: layer.feature, variables: {} };
layer.bindTooltip((layer.feature.properties['Ward'] !== null?String('<div style="color: #0091ca; font-size: 18pt; font-family: \\'Cambria\\', serif;">' + layer.feature.properties['Ward'] + '</div>'):''), {permanent: true, className: 'css_Wards_2'});
labels.push(layer);
totalMarkers += 1;
layer.added = true;
addLabel(layer, i);
i++;
});
map.on("zoomend", function(e) {
if (map.getZoom() <= 16 && map.getZoom() >= 0) {
map.addLayer(layer_Wards_2);
} else if (map.getZoom() > 16 || map.getZoom() < 0) {
map.removeLayer(layer_Wards_2);
}
if (map.getZoom() <= 19 && map.getZoom() >= 17) {
map.addLayer(layer_DagonSeikkangrid_1);
} else if (map.getZoom() > 19 || map.getZoom() < 17) {
map.removeLayer(layer_DagonSeikkangrid_1);
}
});
</script></body></html>`;

/** `css/qgis2web.css` — label ဘောင် (halo) သည် ဤနေရာတွင်သာ ရှိသည် (index.html မဟုတ်) */
const QGIS2WEB_CSS = `.css_DagonSeikkangrid_1 { pointer-events: none!important; text-shadow: -2px -2px 0 #fafafa, -2px 0 0 #fafafa; }
.css_Wards_2 { pointer-events: none!important; text-shadow: -2px -2px 0 #ffffff, -2px 0 0 #ffffff; }`;

/** တကယ့် Leaflet export ထဲက vendored library များ — layer data မဟုတ် (တိတ်ဆိတ်စွာ ကျော်ရမည်) */
const VENDORED_JS = [
  'js/leaflet.js', 'js/leaflet.js.map', 'js/Autolinker.min.js', 'js/labelgun.min.js', 'js/labels.js',
  'js/leaflet-hash.js', 'js/leaflet-heat.js', 'js/leaflet-svg-shape-markers.min.js',
  'js/leaflet-tilelayer-wmts.js', 'js/leaflet.markercluster.js', 'js/leaflet.pattern.js',
  'js/leaflet.photon.js', 'js/leaflet.rotatedMarker.js', 'js/Leaflet.VectorGrid.js', 'js/leaflet.wms.js',
  'js/multi-style-layer.js', 'js/OSMBuildings-Leaflet.js', 'js/qgis2web_expressions.js', 'js/rbush.min.js',
];

/** Leaflet export ဖိုဒါပုံစံ → zip buffer (vendored js အများ အပါ) */
async function leafletZip(root = 'qgis2web_2026_09_24-10_00_00') {
  const noisy = '!function(){var t=typeof ex!=="undefined"?ex:{};t.x=1;}();';
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  await writer.add(`${root}/index.html`, new TextReader(LEAFLET_INDEX_HTML));
  await writer.add(`${root}/data/DagonSeikkangrid_1.js`, new TextReader(varJs('DagonSeikkangrid_1', PLOT_GEOJSON)));
  await writer.add(`${root}/data/Wards_2.js`, new TextReader(varJs('Wards_2', WARD_GEOJSON)));
  for (const p of VENDORED_JS) await writer.add(`${root}/${p}`, new TextReader(noisy));
  await writer.add(`${root}/css/qgis2web.css`, new TextReader(QGIS2WEB_CSS));
  await writer.add(`${root}/images/marker.png`, new TextReader('x'));
  const blob = await writer.close();
  return Buffer.from(await blob.arrayBuffer());
}

/** multipart FormData — zip · `extra` = စာသား field အပို (dry · styleFrom …) */
function zipForm(buf, extra = {}) {
  const form = new FormData();
  form.append('file', new Blob([buf]), 'qgis.zip');
  for (const [k, v] of Object.entries(extra)) form.append(k, String(v));
  return form;
}

let port, admin, adminCsrf, staff, staffCsrf;

describe('🗺 /api/plots — QGIS export import', () => {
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

  it('staff (properties.import မရှိ) → 403', async () => {
    const buf = await qgisZip();
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, form: zipForm(buf),
    });
    assert.equal(r.status, 403);
  });

  it('admin + dry=1 — preview သာ · DB မရောက် · /plots/index.json သည် bundle မကျွေး (view ဗလာ)', async () => {
    const buf = await qgisZip();
    const form = zipForm(buf);
    form.append('dry', '1');
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.preview, true);
    assert.equal(r.body.plots, 1);
    assert.equal(r.body.sets.length, 2);
    const plot = r.body.sets.find((s) => s.kind === 'plot');
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(plot.minZoom, 17);

    const idx = await request(port, '/plots/index.json');
    assert.equal(idx.status, 200);
    // 🔒 2026-12-14 — ဇယား ရှိ၍ row ဗလာဆို build-time bundle ကို မကျွေး (Admin ဖျက်ပြီး data
    // မြေပုံပေါ် ပြန်ပေါ်ခြင်း ကာကွယ်)။ bundle က ဇယား မရှိချိန် (null) တွင်သာ။
    assert.equal(idx.body.source, 'db');
    assert.equal(idx.body.sets.length, 0);
  });

  it('admin တကယ် သွင်း — DB ထဲ → /plots/index.json (source: db) + geojson ကျွေး', async () => {
    const buf = await qgisZip();
    const form = zipForm(buf);
    form.append('name', 'ဒဂုံဆိပ်ကမ်း');
    form.append('label', 'ဒဂုံ (၅၉) ရပ်ကွက် အကွက်များ');
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.preview, false);
    assert.equal(r.body.plots, 1);

    const idx = await request(port, '/plots/index.json');
    assert.equal(idx.status, 200);
    assert.equal(idx.body.source, 'db');
    const plot = idx.body.sets.find((s) => s.kind === 'plot');
    assert.ok(plot, 'plot set must be in index');
    assert.equal(plot.id, 'ဒဂုံဆိပ်ကမ်း');
    assert.equal(plot.label, 'ဒဂုံ (၅၉) ရပ်ကွက် အကွက်များ');
    assert.equal(plot.count, 1);
    assert.equal(plot.minZoom, 17);
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(idx.body.sets.find((s) => s.kind === 'area').sampleLabel, '59 Ward');

    // geojson file — content-type + no-cache + data
    const gj = await request(port, `/plots/${encodeURIComponent(plot.id)}.geojson`);
    assert.equal(gj.status, 200);
    assert.ok(JSON.stringify(gj.body).includes('"lot":"773"'));

    // admin list
    const list = await request(port, '/api/plots', { cookie: admin });
    assert.equal(list.status, 200);
    assert.equal(list.body.sets.length, 2);
    assert.equal(list.body.sets[0].source.by, 'admin');
  });

  it('🔎 /plots/search — layer ထဲက Plot_No · Ward ကို ရှာသည် (layer မဖွင့်ထားလည်း ရ)', async () => {
    // အကွက် နံပါတ် — မြေပုံ ကိုယ်တိုင်၏ ဒေတာ (QGIS import)
    const plot = await request(port, '/plots/search?q=773');
    assert.equal(plot.status, 200);
    const hit = plot.body.results.find((r) => r.setId === 'ဒဂုံဆိပ်ကမ်း');
    assert.ok(hit, 'Plot_No ရလဒ် ရှိရမည်');
    assert.equal(hit.field, 'Plot_No');
    assert.equal(hit.value, '773');
    assert.equal(hit.count, 1);
    assert.equal(hit.minZoom, 17);
    assert.equal(hit.rings.length, 1);
    // ring များမှ bbox/center — client က ထိုနေရာသို့ ချဲ့ရန်
    assert.ok(Math.abs(hit.center.lat - 16.8396795) < 1e-5);
    assert.ok(Math.abs(hit.center.lng - 96.2540045) < 1e-5);

    // ရပ်ကွက် (area layer) — “59 Ward”
    const ward = await request(port, `/plots/search?q=${encodeURIComponent('59 ward')}`);
    assert.equal(ward.status, 200);
    assert.ok(ward.body.results.some((r) => r.field === 'Ward' && r.value === '59 Ward'));

    // မကိုက် / ဗလာ → 200 + results [] (crash မဖြစ်ရ)
    const none = await request(port, '/plots/search?q=zzzzzz');
    assert.equal(none.status, 200);
    assert.deepEqual(none.body.results, []);
    const empty = await request(port, '/plots/search?q=');
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body.results, []);
  });

  it('layer မရှိသော zip → 400 + သတိပေးချက်', async () => {
    const writer = new ZipWriter(new BlobWriter('application/zip'));
    await writer.add('x/index.html', new TextReader('<html></html>'));
    const buf = Buffer.from(await (await writer.close()).arrayBuffer());
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: zipForm(buf),
    });
    assert.equal(r.status, 400);
    assert.ok(r.body.error);
  });

  it('DELETE /api/plots/:id → ဖျက် · index မှ ပျောက် · DELETE / → အားလုံး', async () => {
    const del = await request(port, `/api/plots/${encodeURIComponent('ဒဂုံဆိပ်ကမ်း-area')}`, {
      method: 'DELETE', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(del.status, 200);
    let idx = await request(port, '/plots/index.json');
    assert.ok(!idx.body.sets.some((s) => s.kind === 'area'));

    const clear = await request(port, '/api/plots', {
      method: 'DELETE', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
    });
    assert.equal(clear.status, 200);
    idx = await request(port, '/plots/index.json');
    assert.equal(idx.body.source, 'db'); // bundle ပြန်မကျွေး (2026-12-14)
    assert.equal(idx.body.sets.length, 0);
    // ဖျက်ပြီး layer ၏ geojson ကို static bundle မှ ပြန်မကျွေးရ — 404
    const gone = await request(port, '/plots/dagon-seikkan.geojson');
    assert.equal(gone.status, 404);
  });

  it('ခွင့်မရှိဘဲ anonymous → 401/403', async () => {
    const r = await request(port, '/api/plots');
    assert.ok([401, 403].includes(r.status));
  });

  // ============================================================
  //  🍃 Leaflet export — အရောင်/label/zoom သည် index.html ထဲ (styles/layers ဖိုဒါ မရှိ)
  //     · vendored js (leaflet · labelgun …) → သတိပေးချက် တစ်ခုမှ မထုတ်ရ
  //  ⚠️ ဤ စမ်းသပ်မှုသည် DB ကို ထပ်ဖည့်သဖြင့် နောက်ဆုံးတွင်သာ ထားသည် (အပေါ် test များ၏
  //     အရေအတွက် ခန့်မှန်းချက် မပျက်စေရန်)
  // ============================================================
  it('Leaflet export (data/ + index.html) — dry preview တွင် အရောင်/label/zoom ရပြီး သတိပေးချက် မရှိ', async () => {
    const form = zipForm(await leafletZip());
    form.append('dry', '1');
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form,
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.warnings, []); // vendored js → တိတ်ဆိတ်စွာ ကျော်
    assert.equal(r.body.sets.length, 2);
    const plot = r.body.sets.find((s) => s.kind === 'plot');
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(plot.style.stroke, 'rgba(27,197,27,1.0)');
    assert.equal(plot.style.labelColor, '#323232');
    assert.equal(plot.labelField, 'Plot_No');
    // `font-size: 10pt` → 13.3px (QGIS အတိုင်း — pt ကို ပြောင်းမှ စာသား အရွယ်တူ)
    assert.equal(plot.style.labelFont, '13.3px Open Sans, sans-serif');
    // label ဘောင် — index.html inline rule
    assert.equal(plot.style.haloColor, '#fafafa');
    assert.equal(plot.style.haloWidth, 3);
    assert.equal(plot.minZoom, 17);
    // 🚫 အကွက် (plot) — QGIS ၏ minResolution (z ≤ 19) ကို မယူပါ (zoom ချဲ့လျှင် အကွက် မပျောက်ရ ·
    // ပြဿနာ 2026-09-29: ထုတ်လုပ်မှုတွင် DagonSeikkan_0 z ≤ 17 ဖြစ်၍ z18 တွင် အကွက် လုံးဝ ပျောက်ခဲ့သည်)
    assert.equal(plot.maxZoom, null);
    const area = r.body.sets.find((s) => s.kind === 'area');
    assert.equal(area.maxZoom, 16); // area မူ minResolution အတိုင်း (မပြောင်း)
    // area ၏ ဘောင်သည် `css/qgis2web.css` မှ (index.html တွင် မရှိ)
    assert.equal(area.style.haloColor, '#ffffff');
    assert.equal(area.style.haloWidth, 2);
  });

  it('admin export ဖိုဒါ တစ်ခုလုံး (vendored js အားလုံး) ပို့လာလျှင်လည်း သတိပေးချက် တစ်ခုမှ မထုတ်', async () => {
    const root = 'qgis2web_2026_09_24-10_30_00';
    const form = new FormData();
    form.append('files', new Blob([LEAFLET_INDEX_HTML]), `${root}/index.html`);
    form.append('files', new Blob([QGIS2WEB_CSS]), `${root}/css/qgis2web.css`);
    form.append('files', new Blob([varJs('DagonSeikkangrid_1', PLOT_GEOJSON)]), `${root}/data/DagonSeikkangrid_1.js`);
    for (const p of VENDORED_JS) form.append('files', new Blob(['!function(){var t=typeof ex!=="undefined"?ex:{};}();']), `${root}/${p}`);
    form.append('dry', '1');
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form,
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.warnings, []); // ⚠️ "ဖော်မတ် မမှန်" စာရင်း လုံးဝ မပေါ်ရ
    assert.equal(r.body.sets.length, 1);
    assert.equal(r.body.sets[0].labelField, 'Plot_No');
  });

  it('Leaflet export — တကယ် သွင်းလျှင် မြေပုံပေါ် (index.json) အရောင်/label/zoom အတိုင်း ရောက်သည်', async () => {
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: zipForm(await leafletZip()),
    });
    assert.equal(r.status, 200);

    const idx = await request(port, '/plots/index.json');
    assert.equal(idx.status, 200);
    assert.equal(idx.body.source, 'db');
    const plot = idx.body.sets.find((s) => s.kind === 'plot' && s.labelField === 'Plot_No');
    assert.ok(plot, 'Leaflet plot layer must be served from DB');
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(plot.minZoom, 17);
    assert.equal(plot.sampleLabel, '773');
    const gj = await request(port, `/plots/${encodeURIComponent(plot.id)}.geojson`);
    assert.equal(gj.status, 200);
    assert.ok(JSON.stringify(gj.body).includes('"lot":"773"'));
  });

  // ============================================================
  //  🎨 PATCH /api/plots/:id/style — Admin ချိန်ညှိချက် (အရောင်/ဖျော့မှု/နံပါတ်/zoom)
  //     (QGIS အရောင် အပြည့်အစား မှိတ်နေခြင်းကို App ထဲ ဖျော့၍ ပြင်ယူနိုင်ရန်)
  //  ⚠️ အပေါ် test များတွင် DB အားလုံး ဖျက်ပြီးသား — ဤ block မှ ပြန်သွင်း၍ စစ်သည်
  // ============================================================
  it('style patch — fill/fillOpacity/labelPx/zoom ချိန်၍ index.json ပြန်ကျွေး', async () => {
    // DB ဗလာ (အပေါ် test များက ဖျက်ပြီး) — Leaflet export ပြန်သွင်း
    const imp = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: zipForm(await leafletZip()),
    });
    assert.equal(imp.status, 200);
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot' && s.labelField === 'Plot_No');
    assert.ok(plot, 'plot layer must exist after re-import');

    const r = await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { fill: '#22c55e', fillOpacity: 0.45, stroke: '#15803d', weight: 2, labelColor: '#111827', labelPx: 15, labelWeight: 700, minZoom: 16, maxZoom: 20, fillStyle: 'cross', selectColor: '#00ffff', selectStyle: 'dot' },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.set.style.fill, '#22c55e');
    // 🖋 နံပါတ် အထူ (font-weight) — QGIS export ထဲ မပါသည့် app ချိန်ညှိချက် (2026-10-08)
    assert.equal(r.body.set.style.labelWeight, 700);
    // 🎨 ရွေးချယ်မှု အရောင် — ရှာဖွေရေး (MapSearchBox) တွင် အကွက် ဘောင်ခတ်ရန် (2026-10-06)
    assert.equal(r.body.set.style.selectColor, '#00ffff');
    // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — app ချိန်ညှိချက် (2026-10-13)
    assert.equal(r.body.set.style.selectStyle, 'dot');
    assert.equal(r.body.set.style.fillOpacity, 0.45);
    assert.equal(r.body.set.style.labelPx, 15);
    assert.match(r.body.set.style.labelFont, /^15px /); // labelFont ပါ ဆွဲပြင် (parser sync)
    // 🖌 အဖြည့် ပုံစံ (QGIS Fill style) — DB/index.json ထဲ ရောက်ရမည်
    assert.equal(r.body.set.style.fillStyle, 'cross');
    assert.equal(r.body.set.minZoom, 16);
    assert.equal(r.body.set.maxZoom, 20);

    const idx = await request(port, '/plots/index.json');
    const served = idx.body.sets.find((s) => s.id === plot.id);
    assert.equal(served.style.fill, '#22c55e');
    assert.equal(served.style.labelWeight, 700);
    assert.equal(served.style.fillOpacity, 0.45);
    assert.equal(served.style.fillStyle, 'cross');
    assert.equal(served.style.selectColor, '#00ffff');
    assert.equal(served.style.selectStyle, 'dot');
    assert.equal(served.minZoom, 16);

    // 🔎 ရှာဖွေရေး ရလဒ်တွင်လည်း ပါရမည် — client က ထို အရောင်ဖြင့် အကွက် ဘောင်ခတ်သည်
    const found = await request(port, '/plots/search?q=773');
    const hit = found.body.results.find((x) => x.setId === plot.id);
    assert.ok(hit, 'Plot_No ရလဒ် ရှိရမည်');
    assert.equal(hit.selectColor, '#00ffff');
    // ✏️ မျဉ်းပုံစံကိုလည်း ရလဒ်ထဲ ပို့ရမည် (client က dashArray တွက်သည်)
    assert.equal(hit.selectStyle, 'dot');
    // ⚠️ fit zoom အတွက် maxZoom 20 ကို client က မယုံ — lib/plots.js fitMaxZoom က ကန့်သတ်သည်
    assert.equal(hit.maxZoom, 20);

    // မမှန် အရောင် → 400 (Leaflet ထဲ ကျပန်း စာသား မရောက်စေရ)
    const badSel = await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { selectColor: 'red' },
    });
    assert.equal(badSel.status, 400);

    // 'solid' (သို့) ဗလာ ပြန်ပို့လျှင် ဖျက် (အရောင် တစ်မျိုးတည်း ပြန်) · မမှန် → 400
    const back = await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { fillStyle: 'solid' },
    });
    assert.equal(back.status, 200);
    assert.equal(back.body.set.style.fillStyle, undefined);
    const bad = await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { fillStyle: 'javascript:alert(1)' },
    });
    assert.equal(bad.status, 400);
    // 🖋 နံပါတ် အထူ — `null` ပေးလျှင် ဖျက် (400 = ပုံမှန် ပြန်ရောက်)
    const wBack = await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { labelWeight: null },
    });
    assert.equal(wBack.status, 200);
    assert.equal(wBack.body.set.style.labelWeight, undefined);
    // ပြန်လည် — အောက် test များ အတွက် hatch အဖြည့် ပြန်ထား
    await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { fillStyle: 'cross' },
    });

    // geojson မထိရ — hash တူရမည် (client cache-bust မလို)
    const after = (await request(port, '/api/plots', { cookie: admin })).body.sets.find((s) => s.id === plot.id);
    assert.equal(after.hash, plot.hash);
  });

  // 🚫 အကွက် ချဲ့လျှင် မပျောက်ရ — zoom ကန့်သတ်ကို **ဖျက်** နိုင်ရမည် (ပြဿနာ 2026-09-29:
  // ထုတ်လုပ်မှုတွင် DagonSeikkan_0 maxZoom 17 · NorthDagon_1 maxZoom 0 ဖြစ်နေသဖြင့် z18 တွင် အကွက် ပျောက်ခဲ့သည်။
  // ယခင် COALESCE က null ကို ချန်ထား၍ UI မှ ဖျက်ခွင့် မရှိခဲ့ · `Number('')` = 0 ကလည်း 0 ဖြစ်စေခဲ့)
  it('🔓 zoom ကန့်သတ် ဖျက်ခြင်း — null/ဗလာ ပေးလျှင် NULL ဖြစ်ရမည် (0 မဖြစ်ရ)', async () => {
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    assert.ok(plot, 'plot layer must exist');
    const patch = (body) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
    });
    const served = async () => (await request(port, '/plots/index.json')).body.sets.find((s) => s.id === plot.id);

    // ① သတ်မှတ် — z ≤ 17 (ထုတ်လုပ်မှု ဒေတာ အတိုင်း)
    assert.equal((await patch({ minZoom: 0, maxZoom: 17 })).status, 200);
    assert.equal((await served()).maxZoom, 17);

    // ② null ဖြင့် ဖျက် — COALESCE က ဖျက်ခွင့် မပေးခဲ့ (max_zoom 17 ကျန်နေခဲ့)
    const cleared = await patch({ maxZoom: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.set.maxZoom, null);
    assert.equal((await served()).maxZoom, null); // index.json ထဲ ဖျက်ပြီး ရောက်ရမည်
    assert.equal((await served()).minZoom, 0); // min မထိ

    // ③ UI input ဗလာ (`''`) ကလည်း ဖျက်သည် — 0 (= အကွက် လုံးဝ မပေါ်) မဖြစ်ရ
    assert.equal((await patch({ minZoom: '' })).status, 200);
    assert.equal((await served()).minZoom, null);

    // ④ min ≤ max စစ် ဆက်လုပ် (min 18 · max 16 → 400)
    assert.equal((await patch({ minZoom: 18, maxZoom: 16 })).status, 400);
  });

  it('🎨 bulk style patch — အကွက် အားလုံး / ရပ်ကွက် အားလုံး / ရွေးထားသူများ ကို တစ်ချက် တည်း ချိန်သည်', async () => {
    const list = (await request(port, '/api/plots', { cookie: admin })).body.sets;
    const plot = list.find((s) => s.kind === 'plot');
    const area = list.find((s) => s.kind === 'area');
    assert.ok(plot && area, 'plot + area layer နှစ်ခုလုံး ရှိရမည်');

    // ① scope=plot — အကွက် layer များသာ ထိ (ရပ်ကွက် မထိ)
    const r1 = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { scope: 'plot', fill: '#0ea5e9', fillStyle: 'd3', fillOpacity: 0.6, labelColor: '#0f172a', labelPx: 14 },
    });
    assert.equal(r1.status, 200);
    assert.ok(r1.body.updated >= 1);
    let idx = await request(port, '/plots/index.json');
    const p1 = idx.body.sets.find((s) => s.id === plot.id);
    const a1 = idx.body.sets.find((s) => s.id === area.id);
    assert.equal(p1.style.fill, '#0ea5e9');
    assert.equal(p1.style.fillStyle, 'd3');
    assert.equal(p1.style.fillOpacity, 0.6);
    assert.equal(p1.style.labelPx, 14);
    assert.equal(a1.style.fillStyle, undefined); // scope=plot — ရပ်ကွက် မထိ

    // ② scope မပါ — အားလုံး။ zoom/labelFields ကို မထိရ (layer တစ်ခုချင်း၏ သဘောသဘာဝ)
    const areaMin = a1.minZoom;
    const r2 = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { fillStyle: 'cross' },
    });
    assert.equal(r2.status, 200);
    idx = await request(port, '/plots/index.json');
    assert.equal(idx.body.sets.find((s) => s.id === area.id).style.fillStyle, 'cross');
    assert.equal(idx.body.sets.find((s) => s.id === area.id).minZoom, areaMin);

    // ③ ids — ရွေးထားသူများသာ ('solid' → ဖျက်)
    const r3 = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { ids: [area.id], fillStyle: 'solid' },
    });
    assert.equal(r3.status, 200);
    idx = await request(port, '/plots/index.json');
    assert.equal(idx.body.sets.find((s) => s.id === area.id).style.fillStyle, undefined);
    assert.equal(idx.body.sets.find((s) => s.id === plot.id).style.fillStyle, 'cross'); // ကျန် layer မထိ

    // ④ အမှား → 400 (မမှန်သည့် အရောင် · ဘာမှ မပါ) · ခွင့်မရှိသူ → 403
    const bad = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { fill: 'javascript:alert(1)' },
    });
    assert.equal(bad.status, 400);
    const none = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: {},
    });
    assert.equal(none.status, 400);
    const forbidden = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, body: { fill: '#000000' },
    });
    assert.ok([401, 403].includes(forbidden.status));

    // ⑤ 🎨 ရွေးချယ်မှု အရောင် **တစ်ခုတည်း** ပို့လျှင် လက်ခံရမည် (scope + selectColor = field ၂ ခု)
    //    ⚠️ မူလ server (APPEARANCE_FIELDS တွင် selectColor မပါ) က body ကို "ပြောင်းလဲရန် တန်ဖိုး မပါပါ"
    //    ဖြင့် ငြင်းခဲ့သည် — 2026-10-06 အသုံးပြုသူ တိုင်ချက် (Admin → အုပ်စု ဖောင် → ရွေးချယ်မှု အရောင်)
    const sel = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { scope: 'plot', selectColor: '#00e5ff' },
    });
    assert.equal(sel.status, 200);
    idx = await request(port, '/plots/index.json');
    assert.equal(idx.body.sets.find((s) => s.id === plot.id).style.selectColor, '#00e5ff');
    assert.notEqual(idx.body.sets.find((s) => s.id === area.id).style.selectColor, '#00e5ff'); // scope=plot — ရပ်ကွက် မထိ
    // ရှာဖွေရေး ရလဒ်တွင်လည်း ပါရမည် (client က ဤအရောင်ဖြင့် အကွက် ဘောင်ခတ်သည်)
    const hits = await request(port, '/plots/search?q=773');
    assert.equal(hits.body.results.find((x) => x.setId === plot.id).selectColor, '#00e5ff');
    // မမှန် အရောင် → 400 (မည်သည့် layer မှ မထိ)
    const selBad = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { scope: 'plot', selectColor: 'cyan' },
    });
    assert.equal(selBad.status, 400);
    assert.equal((await request(port, '/plots/index.json')).body.sets.find((s) => s.id === plot.id).style.selectColor, '#00e5ff');

    // ⑥ ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — **တစ်ခုတည်း** ပို့လည်း
    //    လက်ခံရမည် (APPEARANCE_FIELDS ထဲ ပါရမည်) · scope=plot ဖြစ်သဖြင့် ရပ်ကွက် မထိ
    const sty = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { scope: 'plot', selectStyle: 'dashdot' },
    });
    assert.equal(sty.status, 200);
    const idxSty = await request(port, '/plots/index.json');
    assert.equal(idxSty.body.sets.find((s) => s.id === plot.id).style.selectStyle, 'dashdot');
    assert.notEqual(idxSty.body.sets.find((s) => s.id === area.id).style.selectStyle, 'dashdot');
    // ရှာဖွေရေး ရလဒ်တွင်လည်း ပါရမည် (client က ထို မျဉ်းပုံစံဖြင့် အကွက် ဘောင်ခတ်သည်)
    const hitsSty = await request(port, '/plots/search?q=773');
    assert.equal(hitsSty.body.results.find((x) => x.setId === plot.id).selectStyle, 'dashdot');
    // မမှန် အမည် → 400 (Leaflet ထဲ ကျပန်း dash pattern မရောက်စေရ) · တန်ဖိုး မပြောင်း
    const styBad = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { scope: 'plot', selectStyle: 'wavy' },
    });
    assert.equal(styBad.status, 400);
    assert.equal((await request(port, '/plots/index.json')).body.sets.find((s) => s.id === plot.id).style.selectStyle, 'dashdot');
    // ဗလာ ပို့လျှင် ဖျက် (client က မူလ 'dash' ပြန်ရောက်)
    const styClear = await request(port, '/api/plots/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { scope: 'plot', selectStyle: '' },
    });
    assert.equal(styClear.status, 200);
    assert.equal((await request(port, '/plots/index.json')).body.sets.find((s) => s.id === plot.id).style.selectStyle, undefined);
  });

  it('style patch — အမှား တန်ဖိုးများ → 400 (min>max · အရောင် ပုံစံမမှန် · range ကျော်)', async () => {
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    const patch = (body) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
    });
    assert.equal((await patch({ minZoom: 20, maxZoom: 16 })).status, 400);
    assert.equal((await patch({ fill: 'javascript:alert(1)' })).status, 400);
    assert.equal((await patch({ fillOpacity: 4 })).status, 400);
    assert.equal((await patch({ labelPx: 500 })).status, 400);
    assert.equal((await patch({ labelWeight: 450 })).status, 400); // 100 တစ်ဆင့် မဟုတ်
    assert.equal((await patch({ labelWeight: 'bold' })).status, 400); // ကျပန်း စာသား → CSS မရောက်စေရ
    assert.equal((await patch({ labelWeight: 900 })).status, 200); // အထူဆုံး — လက်ခံရမည်
    assert.equal((await patch({ labelWeight: 400 })).status, 200); // 400 = ပုံမှန် → ဖျက် (index သန့်)
    assert.equal((await patch({})).status, 400); // ဘာမှ မပါ
    // staff → 403 (properties.import မရှိ)
    const r = await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf, body: { fillOpacity: 0.5 },
    });
    assert.equal(r.status, 403);
  });

  // ============================================================
  //  ✍️ POST /api/plots/manual — ကွက်တစ်ကွက်ချင်း ဆွဲထားသည့် အကွက်များ
  //     (leaflet-draw edit + save — QGIS မလိုတော့)
  // ============================================================
  it('manual — admin မှ ဆွဲထားသည့် အကွက်များ သိမ်း (dry → သိမ်း → index.json + geojson) · staff → 403', async () => {
    const parcels = [
      { lot: 'M-1', polygon: { type: 'Polygon', coordinates: [[[96.2530, 16.8370], [96.2536, 16.8370], [96.2536, 16.8375], [96.2530, 16.8375], [96.2530, 16.8370]]] }, ward: '59' },
      { lot: 'M-2', polygon: { type: 'Polygon', coordinates: [[[96.2536, 16.8370], [96.2542, 16.8370], [96.2542, 16.8375], [96.2536, 16.8375], [96.2536, 16.8370]]] } },
    ];
    const both = (body, who = { cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf }) =>
      request(port, '/api/plots/manual', { method: 'POST', ...who, body });

    // staff → 403
    assert.equal((await both({ parcels }, { cookie: staff, csrfCookie: staffCsrf, csrfHeader: staffCsrf })).status, 403);

    // dry — DB မထိ
    const dry = await both({ parcels, name: 'e2e-manual', dry: 1 });
    assert.equal(dry.status, 200);
    assert.equal(dry.body.preview, true);
    assert.equal(dry.body.count, 2);
    assert.deepEqual(dry.body.sample, ['M-1']);
    const before = await request(port, '/api/plots', { cookie: admin });
    assert.ok(!before.body.sets.some((s) => s.id === 'e2e-manual'), 'dry သည် DB မထိရ');

    // တကယ် သိမ်း
    const saved = await both({ parcels, name: 'e2e-manual', label: 'ဆွဲထားသည့် ကွက်များ' });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.set.id, 'e2e-manual');
    assert.equal(saved.body.set.count, 2);
    assert.equal(saved.body.set.kind, 'plot');

    // index.json + geojson ကျွေးရမည် (PlotsLayer ဖြင့် ပြနိုင်ရန်)
    const idx = await request(port, '/plots/index.json');
    const set = idx.body.sets.find((s) => s.id === 'e2e-manual');
    assert.ok(set, 'manual layer must be served');
    assert.equal(set.labelField, 'Plot_No');
    const gj = await request(port, '/plots/e2e-manual.geojson');
    assert.equal(gj.status, 200);
    assert.equal(gj.body.features.length, 2);
    assert.deepEqual(gj.body.features[0].properties, { Plot_No: 'M-1', Ward: '59' });
    assert.equal(gj.body.features[1].properties.Ward, undefined);

    // နာမည် ထပ်လျှင် `-2` — အဟောင်း မပျောက်
    const again = await both({ parcels, name: 'e2e-manual' });
    assert.equal(again.status, 200);
    assert.equal(again.body.set.id, 'e2e-manual-2');

    // အမှား — နံပါတ် ထပ် · parcels ဗလာ
    const dup = await both({ parcels: [parcels[0], { ...parcels[1], lot: 'M-1' }], name: 'e2e-manual-dup' });
    assert.equal(dup.status, 400);
    assert.match(dup.body.error, /ထပ်နေ/);
    assert.equal((await both({})).status, 400);

    // ဆာဗာ သန့်ရှင်းရေး
    for (const id of ['e2e-manual', 'e2e-manual-2']) {
      await request(port, `/api/plots/${id}`, { method: 'DELETE', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf });
    }
  });

  // 🎨 QGIS export ထဲ ရွေးချယ်မှု အရောင် မပါသဖြင့် `style = EXCLUDED.style` က ဖျက်ပစ်မည် —
  // Admin က တစ်ခါ ချိန်ထားလျှင် export အသစ် ပြန်တင်လည်း ဆက်ထိန်းရမည် (မဟုတ်လျှင် “ချိန်ပြီး ပြန်ပျောက်”)
  it('🎨 ရွေးချယ်မှု အရောင် — QGIS export ပြန်တင်လျှင် မပျောက်ရ', async () => {
    // ⚠️ အပေါ် manual test က saveRows (layer အားလုံး အစားထိုး) ဖြင့် သိမ်း/ဖျက်သဖြင့် DB ဗလာ — ပြန်သွင်း
    const imp0 = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: zipForm(await leafletZip()),
    });
    assert.equal(imp0.status, 200);
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    assert.ok(plot, 'plot layer must exist');
    const patch = (body) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
    });
    const served = async () => (await request(port, '/plots/index.json')).body.sets.find((s) => s.id === plot.id);

    assert.equal((await patch({ selectColor: '#ff00ff', labelWeight: 700, selectStyle: 'solid' })).status, 200);
    assert.equal((await served()).style.selectColor, '#ff00ff');
    assert.equal((await served()).style.labelWeight, 700);
    // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type) လည်း QGIS export ထဲ မပါ — ဆက်ထိန်းရမည် (2026-10-13)
    assert.equal((await served()).style.selectStyle, 'solid');

    // တူညီသည့် export ကို ပြန်တင်သည် (layer id မပြောင်း) — QGIS style အတိုင်း ပြန်ချိန်သော်လည်း
    // selectColor · labelWeight (QGIS export ထဲ မပါသည့် app ချိန်ညှိချက်များ) ကို ဆက်ထိန်းရမည်
    const imp = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: zipForm(await leafletZip()),
    });
    assert.equal(imp.status, 200);
    const after = await served();
    assert.equal(after.style.selectColor, '#ff00ff');
    assert.equal(after.style.labelWeight, 700); // 🖋 နံပါတ် အထူ လည်း ဆက်ထိန်း
    assert.equal(after.style.selectStyle, 'solid'); // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ လည်း ဆက်ထိန်း
    assert.equal(after.style.fill, 'rgba(15,225,0,0.807843137254902)'); // style က QGIS အတိုင်း ပြန်ချိန်
  });

  // 🎨 styleFrom — ပြန်တင်လျှင် **APP မှာ ချိန်ထားသည့် အရောင်/ပုံစံ အားလုံး** ဆက်သုံးမည် (သို့)
  // QGIS export ထဲက အရောင် အတိုင်း ပြောင်းမည် — client အကြိုပြ ကဒ်၏ ခလုတ် ၂ ခု (2026-10-06 တောင်းဆိုချက်)
  it('🎨 styleFrom=app — ပြန်တင်လျှင် APP ချိန်ထားသည့် အရောင် ဆက်သုံး · qgis ဖြင့် QGIS အရောင် ပြန်', async () => {
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    assert.ok(plot, 'plot layer must exist');
    const patch = (body) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
    });
    const reimport = async (extra) => request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: zipForm(await leafletZip(), extra),
    });
    const served = async () => (await request(port, '/plots/index.json')).body.sets.find((s) => s.id === plot.id);

    // Admin က APP panel တွင် အပြာ + cross pattern + ရွေးချယ်မှု အရောင် + zoom ချိန်ထားသည်
    assert.equal((await patch({ fill: '#2563eb', fillStyle: 'cross', selectColor: '#00ffff', selectStyle: 'dashdot', minZoom: 12 })).status, 200);
    assert.equal((await served()).minZoom, 12, 'patched zoom must be visible before reimport');

    // ① preview (dry=1, styleFrom=app) — အကြိုပြက **တကယ် သိမ်းမည့် style** (APP) ပြရမည်
    const dry = await reimport({ dry: '1', styleFrom: 'app' });
    assert.equal(dry.status, 200);
    const drySet = dry.body.sets.find((s) => s.id === plot.id);
    assert.equal(drySet.style.fill, '#2563eb', 'preview must show the kept app style');
    assert.equal(drySet.styleKept, true);
    assert.equal(drySet.minZoom, 12, 'preview must show the KEPT app zoom (not the QGIS zoom)');
    assert.equal(drySet.zoomKept, true);

    // ② တကယ် တင် (styleFrom=app) — QGIS မှာ အစိမ်း ဆွဲထားသော်လည်း APP အပြာ ဆက်ရမည်
    const imp = await reimport({ styleFrom: 'app' });
    assert.equal(imp.status, 200);
    const after = await served();
    assert.equal(after.style.fill, '#2563eb');
    assert.equal(after.style.fillStyle, 'cross');
    assert.equal(after.style.selectColor, '#00ffff');
    assert.equal(after.style.selectStyle, 'dashdot');
    assert.equal(after.minZoom, 12, 'APP ချိန်ထားသည် zoom must survive reimport with styleFrom=app');

    // ③ styleFrom='qgis' — QGIS အရောင် ပြန်ချိန် (selectColor သာ ဆက်ထိန်း — export ထဲ မပါသဖြင့်)
    const imp2 = await reimport({ styleFrom: 'qgis' });
    assert.equal(imp2.status, 200);
    const after2 = await served();
    assert.equal(after2.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(after2.style.fillStyle, undefined);
    assert.equal(after2.style.selectColor, '#00ffff');
    assert.equal(after2.style.selectStyle, 'dashdot'); // ✏️ selectColor ကဲ့သို့ ဆက်ထိန်း
    assert.equal(after2.minZoom, 17, 'zoomFrom=app → QGIS zoom ပြန်ချိန် ရမည်');

    // ④ styleFrom မပို့ (ပုံသေ) — ယခင် အပြုအမူ (QGIS အတိုင်း) ထိန်းသိမ်းရမည် (zoom လည်း)
    const imp3 = await reimport({});
    assert.equal(imp3.status, 200);
    assert.equal((await served()).style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal((await served()).minZoom, 17, 'ပုံသေ (no styleFrom) — QGIS zoom ပြန်ဝင်ရမည်');
  });

  it('style patch — မရှိသော layer → 404', async () => {
    const r = await request(port, '/api/plots/no-such-layer/style', {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { fillOpacity: 0.5 },
    });
    assert.equal(r.status, 404);
  });

  // ============================================================
  //  🏷 label ကော်လံ ရွေးချယ်ခြင်း — Plot No · Ward · အကျယ် (Size)
  //     · GET /api/plots က ရွေးနိုင်သည့် ကော်လံ စာရင်း (နမူနာ တန်ဖိုးဖြင့်) ပြန်ရမည်
  //     · PATCH labelFields → index.json → client ၏ label စာသား
  // ============================================================
  it('GET /api/plots — ရွေးနိုင်သည့် ကော်လံ စာရင်း (နမူနာ တန်ဖိုးဖြင့်) ပြန်ပေးသည်', async () => {
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    assert.ok(Array.isArray(plot.fields), 'fields array must be present');
    assert.ok(plot.fields.length > 0, 'at least one selectable column');
    const keys = plot.fields.map((f) => f.key);
    assert.ok(keys.includes('Plot_No'), `Plot_No must be selectable (got ${keys.join(',')})`);
    // parser ဖည့်သည့် ကော်လံ တူ (lot) — ကော်လံ အစစ် ရှိလျှင် မပြရ
    assert.ok(!keys.includes('lot'), 'duplicate lot column must be hidden');
    assert.equal(keys[0], 'Plot_No'); // အကွက် နံပါတ် ရှေးဆုံး
    assert.equal(plot.fields[0].sample, '773');
    assert.equal(plot.labelFields, null); // မရွေးရသေး
  });

  it('style patch — labelFields (Plot No + အကျယ်) → index.json ထဲ ရောက် · ဖျက်လျှင် ပြန် null', async () => {
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    const patch = (body) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
    });

    const r = await patch({ labelFields: ['Plot_No', '__area_sqft'] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.set.labelFields, ['Plot_No', '__area_sqft']);

    const idx = await request(port, '/plots/index.json');
    const served = idx.body.sets.find((s) => s.id === plot.id);
    assert.deepEqual(served.labelFields, ['Plot_No', '__area_sqft']);

    // labelFields တစ်ခုတည်း ပေးလျှင်လည်း အလုပ်လုပ်ရမည် (style/zoom မထိ)
    const one = await patch({ labelFields: ['Plot_No'] });
    assert.deepEqual(one.body.set.labelFields, ['Plot_No']);
    assert.equal(one.body.set.style.fill, served.style.fill); // style မထိ

    // ဖျက်လျှင် → import ချိန် ကော်လံ တစ်ခုတည်း (null)
    const cleared = await patch({ labelFields: null });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.body.set.labelFields, null);
    const idx2 = await request(port, '/plots/index.json');
    assert.equal(idx2.body.sets.find((s) => s.id === plot.id).labelFields, null);
  });

  it('style patch — QGIS ၏ rgba (alpha `1.0`) ကို ပြန်ပို့လျှင် လက်ခံရမည် (round trip)', async () => {
    // QGIS/qgis2web က `rgba(0,255,6,1.0)` ဟု ထုတ်သည် — UI/API က ထိုတန်ဖိုးကို ပြန်ပို့ရသည်
    // (alpha ပုံစံ `1.0` ကို regex က ငြင်းလျှင် Admin "မူလ အရောင်အတိုင်း ပြန်" လုပ်လို့ မရဘဲ 400 တက်သည်)
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    const r = await request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf,
      body: { fill: 'rgba(0,255,6,1.0)', fillOpacity: 0.6, stroke: 'rgba(21,150,21,1.0)', weight: 1 },
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.set.style.fill, 'rgba(0,255,6,1.0)');
    assert.equal(r.body.set.style.fillOpacity, 0.6);
    assert.equal(r.body.set.style.stroke, 'rgba(21,150,21,1.0)');
    // မှားသည့် alpha (`1.5`) နှင့် အခြား ပုံစံများ ကျန်ရမည်
    const bad = (fill) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body: { fill },
    });
    assert.equal((await bad('rgba(0,255,6,1.5)')).status, 400); // alpha > 1
    assert.equal((await bad('rgb(0,255)')).status, 400); // channel မပြည့်
    assert.equal((await bad('rgb(0,255,6,0.5,9)')).status, 400); // channel ပို
    assert.equal((await bad('url(#x)')).status, 400);
  });

  it('style patch — labelFields အမှား (array မဟုတ် · ပုံစံမမှန် · ၄ ခု ကျော် · ၅ ခု) → 400', async () => {
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    const patch = (body) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
    });
    assert.equal((await patch({ labelFields: 'Plot_No' })).status, 400);
    assert.equal((await patch({ labelFields: ['<img src=x onerror=alert(1)>'] })).status, 400);
    assert.equal((await patch({ labelFields: ['a', 'b', 'c', 'd', 'e'] })).status, 400);
    assert.equal((await patch({ labelField: '<b>Ward</b>' })).status, 400);
    // အထက်က အမှား အားလုံး ပြီးလျှင်လည်း layer သည် မူလအတိုင်း ရှိရမည်
    const after = (await request(port, '/api/plots', { cookie: admin })).body.sets.find((s) => s.id === plot.id);
    assert.equal(after.labelFields, null);
  });

  // ============================================================
  //  🏷 PATCH /api/plots/:id/style — `label` (layer အမည်) ပြောင်းခြင်း
  //     (QGIS မှ ပါလာသည့် "DagonSeikkan_2" ကဲ့သို့ အမည်ကို Admin က လိုသလို ပြောင်းနိုင်ရန်)
  // ============================================================
  it('🏷 layer rename — အမည် ပြောင်း၍ index.json/စာရင်း တွင် ပြ · set_id/အကွက် ဒေတာ မ ပျက် · ဗလာ/ရှည် → 400', async () => {
    // DB ဗလာ ဖြစ်နိုင်သဖြင့် ပြန်သွင်း (အပေါ် test များက ဖျက်ခဲ့သည်)
    const imp = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form: zipForm(await leafletZip()),
    });
    assert.equal(imp.status, 200);
    const list = await request(port, '/api/plots', { cookie: admin });
    const plot = list.body.sets.find((s) => s.kind === 'plot');
    assert.ok(plot, 'plot layer must exist');
    const patch = (body) => request(port, `/api/plots/${encodeURIComponent(plot.id)}/style`, {
      method: 'PATCH', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, body,
    });

    // ပတ်လည် နေရာလွတ် · ထပ်နေသော နေရာလွတ် → ချုံ့ပြီး သိမ်း
    const r = await patch({ label: '  မြောက်ဒဂုံ  အကွက် (၃၈၆)  ' });
    assert.equal(r.status, 200);
    assert.equal(r.body.set.label, 'မြောက်ဒဂုံ အကွက် (၃၈၆)');

    // မြေပုံ ဖတ်သည့် index.json — အမည် အသစ် ရောက်ရမည် (legend/စာရင်း)
    const idx = await request(port, '/plots/index.json');
    assert.equal(idx.body.sets.find((s) => s.id === plot.id).label, 'မြောက်ဒဂုံ အကွက် (၃၈၆)');
    // Admin စာရင်း — အမည် အသစ် · set_id/အရေအတွက် မူလအတိုင်း
    const after = (await request(port, '/api/plots', { cookie: admin })).body.sets.find((s) => s.id === plot.id);
    assert.equal(after.label, 'မြောက်ဒဂုံ အကွက် (၃၈၆)');
    assert.equal(after.id, plot.id);
    assert.equal(after.count, plot.count);

    // အမှား — ဗလာ · နေရာလွတ်သာ · ၈၀ စာလုံး ကျော်
    assert.equal((await patch({ label: '' })).status, 400);
    assert.equal((await patch({ label: '   ' })).status, 400);
    assert.equal((await patch({ label: 'x'.repeat(81) })).status, 400);
    // အမှား ပြီးလျှင်လည်း အမည် မူလ (အသစ်) အတိုင်း ရှိရမည် — တစ်ဝက် တစ်ပြတ် မ ဖြစ်ရ
    assert.equal((await request(port, '/api/plots', { cookie: admin })).body.sets.find((s) => s.id === plot.id).label, 'မြောက်ဒဂုံ အကွက် (၃၈၆)');

    // နောက် test များ မထိရ — အမည် မူလအတိုင်း ပြန်ထား
    assert.equal((await patch({ label: plot.label })).status, 200);
  });
  // 🗂️ နောက်ဆုံးတွင်သာ — folder import က အဟောင်း layer အားလုံးကို အစားထိုးသဖြင့်
  // ဤ test ကို အပေါ်သို့ ရွှေ့လျှင် ကျန် test များ၏ layer များ ပျက်မည်။
  it('folder upload (files field) — layers.js နှင့် styles ဖိုင်များဖြင့် အလုပ်လုပ်သည်', async () => {
    const form = new FormData();
    form.append('files', new Blob([LAYERS_JS]), 'q/layers/layers.js');
    form.append('files', new Blob([varJs('DagonSeikkangrid_1', PLOT_GEOJSON)]), 'q/layers/DagonSeikkangrid_1.js');
    form.append('files', new Blob([STYLE_PLOT]), 'q/styles/DagonSeikkangrid_1_style.js');
    const r = await request(port, '/api/plots/import', {
      method: 'POST', cookie: admin, csrfCookie: adminCsrf, csrfHeader: adminCsrf, form,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.plots, 1);
    // ⚠️ ဖိုဒါ တင်လျှင် **နှိုင်းရ path** (`q/styles/…` · `q/layers/layers.js`) မပျောက်ရ —
    // multer ၏ ပုံသေ `preservePath: false` က ဖိုဒါကို ဖျက်လိုက်သဖြင့် အရောင်/zoom ဆုံးရှုံးခဲ့သည်။
    const olPlot = r.body.sets.find((s) => s.kind === 'plot');
    assert.equal(olPlot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(olPlot.style.stroke, 'rgba(27,197,27,1.0)');
    assert.equal(olPlot.minZoom, 17); // layers/layers.js ၏ maxResolution 1.4 မှ
    // ⚠️ 2026-10-30 အပြုအမူ (CODE-CHANGELOG) — import အသစ်က အဟောင်း layer အားလုံးကို
    // အစားထိုးသည် (export root မတူလည်း) ⇒ ဖိုဒါ တင်ပြီးနောက် ၎င်း၏ layer ၁ ခုသာ ကျန်ရမည်
    const list = await request(port, '/api/plots', { cookie: admin });
    assert.equal(list.body.sets.length, 1);
    assert.ok(!list.body.sets.some((s) => s.kind === 'area'), 'အဟောင်း area layer ကျန်မနေရ');
  });

});
