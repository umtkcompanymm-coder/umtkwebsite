// ============================================================
//  🗺 QGIS/qgis2web export → App မြေပုံ layer — parser tests
//  (lib/qgisExport.js — pure · node:test)
//
//  စစ်သည့် အချက်များ —
//   · qgis2web ၏ `var json_X = {…};` / layers.js / style.js format များ ဖတ်နိုင်မှု
//   · QGIS အရောင်/label/zoom တန်ဖိုးများ **အတိအကျ** ရောက်လာမှု (real export တန်ဖိုးများဖြင့်)
//   · Plot_No ⇄ Ward ကွဲပြားမှု (kind: plot/area · id suffix)
//   · point/line layer ချန်လှပ်မှု · duplicate point ရှင်းလင်းမှု · ring ပိတ်မှု
//   · zip bomb/abuse caps (MAX_ENTRIES · MAX_FEATURES) · ဖိုင် မရှိပါက သတိပေးချက်
//   · toIndexPayload — client `/plots/index.json` format (PlotsLayer ဖတ်သည့် အတိုင်း)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseQgisExport,
  readGeoJsonLike,
  readStyle,
  readLayersJs,
  readIndexHtml,
  readQgisCss,
  labelFieldOf,
  cleanRing,
  cleanGeometry,
  zoomForResolution,
  minZoomFor,
  maxZoomFor,
  slug,
  toIndexPayload,
  MAX_ENTRIES,
  MAX_FEATURES,
  COORD_DIGITS,
} from '../src/lib/qgisExport.js';

// qgis2web export အားလုံးကို ထည့်ထားသည့် zip ဖိုင် (အရင်ပြင်ဘက်မှာ ရှိသည်) —
// test များတွင် ဖိုင်အားလုံးကို ထည့်ထားသည့် object ဖြင့် အစားထိုးထားသည်
const RES_Z0 = 156543.03392804097;

// တကယ့် export (qgis2web_2026_09_23) ထဲက တန်ဖိုးများ — drift ဖမ်းရန် pin
const REAL_STYLE_JS = `var size = 0;
var placement = 'point';
function classes(feature, variable, value) {
  return [true];
}
var style_DagonSeikkangrid_1 = {
  "Point": [],
  "Line": [],
  "Polygon": [new ol.style.Style({
    stroke: new ol.style.Stroke({color: 'rgba(27,197,27,1.0)', lineDash: null, lineCap: 'butt', lineJoin: 'miter', width: 0.988}),
    fill: new ol.style.Fill({color: 'rgba(15,225,0,0.807843137254902)'})
  })]
};
var textStyleCache = {}
var labelText = String(feature.get("Plot_No"));
var labelFont = "13.0px \\'Open Sans\\', sans-serif";
var labelFill = "#323232";
var bufferColor = "#fafafa";
var bufferWidth = 3.0;
var offsetX = 0;
var offsetY = 0;
var placement = 'point';
var textAlign = 'center';`;

const REAL_WARD_STYLE_JS = `var style_Wards_2 = {
  "Polygon": [new ol.style.Style({
    stroke: new ol.style.Stroke({color: 'rgba(25,25,183,1.0)', width: 0.988}),
    fill: new ol.style.Fill({color: 'rgba(27,155,255,0.6666666666666667)'})
  })]
};
var labelText = String(feature.get("Ward"));
var labelFont = "130.0px \\'Cambria\\', serif";
var labelFill = "#0091ca";
var haloColor = "#fafafa";
var haloWidth = 3;`;

const REAL_LAYERS_JS = `var baseLayers = [];
var lyr_DagonSeikkangrid_1 = new ol.layer.Vector({
  opacity: 1,
  source: new ol.source.Vector(),
  style: style_DagonSeikkangrid_1,
  title: '<img src="images/dbs.png" /> DagonSeikkangrid',
  filters: [],
  timeInfo: null,
  isBaseLayer: false,
  visible: true,
  maxResolution: 1.4002046010330224
});
lyr_DagonSeikkangrid_1.set('fieldLabels', {'Plot_No': 'no label'});
var lyr_Wards_2 = new ol.layer.Vector({
  opacity: 1,
  source: new ol.source.Vector(),
  style: style_Wards_2,
  title: '<img src="images/wrd.png" /> Wards',
  isBaseLayer: false,
  visible: true,
  minResolution: 1.4002046010330224
});
lyr_Wards_2.set('fieldLabels', {'Ward': 'Ward'});`;

// Dagon Seikkan (ရန်ကုန်) အနီး — တကယ့် bbox
const PLOT_773 = {
  type: 'Feature',
  properties: { Plot_No: 773 },
  geometry: { type: 'Polygon', coordinates: [[[96.253913, 16.839554], [96.254096, 16.839554], [96.254096, 16.839805], [96.253913, 16.839805], [96.253913, 16.839554]]] },
};
const WARD_59 = {
  type: 'Feature',
  properties: { Ward: '59 Ward' },
  geometry: { type: 'Polygon', coordinates: [[[96.2520, 16.8350], [96.2563, 16.8350], [96.2563, 16.8402], [96.2520, 16.8402], [96.2520, 16.8350]]] },
};

const js = (name, body) => `var json_${name} = ${JSON.stringify({ type: 'FeatureCollection', name, features: body.features })};`;

/** တကယ့် export ပုံစံ — files entries */
function sampleEntries({ withLayersJs = true } = {}) {
  const entries = [
    { path: 'export/layers/DagonSeikkangrid_1.js', text: js('DagonSeikkangrid_1', { features: [PLOT_773] }) },
    { path: 'export/styles/DagonSeikkangrid_1_style.js', text: REAL_STYLE_JS },
    { path: 'export/layers/Wards_2.js', text: js('Wards_2', { features: [WARD_59] }) },
    { path: 'export/styles/Wards_2_style.js', text: REAL_WARD_STYLE_JS },
  ];
  if (withLayersJs) entries.push({ path: 'export/layers/layers.js', text: REAL_LAYERS_JS });
  return entries;
}

describe('zoomForResolution — QGIS meter/px ↔ Leaflet zoom', () => {
  it('zoom 0 တွင် RES_Z0 ပြန်သည် (equator)', () => {
    assert.equal(zoomForResolution(RES_Z0, 0), 0);
  });
  it('Dagon Seikkan lat တွင် 1.4002 m/px → zoom 17 (QGIS maxResolution)', () => {
    const z = zoomForResolution(1.4002046010330224, 16.8377);
    assert.equal(Math.round(z), 17);
  });
  it('မမှန်သော တန်ဖိုး → null', () => {
    assert.equal(zoomForResolution(0, 16), null);
    assert.equal(zoomForResolution(null, 16), null);
  });
  it('min/maxZoom helpers — ceil/floor', () => {
    assert.equal(minZoomFor(1.4002046010330224, 16.8377), 17);
    assert.equal(maxZoomFor(1.4002046010330224, 16.8377), 16); // 16.99… → 16
    assert.equal(minZoomFor(null, 10), null);
  });
});

describe('qgis2web စာသား format ဖတ်ခြင်း', () => {
  it('`var json_X = {…};` → GeoJSON object', () => {
    const gj = readGeoJsonLike(js('L', { features: [] }));
    assert.equal(gj.type, 'FeatureCollection');
  });
  it('ရိုးရိုး GeoJSON စာသားလည်း ဖတ်နိုင်', () => {
    const gj = readGeoJsonLike(JSON.stringify({ type: 'FeatureCollection', features: [] }));
    assert.deepEqual(gj.features, []);
  });
  it('readStyle — QGIS အရောင်/label တန်ဖိုးများ အတိအကျ', () => {
    const s = readStyle(REAL_STYLE_JS);
    assert.equal(s.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(s.stroke, 'rgba(27,197,27,1.0)');
    assert.ok(Math.abs(s.weight - 0.988) < 1e-9);
    assert.equal(s.labelFrom, 'Plot_No');
    assert.equal(s.labelFont, "13.0px \\'Open Sans\\', sans-serif");
    assert.equal(s.labelColor, '#323232');
    assert.equal(s.haloColor, '#fafafa');
    assert.equal(s.haloWidth, 3);
    assert.equal(s.textAlign, 'center');
  });
  it('readLayersJs — maxResolution/minResolution/fieldLabels/visible', () => {
    const m = readLayersJs(REAL_LAYERS_JS);
    assert.ok(m.DagonSeikkangrid_1);
    assert.ok(Math.abs(m.DagonSeikkangrid_1.maxResolution - 1.4002046010330224) < 1e-12);
    assert.equal(m.DagonSeikkangrid_1.minResolution, null);
    assert.deepEqual(m.DagonSeikkangrid_1.fieldLabels, { Plot_No: 'no label' });
    assert.equal(m.DagonSeikkangrid_1.visible, true);
    assert.equal(m.Wards_2.fieldLabels.Ward, 'Ward');
    assert.ok(Math.abs(m.Wards_2.minResolution - 1.4002046010330224) < 1e-12);
  });
});

describe('cleanRing / cleanGeometry', () => {
  it('ထပ်နေသော အစက်များ ဖယ် + ring ပိတ်', () => {
    const ring = cleanRing([[1, 2], [1, 2], [3, 4], [1, 2]]);
    assert.deepEqual(ring, [[1, 2], [3, 4], [1, 2]]);
  });
  it('ပုံသေအားဖြင့် 5 ဒသမ ချုံ့ (~1.1 m — payload ပေါ့ရန်)', () => {
    const ring = cleanRing([[96.123456789, 16.123456789], [96.2, 16.2], [96.123456789, 16.123456789]]);
    assert.equal(ring[0][0], 96.12346);
    assert.equal(ring[0][1], 16.12346);
  });
  it('digits ကို ကိုယ်တိုင် ပေးလျှင် ထိုအတိုင်း ချုံ့ (ဟောင်း 6dp လိုအပ်သူများအတွက်)', () => {
    const ring = cleanRing([[96.123456789, 16.123456789], [96.2, 16.2], [96.123456789, 16.123456789]], 6);
    assert.equal(ring[0][0], 96.123457);
  });
  it('Polygon/MultiPolygon သာ လက်ခံ — Point/LineString → null', () => {
    assert.equal(cleanGeometry({ type: 'Point', coordinates: [1, 2] }), null);
    assert.equal(cleanGeometry({ type: 'LineString', coordinates: [[1, 2], [3, 4]] }), null);
    assert.ok(cleanGeometry({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }));
    assert.ok(cleanGeometry({ type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] }));
  });
});

describe('parseQgisExport — qgis2web export တစ်ခုလုံး', () => {
  const { sets, warnings } = parseQgisExport(sampleEntries());

  it('layer ၂ ခု — plot + area', () => {
    assert.equal(sets.length, 2);
    const plot = sets.find((s) => s.kind === 'plot');
    const area = sets.find((s) => s.kind === 'area');
    assert.ok(plot && area);
    assert.equal(plot.id, 'dagonseikkangrid-1'); // plot — suffix မပါ
    assert.equal(area.id, 'wards-2-area'); // area — `-area` suffix
    assert.deepEqual(warnings, []);
  });

  it('QGIS အရောင်/label/zoom အတိအကျ ရောက်လာသည်', () => {
    const plot = sets.find((s) => s.kind === 'plot');
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(plot.style.stroke, 'rgba(27,197,27,1.0)');
    assert.equal(plot.labelField, 'Plot_No');
    assert.equal(plot.sampleLabel, '773');
    assert.equal(plot.minZoom, 17); // maxResolution 1.4002 → z ≥ 17
    assert.equal(plot.maxZoom, null);
    const area = sets.find((s) => s.kind === 'area');
    assert.equal(area.style.fill, 'rgba(27,155,255,0.6666666666666667)');
    assert.equal(area.labelField, 'Ward');
    assert.equal(area.sampleLabel, '59 Ward');
    assert.equal(area.minZoom, null);
    assert.equal(area.maxZoom, 16); // minResolution 1.4002 → z ≤ 16
  });

  it('feature data — lot normalize + bbox + hash + geojson', () => {
    const plot = sets.find((s) => s.kind === 'plot');
    assert.equal(plot.count, 1);
    // bbox သည် ချုံ့ပြီး coordinate (5dp) မှ တွက်သည် — သိမ်းထားသည့် ဒေတာနှင့် တူညီရမည်
    assert.deepEqual(plot.bbox, [16.83955, 96.25391, 16.8398, 96.2541]);
    assert.ok(plot.hash.length === 10);
    const gj = JSON.parse(plot.geojson);
    assert.equal(gj.features[0].properties.lot, '773');
    assert.equal(gj.features[0].properties.Plot_No, 773);
    assert.equal(gj.features[0].geometry.coordinates[0].length, 5);
  });

  it('layers.js မပါလျှင်လည်း zoom အားလုံး (null) ဖြင့် အလုပ်လုပ်သည်', () => {
    const { sets: s2 } = parseQgisExport(sampleEntries({ withLayersJs: false }));
    assert.equal(s2.length, 2);
    for (const s of s2) { assert.equal(s.minZoom, null); assert.equal(s.maxZoom, null); }
  });

  it('`name`/`label` option — id/label အစားထိုး (မြန်မာ ဖိုင်နာမည် အတွက်)', () => {
    const { sets: s2 } = parseQgisExport(sampleEntries(), { name: 'ဒဂုံဆိပ်ကမ်း', label: 'ဒဂုံ အကွက်များ' });
    const plot = s2.find((s) => s.kind === 'plot');
    assert.equal(plot.id, 'ဒဂုံဆိပ်ကမ်း');
    assert.equal(plot.label, 'ဒဂုံ အကွက်များ');
    assert.equal(s2.find((s) => s.kind === 'area').id, 'ဒဂုံဆိပ်ကမ်း-area');
  });

  it('point layer → သတိပေးချက် + ချန်', () => {
    const pointLayer = { path: 'x/layers/Points_3.js', text: js('Points_3', { features: [{ type: 'Feature', properties: { n: 1 }, geometry: { type: 'Point', coordinates: [96.25, 16.84] } }] }) };
    const r = parseQgisExport([...sampleEntries(), pointLayer]);
    assert.equal(r.sets.length, 2);
    assert.ok(r.warnings.some((w) => w.includes('Points_3')));
  });

  it('ဖိုင် မှားနေလျှင် — warning + ကျန်များ ဆက်', () => {
    const broken = { path: 'x/layers/Bad_1.js', text: 'var json_Bad_1 = { broken' };
    const r = parseQgisExport([...sampleEntries(), broken]);
    assert.equal(r.sets.length, 2);
    assert.ok(r.warnings.some((w) => w.includes('Bad_1')));
  });

  it('layer ဖိုင် လုံးဝ မရှိ → သတိပေးချက် + sets ၀', () => {
    const r = parseQgisExport([{ path: 'x/images/a.png', text: 'x' }]);
    assert.deepEqual(r.sets, []);
    assert.ok(r.warnings.length);
  });

  it('MAX_FEATURES — layer တစ်ခုလျှင် 20,000 (payload အလေးချိန် ကာ)', () => {
    assert.equal(MAX_FEATURES, 20000);
    assert.equal(COORD_DIGITS, 5);
  });

  it('feature cap ကျော်လျှင် layer ကို ချန်လှပ် (တိတ်တဆိတ် ဖြတ်မချပါ)', () => {
    const many = Array.from({ length: MAX_FEATURES + 1 }, (_, i) => ({
      type: 'Feature',
      properties: { Plot_No: i },
      geometry: { type: 'Polygon', coordinates: [[[96.25, 16.83], [96.2501, 16.83], [96.2501, 16.8301], [96.25, 16.83]]] },
    }));
    const r = parseQgisExport([{ path: 'x/layers/Big_9.js', text: js('Big_9', { features: many }) }]);
    assert.deepEqual(r.sets, []);
    assert.ok(r.warnings.some((w) => w.includes('Big_9') && w.includes(String(MAX_FEATURES))));
  });

  it('import ချိန်တွင် coordinate ကို 5 ဒသမသို့ ချုံ့ပြီး သိမ်းသည်', () => {
    const precise = {
      type: 'Feature',
      properties: { Plot_No: 1 },
      geometry: { type: 'Polygon', coordinates: [[[96.253913123, 16.839554987], [96.254096111, 16.839554222], [96.254096333, 16.839805444], [96.253913123, 16.839554987]]] },
    };
    const { sets: s2 } = parseQgisExport([{ path: 'x/layers/Precise_1.js', text: js('Precise_1', { features: [precise] }) }]);
    const gj = JSON.parse(s2[0].geojson);
    assert.deepEqual(gj.features[0].geometry.coordinates[0][0], [96.25391, 16.83955]);
    const decimals = (n) => (String(n).split('.')[1] || '').length;
    for (const [lng, lat] of gj.features[0].geometry.coordinates[0]) {
      assert.ok(decimals(lng) <= COORD_DIGITS, `lng ${lng} 5dp ထက် ပိုတိတိကျကျ`);
      assert.ok(decimals(lat) <= COORD_DIGITS, `lat ${lat} 5dp ထက် ပိုတိတိကျကျ`);
    }
  });

  it('MAX_ENTRIES export ရှိသည် (route မှ သုံးသည်)', () => {
    assert.ok(MAX_ENTRIES > 0);
  });
});

// ============================================================
//  🍃 qgis2web **Leaflet** export — အရောင်/label/zoom သည် index.html ထဲသာ
//  (`data/<name>.js` ထဲ data · `styles/`·`layers/` ဖိုဒါ လုံးဝ မရှိ)
//  + vendored js (leaflet · labelgun · rbush …) များကို တိတ်ဆိတ်စွာ ကျော်ရမည်
// ============================================================
const LP_STYLE_PLOT = `function style_DagonSeikkangrid_1_0() {
return {
pane: 'pane_DagonSeikkangrid_1',
opacity: 1,
color: 'rgba(27,197,27,1.0)',
dashArray: '',
lineCap: 'butt',
lineJoin: 'miter',
weight: 0.988,
fill: true,
fillOpacity: 1,
fillColor: 'rgba(15,225,0,0.807843137254902)'
}
}`;

const LP_STYLE_WARD = `function style_Wards_2_0() {
return {
pane: 'pane_Wards_2',
opacity: 1,
color: 'rgba(25,25,183,1.0)',
dashArray: '',
weight: 0.988,
fill: true,
fillOpacity: 1,
fillColor: 'rgba(27,155,255,0.6666666666666667)'
}
}`;

/** qgis2web ၏ label ကုတ် — `layer_X.eachLayer(…)` ထဲ feature.properties['…'] */
const lpLabel = (name, field) => `var i = 0;
layer_${name}.eachLayer(function(layer) {
var context = {
feature: layer.feature,
variables: {}
};
layer.bindTooltip((layer.feature.properties['${field}'] !== null?String('<div style="color: #323232; font-size: 10pt; height: 0px; font-family: \\'Open Sans\\', sans-serif;">' + layer.feature.properties['${field}'] + '</div>').replace(/\\n/g, '<br>'):''), {permanent: true, offset: [-0, -16], className: 'css_${name}'});
labels.push(layer);
totalMarkers += 1;
layer.added = true;
addLabel(layer, i);
i++;
});`;

/** zoom အပိုင်းအခြား — `if (map.getZoom() <= max && map.getZoom() >= min) { map.addLayer(layer_X); }` */
const lpZoom = (name, max, min) => `if (map.getZoom() <= ${max} && map.getZoom() >= ${min}) {
map.addLayer(layer_${name});
} else if (map.getZoom() > ${max} || map.getZoom() < ${min}) {
map.removeLayer(layer_${name});
}`;

/** တကယ့် export ၏ `css/qgis2web.css` — label ဘောင် (halo) သည် ဤနေရာတွင်သာ ရှိသည် */
const QGIS2WEB_CSS = `body { padding: 0; margin: 0; }
        .css_DagonSeikkangrid_1 {
            pointer-events: none!important;
            text-shadow: -2px -2px 0 #fafafa,
                -2px -1px 0 #fafafa,
                -2px 0px 0 #fafafa,
                -2px 1px 0 #fafafa,
                -2px 2px 0 #fafafa;
        }
        .css_Wards_2 {
            pointer-events: none!important;
            text-shadow: -2px -2px 0 #ffffff,
                -2px -1px 0 #ffffff;
        }`;

const LEAFLET_INDEX_HTML = `<!DOCTYPE html><html><head><style>
.css_DagonSeikkangrid_1 { text-shadow: -3px -3px #fafafa, 3px -3px #fafafa, -3px 3px #fafafa, 3px 3px #fafafa; }
</style></head><body><div id="map"></div>
<script src="js/leaflet.js"></script>
<script src="data/DagonSeikkangrid_1.js"></script>
<script src="data/Wards_2.js"></script>
<script>
${LP_STYLE_PLOT}
${LP_STYLE_WARD}
var layer_DagonSeikkangrid_1 = new L.geoJson(json_DagonSeikkangrid_1, {
attribution: '',
interactive: true,
dataVar: 'json_DagonSeikkangrid_1',
layerName: 'layer_DagonSeikkangrid_1',
style: style_DagonSeikkangrid_1_0,
});
map.addLayer(layer_DagonSeikkangrid_1);
${lpLabel('DagonSeikkangrid_1', 'Plot_No')}
var layer_Wards_2 = new L.geoJson(json_Wards_2, {
attribution: '',
interactive: true,
layerName: 'layer_Wards_2',
style: style_Wards_2_0,
});
map.addLayer(layer_Wards_2);
${lpLabel('Wards_2', 'Ward')}
map.on("zoomend", function(e) {
${lpZoom('Wards_2', 16, 0)}
${lpZoom('DagonSeikkangrid_1', 19, 17)}
});
</script></body></html>`;

/** export ထဲက vendored library များ — layer data မဟုတ် (form သတိပေးချက် မထုတ်ရ) */
const VENDORED = [
  'Autolinker.min', 'labelgun.min', 'leaflet-hash', 'leaflet-heat', 'leaflet.markercluster',
  'leaflet.pattern', 'leaflet.photon', 'LeafletVectorGrid', 'leaflet.wms', 'rbush.min',
].map((n) => ({ path: `export/js/${n}.js`, text: `!function(){var t=typeof ex!=="undefined"?ex:{};t.x=1;}();` }));

function leafletEntries() {
  return [
    { path: 'export/data/DagonSeikkangrid_1.js', text: js('DagonSeikkangrid_1', { features: [PLOT_773] }) },
    { path: 'export/data/Wards_2.js', text: js('Wards_2', { features: [WARD_59] }) },
    { path: 'export/index.html', text: LEAFLET_INDEX_HTML },
    { path: 'export/css/qgis2web.css', text: QGIS2WEB_CSS },
    ...VENDORED,
  ];
}

describe('readIndexHtml — Leaflet export (index.html) ၏ ဆက်တင်များ', () => {
  const meta = readIndexHtml(LEAFLET_INDEX_HTML);

  it('style function မှ အရောင်/weight အတိအကျ', () => {
    assert.equal(meta.DagonSeikkangrid_1.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(meta.DagonSeikkangrid_1.stroke, 'rgba(27,197,27,1.0)');
    assert.ok(Math.abs(meta.DagonSeikkangrid_1.weight - 0.988) < 1e-9);
    assert.equal(meta.Wards_2.fill, 'rgba(27,155,255,0.6666666666666667)');
  });

  it('label — ကော်လံ · အရောင် · ဖောင့် (halo ပါ)', () => {
    assert.equal(meta.DagonSeikkangrid_1.labelField, 'Plot_No');
    assert.equal(meta.Wards_2.labelField, 'Ward');
    assert.equal(meta.DagonSeikkangrid_1.labelColor, '#323232');
    // QGIS က Leaflet export တွင် `pt` ဖြင့် ရေးသည် — 10pt = 13.3px (px အဖြစ် မပြောင်းလျှင် ၂၅% သေး)
    assert.equal(meta.DagonSeikkangrid_1.labelFont, '13.3px Open Sans, sans-serif');
    assert.equal(meta.DagonSeikkangrid_1.haloColor, '#fafafa');
    assert.equal(meta.DagonSeikkangrid_1.haloWidth, 3);
  });

  it('`font-size: 13px` (px) — ကိန်းကို မပြောင်း', () => {
    const html = 'layer_X.eachLayer(function (layer) {\nvar s = \'<div style="font-size: 13px; font-family: Arial;">\';\n});';
    assert.equal(readIndexHtml(html).X.labelFont, '13px Arial, sans-serif');
  });

  it('label ရွှေ့ချက် `offset: [-0, -16]` — ဖတ်ပြီး သိမ်းသည်', () => {
    assert.equal(meta.DagonSeikkangrid_1.offsetY, -16);
    assert.equal(meta.DagonSeikkangrid_1.offsetX, -0);
  });

  it('zoom အပိုင်းအခြား — `map.getZoom()` မှ တိုက်ရိုက်', () => {
    assert.equal(meta.DagonSeikkangrid_1.minZoom, 17);
    assert.equal(meta.DagonSeikkangrid_1.maxZoom, 19);
    assert.equal(meta.Wards_2.minZoom, 0);
    assert.equal(meta.Wards_2.maxZoom, 16);
  });

  it('index.html ဗလာ/မရှိ → ဘာမှ မပြောင်း', () => {
    assert.deepEqual(readIndexHtml(''), {});
    assert.deepEqual(readIndexHtml('<html></html>'), {});
  });
});

describe('readQgisCss — `css/qgis2web.css` မှ label ဘောင် (halo)', () => {
  const css = readQgisCss(QGIS2WEB_CSS);

  it('layer တစ်ခုချင်းစီ၏ အရောင်/အထူ အတိအကျ', () => {
    assert.equal(css.DagonSeikkangrid_1.haloColor, '#fafafa');
    assert.equal(css.DagonSeikkangrid_1.haloWidth, 2);
    assert.equal(css.Wards_2.haloColor, '#ffffff');
    assert.equal(css.Wards_2.haloWidth, 2);
  });

  it('`pointer-events`/အခြား စည်းမျဉ်းများကို layer အဖြစ် မမှတ်', () => {
    assert.equal(Object.keys(css).length, 2);
  });

  it('ဗလာ/မရှိ → ဗလာ object', () => {
    assert.deepEqual(readQgisCss(''), {});
    assert.deepEqual(readQgisCss('body { color: red; }'), {});
  });
});

describe('parseQgisExport — Leaflet export (data/ + index.html)', () => {
  const { sets, warnings } = parseQgisExport(leafletEntries());

  it('data/<name>.js များကို layer အဖြစ် ဖတ်သည် — plot + area', () => {
    assert.equal(sets.length, 2);
    assert.ok(sets.find((s) => s.kind === 'plot' && s.count === 1));
    assert.equal(sets.find((s) => s.kind === 'area').id, 'wards-2-area');
  });

  it('index.html မှ အရောင် · label · zoom ရောက်လာသည်', () => {
    const plot = sets.find((s) => s.kind === 'plot');
    assert.equal(plot.style.fill, 'rgba(15,225,0,0.807843137254902)');
    assert.equal(plot.labelField, 'Plot_No');
    assert.equal(plot.sampleLabel, '773');
    assert.equal(plot.style.labelColor, '#323232');
    assert.equal(plot.style.labelFont, '13.3px Open Sans, sans-serif');
    assert.equal(plot.minZoom, 17);
    // 🚫 အကွက် (plot) — QGIS ၏ minResolution (z ≤ 19) ကို မယူပါ (zoom ချဲ့လျှင် အကွက် မပျောက်ရ ·
    // ပြဿနာ 2026-09-29: ထုတ်လုပ်မှုတွင် DagonSeikkan_0 z ≤ 17 ဖြစ်၍ z18 တွင် အကွက် လုံးဝ ပျောက်ခဲ့သည်)
    assert.equal(plot.maxZoom, null);
    const area = sets.find((s) => s.kind === 'area');
    assert.equal(area.labelField, 'Ward');
    assert.equal(area.style.fill, 'rgba(27,155,255,0.6666666666666667)');
    assert.equal(area.maxZoom, 16);
  });

  it('label ဘောင် — index.html ထဲ ရှိလျှင် ထို၊ မရှိလျှင် `css/qgis2web.css` မှ', () => {
    const plot = sets.find((s) => s.kind === 'plot');
    const area = sets.find((s) => s.kind === 'area');
    assert.equal(plot.style.haloColor, '#fafafa');
    assert.equal(plot.style.haloWidth, 3); // index.html ၏ inline rule
    assert.equal(area.style.haloColor, '#ffffff');
    assert.equal(area.style.haloWidth, 2); // css/qgis2web.css မှ
  });

  it('css ဖိုင် မပါလျှင်လည့် ကျန်တာ အားလုံး ပုံမှန်ရ', () => {
    const without = leafletEntries().filter((e) => !/qgis2web\.css$/.test(e.path));
    const r = parseQgisExport(without);
    assert.equal(r.sets.length, 2);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.sets.find((s) => s.kind === 'plot').style.haloWidth, 3);
  });

  it('vendored js (leaflet · labelgun · rbush …) → သတိပေးချက် တစ်ခုမှ မထုတ်', () => {
    assert.deepEqual(warnings, []);
  });

  it('export root သည် `data/` အထက် (index.html ကို root တွင် ရှာသည်)', () => {
    assert.equal(sets[0].source.export, 'export');
  });

  it('label ကော်လံ — `fieldLabels` က fid ပါ ညွှန်ထားလျှင် အကွက် ကော်လံကို ဦးစားပေး', () => {
    const html = `layer_PlotGrid_3.eachLayer(function (layer) {
var s = '<div style="font-size: 10pt; font-family: Arial;">' + layer.feature.properties['PLOT_NO'] + '</div>';
});`;
    const entries = [
      { path: 'e/data/PlotGrid_3.js', text: js('PlotGrid_3', { features: [PLOT_773] }) },
      { path: 'e/index.html', text: html },
      { path: 'e/css/qgis2web.css', text: '.css_PlotGrid_3 { text-shadow: -2px -2px 0 #fafafa; }' },
    ];
    const plot = parseQgisExport(entries).sets[0];
    assert.equal(plot.style.haloColor, '#fafafa');
    assert.equal(plot.style.haloWidth, 2);
  });
});

describe('labelFieldOf — fid မဟုတ်သည့် ကော်လံ ရွေးခြင်း', () => {
  it('`fid` + အကွက် ကော်လံ — အကွက် ကော်လံ', () => {
    assert.equal(labelFieldOf({ fid: 'inline label - always visible', Plot_No: 'inline label - always visible' }), 'Plot_No');
  });
  it('`fid` + အခြား ကော်လံ — fid မဟုတ်သည့် ကော်လံ', () => {
    assert.equal(labelFieldOf({ fid: 'inline label - always visible', Ward: 'inline label - always visible' }), 'Ward');
  });
  it('အားလုံး no label → null · ဗလာ → null', () => {
    assert.equal(labelFieldOf({ Plot_No: 'no label' }), null);
    assert.equal(labelFieldOf(null), null);
  });
});

describe('slug / toIndexPayload', () => {
  it('slug — ascii/မြန်မာ · သင်္ကေတ ရှင်း', () => {
    assert.equal(slug('DagonSeikkan grid_1'), 'dagonseikkan-grid-1');
    assert.equal(slug('ဒဂုံဆိပ်ကမ်း'), 'ဒဂုံဆိပ်ကမ်း');
    assert.equal(slug('!!!'), 'plots');
  });

  it('toIndexPayload — client `/plots/index.json` format (PlotsLayer ဖတ်သည့် အတိုင်း)', () => {
    const payload = toIndexPayload([{
      set_id: 'dagonseikkangrid-1', kind: 'plot', label: 'DagonSeikkangrid',
      label_field: 'Plot_No', sample_label: '773', min_zoom: 17, max_zoom: null,
      visible: true, style: { fill: 'rgba(15,225,0,0.8)' }, bbox: [16.83, 96.25, 16.84, 96.26],
      feature_count: 386, content_hash: 'abc123', source: { export: 'qgis2web_x' },
      updated_at: '2026-09-23T10:00:00Z',
    }]);
    assert.equal(payload.version, 2);
    assert.equal(payload.source, 'db');
    const s = payload.sets[0];
    assert.equal(s.id, 'dagonseikkangrid-1');
    assert.equal(s.file, 'dagonseikkangrid-1.geojson');
    assert.equal(s.count, 386);
    assert.equal(s.minZoom, 17);
    assert.equal(s.maxZoom, null);
    assert.equal(s.visible, true);
    assert.equal(s.style.fill, 'rgba(15,225,0,0.8)');
    assert.equal(s.hash, 'abc123');
    assert.equal(s.sampleLabel, '773');
  });

  it('toIndexPayload — ဇယား row ပုံစံမှား (bbox string) ဖြစ်လျှင်လည်း မကျ', () => {
    const payload = toIndexPayload([{ set_id: 'x', kind: 'weird', bbox: 'not-array', min_zoom: '18', style: null }]);
    const s = payload.sets[0];
    assert.equal(s.kind, 'plot'); // unknown → plot (client visible)
    assert.equal(s.bbox, null);
    assert.equal(s.minZoom, 18);
    assert.deepEqual(s.style, {});
  });
});
