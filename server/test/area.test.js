// ============================================================
//  📐 ဧရိယာ တွက်ချက်မှု guard — src/lib/area.js
// ------------------------------------------------------------
//  ဖြစ်ခဲ့သည့် bug (2026-09-23): ringAreaM2 သည် x/y ကို လွဲ၍ (x=lat · y=lng)
//  တွက်သဖြင့် ဧရိယာ ~၉ ဆ သေး ထွက်ခဲ့သည်။ ထို တန်ဖိုးများကို
//  `properties.polygon_area_acres/sqft/sqm` ထဲ သိမ်းခဲ့သဖြင့် — စာရင်းတွင်
//  "မြေပုံဧရိယာ" မှား · မြေပုံ popup (client turf — မှန်) နှင့် ကွာခြားခဲ့သည်။
//
//  ဤ test များသည် **သိထားသော တန်ဖိုး** များကို pin လုပ်သည် (failing ဖြစ်လျှင်
//  formula ပြောင်းသွားသည်ဟု ဆိုလိုသည် — တိတ်တဆိတ် မပြင်ရ)။
// ============================================================
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { areaConversions, computePolygonAreas, formatArea, polygonAreaM2 } from '../src/lib/area.js';

// ဒဂုံဆိပ်ကမ်း အနီး အကွက် — 10.64 m × 11.12 m ≈ 118.4 m²
const SQ = [[96.25, 16.83], [96.2501, 16.83], [96.2501, 16.8301], [96.25, 16.8301], [96.25, 16.83]];
const SQ_LATLNG = SQ.map(([lng, lat]) => [lat, lng]);

describe('polygonAreaM2 — Turf.js နှင့် တူညီရမည် (x=lng · y=lat)', () => {
  it('GeoJSON Polygon [lng,lat] — 10.64m × 11.12m အကွက် ≈ 118.4 m²', () => {
    const a = polygonAreaM2({ type: 'Polygon', coordinates: [SQ] });
    assert.ok(a > 112 && a < 125, `area=${a} (bug ရှိလျှင် ~13.5 ထွက်မည်)`);
  });

  it('Leaflet-style [lat,lng] array — အလားတူ တန်ဖိုး (orientation တူညီရမည်)', () => {
    const a = polygonAreaM2(SQ_LATLNG);
    assert.ok(Math.abs(a - polygonAreaM2({ type: 'Polygon', coordinates: [SQ] })) < 1, `area=${a}`);
  });

  it('Feature wrapper ကိုပါ လက်ခံသည်', () => {
    const a = polygonAreaM2({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [SQ] }, properties: {} });
    assert.ok(a > 112 && a < 125);
  });

  it('MultiPolygon — rings အားလုံး ပေါင်း', () => {
    const two = polygonAreaM2({ type: 'MultiPolygon', coordinates: [[SQ]] });
    const one = polygonAreaM2({ type: 'Polygon', coordinates: [SQ] });
    assert.ok(Math.abs(two - one) < 0.001);
  });

  it('မမှန်သော input — 0 (throw မလုပ်ရ)', () => {
    for (const bad of [null, undefined, {}, [], { type: 'Polygon', coordinates: [] }]) {
      assert.equal(polygonAreaM2(bad), 0);
    }
  });

  it('vertex ၂ ခုတည်း (line) — 0', () => {
    assert.equal(polygonAreaM2({ type: 'Polygon', coordinates: [[[96.25, 16.83], [96.26, 16.84]]] }), 0);
  });

  it('lat/lng လွဲထားလျှင် ရလဒ်ကွာ — 10 ဆ အောက် မဖြစ်ရ (bug ပြန်မဖြစ်စေရ)', () => {
    const right = polygonAreaM2({ type: 'Polygon', coordinates: [SQ] });
    // အရင် bug ၏ ပုံစံ — x/y လွဲ၍ တွက်လျှင် ~13.5 m²
    const R = 6378137;
    const rad = (d) => (d * Math.PI) / 180;
    let buggy = 0;
    for (let i = 0; i < SQ.length; i++) {
      const p1 = SQ[i];
      const p2 = SQ[(i + 1) % SQ.length];
      buggy += (rad(p2[1]) - rad(p1[1])) * (2 + Math.sin(rad(p1[0])) + Math.sin(rad(p2[0])));
    }
    buggy = Math.abs((buggy * R * R) / 2);
    assert.ok(right > buggy * 5, `right=${right} · buggy-pattern=${buggy} — orientation ပြန် လွဲနေသည်`);
  });
});

describe('computePolygonAreas / areaConversions', () => {
  it('ဧက · စတုရန်းပေ · စတုရန်းမီတာ — တူညီသည့် ဧရိယာ၏ ပြောင်းလဲမှုများ', () => {
    const c = computePolygonAreas({ type: 'Polygon', coordinates: [SQ] });
    assert.ok(c.acres > 0.027 && c.acres < 0.031, `acres=${c.acres}`);
    assert.ok(Math.abs(c.sqft - c.sqm * 10.763910417) < 1);
    assert.ok(Math.abs(c.acres - c.sqm / 4046.8564224) < 1e-6);
    assert.ok(Math.abs(c.perches - c.sqm / 25.29285264) < 1e-6);
  });

  it('areaConversions — 1 ဧက = 4046.8564224 m²', () => {
    const c = areaConversions(4046.8564224);
    assert.ok(Math.abs(c.acres - 1) < 1e-9);
    assert.ok(Math.abs(c.sqft - 43560) < 0.01);
  });
});

describe('formatArea', () => {
  it('ဧက — ဒဿမ ၃ ဆန်း · မမှန်လျှင် "—"', () => {
    assert.equal(formatArea(1.23456, 'acres'), '1.235');
    assert.equal(formatArea(null), '—');
    assert.equal(formatArea(NaN), '—');
  });
});
