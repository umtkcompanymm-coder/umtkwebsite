// ============================================================
//  🗺 QGIS / qgis2web အကွက် polygons — parse · match guard tests
//  (src/lib/qgisPlots.js — pure · DB/network မလို · node:test)
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  distanceMeters,
  extractGeoJson,
  matchPropertyToPlot,
  normalizeLotNo,
  plotFromFeature,
  plotsFromGeoJson,
  pointInRing,
  toAppPolygon,
  toArabicDigits,
} from '../src/lib/qgisPlots.js';

// ဒဂုံဆိပ်ကမ်း အနီး အကွက် နမူနာ (QGIS export ၏ ပုံစံအတိုင်း — lng,lat)
const SQ = [[96.25, 16.83], [96.2501, 16.83], [96.2501, 16.8301], [96.25, 16.8301], [96.25, 16.83]];
const feature = (plotNo, ring = SQ) => ({
  type: 'Feature',
  properties: { Plot_No: plotNo },
  geometry: { type: 'Polygon', coordinates: [ring] },
});

describe('မြန်မာဂဏန်း ↔ အာရပ်ဂဏန်း (lot_no ကိုက်ရန်)', () => {
  it('toArabicDigits — ၀-၉ ကို ပြောင်း', () => {
    assert.equal(toArabicDigits('၉၈၄'), '984');
    assert.equal(toArabicDigits('၁၁၈၃'), '1183');
    assert.equal(toArabicDigits('984'), '984');
    assert.equal(toArabicDigits(null), '');
  });

  it('normalizeLotNo — QGIS numeric (773.0) · space · မြန်မာဂဏန်း · null', () => {
    assert.equal(normalizeLotNo(773.0), '773');
    assert.equal(normalizeLotNo(' ၄၉၈+၄၉၉ '), '498+499');
    assert.equal(normalizeLotNo('၉၈၄'), '984');
    assert.equal(normalizeLotNo(''), '');
    assert.equal(normalizeLotNo(null), '');
  });
});

describe('extractGeoJson — qgis2web layer JS မှ FeatureCollection ထုတ်ခြင်း', () => {
  it('`var json_x = {…};` ပုံစံမှ ထုတ်နိုင်သည် (နောက်က code ပါသော်လည်း)', () => {
    const text = `var json_DagonSeikkangrid_1 = ${JSON.stringify({ type: 'FeatureCollection', features: [feature(773)] })};\n`
      + "var format_x = new ol.format.GeoJSON();\nvar n = 1;\n";
    const gj = extractGeoJson(text);
    assert.equal(gj?.features?.length, 1);
    assert.equal(gj.features[0].properties.Plot_No, 773);
  });

  it('string ထဲပါသော brace/bracket များကို မှားမရေတွက် (brace-balance)', () => {
    const gj = { type: 'FeatureCollection', features: [feature('{weird}')] };
    const text = `var json_x = ${JSON.stringify(gj)};\nif (a) { b(); }`;
    const out = extractGeoJson(text);
    assert.equal(out?.features?.[0]?.properties?.Plot_No, '{weird}');
  });

  it('GeoJSON မဟုတ်သော စာသား → null (layers.js ကဲ့သို့ ဖိုင်)', () => {
    assert.equal(extractGeoJson('var format_x = new ol.format.GeoJSON();'), null);
    assert.equal(extractGeoJson(''), null);
  });
});

describe('plotFromFeature — အကွက် အချက်အလက် (area က app ၏ area.js အတိုင်း)', () => {
  const plot = plotFromFeature(feature(773));

  it('plotNo ကို normalize လုပ်သည် (773.0 → "773")', () => {
    assert.equal(plot.plotNo, '773');
    assert.equal(plotFromFeature(feature('၉၈၄')).plotNo, '984');
  });

  it('ဧရိယာ သုံးမျိုး တွက်ပေးသည် (~118 m² ≈ 0.029 ဧက · ~1276 sqft)', () => {
    assert.ok(plot.sqm > 100 && plot.sqm < 140, `sqm=${plot.sqm}`);
    assert.ok(plot.acres > 0.025 && plot.acres < 0.035, `acres=${plot.acres}`);
    assert.ok(Math.abs(plot.sqft - plot.sqm * 10.763910417) < 1);
  });

  it('အလယ်ဗဟို + bbox — အကွက် အတွင်း တိကျသည်', () => {
    const { lat, lng } = plot.center;
    assert.ok(lat > 16.83 && lat < 16.8301);
    assert.ok(lng > 96.25 && lng < 96.2501);
    assert.equal(plot.bbox.minLng, 96.25);
    assert.equal(plot.bbox.maxLat, 16.8301);
  });

  it('အကွက် မဟုတ်သော geometry (point / ring ၂ ခုတည်း) → null', () => {
    assert.equal(plotFromFeature({ type: 'Feature', geometry: { type: 'Point', coordinates: [96.25, 16.83] }, properties: {} }), null);
    assert.equal(plotFromFeature({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[96.25, 16.83], [96.25, 16.84]]] }, properties: {} }), null);
  });

  it('plotsFromGeoJson — FeatureCollection တစ်ခုလုံး ဖတ်သည်', () => {
    const plots = plotsFromGeoJson({ type: 'FeatureCollection', features: [feature(1), feature(2), feature(3)] });
    assert.equal(plots.length, 3);
    assert.deepEqual(plots.map((p) => p.plotNo), ['1', '2', '3']);
  });
});

describe('pointInRing / distanceMeters', () => {
  it('အကွက် အတွင်း = true · အပြင် = false', () => {
    assert.equal(pointInRing(96.25005, 16.83005, SQ), true);
    assert.equal(pointInRing(96.26, 16.84, SQ), false);
    // အကွက် အနားစွန်း အလွန်နီး (boundary tolerance မလိုအပ်သည့် စမ်းသပ်မှု)
    assert.equal(pointInRing(96.25005, 16.8300, SQ), true);
  });

  it('distanceMeters — 1° latitude ≈ 111 km', () => {
    const d = distanceMeters({ lat: 16, lng: 96 }, { lat: 17, lng: 96 });
    assert.ok(d > 110000 && d < 112000, `d=${d}`);
  });
});

describe('matchPropertyToPlot — စာရင်း ↔ အကွက် တွဲခြင်း', () => {
  const plots = plotsFromGeoJson({
    type: 'FeatureCollection',
    features: [
      feature(773),
      feature(984, [[96.26, 16.84], [96.2601, 16.84], [96.2601, 16.8401], [96.26, 16.8401], [96.26, 16.84]]),
    ],
  });

  it('① lot_no ကိုက်လျှင် ထို အကွက် (မြန်မာဂဏန်းဖြင့် ရေးထားသည့် စာရင်းပါ)', () => {
    const m = matchPropertyToPlot({ lot_no: '၉၈၄' }, plots);
    assert.equal(m.reason, 'lot_no');
    assert.equal(m.plot.plotNo, '984');
  });

  it('"498+499" ကဲ့သို့ ပေါင်းထားသည့် lot_no — အပိုင်းတစ်ခု ကိုက်လျှင် လက်ခံ', () => {
    const m = matchPropertyToPlot({ lot_no: '773+774' }, plots);
    assert.equal(m.reason, 'lot_no');
    assert.equal(m.plot.plotNo, '773');
  });

  it('② lot_no မရှိ · lat/lng က အကွက် အတွင်း → contained', () => {
    const m = matchPropertyToPlot({ lot_no: '', latitude: 16.83005, longitude: 96.25005 }, plots);
    assert.equal(m.reason, 'contained');
    assert.equal(m.plot.plotNo, '773');
  });

  it('③ အကွက် ပြင်ပ ဖြစ်သော်လည်း အလယ်ဗဟို 300m အတွင်း → nearest (အကွာအဝေး ပါ)', () => {
    // SQ ၏ အလယ်မှ ~55m အနောက်ဘက်
    const m = matchPropertyToPlot({ lot_no: '', latitude: 16.83005, longitude: 96.24945 }, plots);
    assert.equal(m.reason, 'nearest');
    assert.ok(m.distance > 0 && m.distance < 300, `d=${m.distance}`);
  });

  it('③ အကွာအဝေး ကျော်လျှင် → null (မှားတွဲခြင်းမှ ကာသည်)', () => {
    assert.equal(matchPropertyToPlot({ lot_no: '', latitude: 16.9, longitude: 96.3 }, plots), null);
  });

  it('lot_no မရှိ · နေရာမှတ် မရှိ → null (ခန့်မှန်း၍ မတွဲရ)', () => {
    assert.equal(matchPropertyToPlot({ lot_no: '', latitude: null, longitude: null }, plots), null);
    assert.equal(matchPropertyToPlot({ lot_no: '999' }, plots), null);
  });

  it('အကွက် စာရင်း ဗလာ → null', () => {
    assert.equal(matchPropertyToPlot({ lot_no: '773' }, []), null);
  });
});

describe('toAppPolygon — properties.polygon format', () => {
  it('{ type, coordinates, properties.fill } — MapDrawer နှင့် တူညီ', () => {
    const plot = plotFromFeature(feature(1));
    const gj = toAppPolygon(plot, '#dc2626');
    assert.equal(gj.type, 'Polygon');
    assert.deepEqual(gj.coordinates, [SQ]);
    assert.equal(gj.properties.fill, '#dc2626');
    assert.equal(toAppPolygon(plot).properties.fill, '#16a34a'); // default
  });
});
