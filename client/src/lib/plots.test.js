// plots.js — guard tests (QGIS layer data: အရောင် · label · zoom အပိုင်းအခြား)
// index.json မရှိ/format မှား/entry မှား ဖြစ်လျှင်လည်း မြေပုံ UI မကျစေရ —
// ထို့ကြောင့် index ဖတ်ခြင်းကို သည်းခံစွာ (tolerant) စမ်းထားသည်။
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parsePlotsIndex,
  plotsFileUrl,
  normalizeLot,
  labelFontCss,
  labelPx,
  fitLabelPx,
  labelFitsOnBox,
  labelPointOf,
  labelFieldsOf,
  labelTextOf,
  polygonAreaSqm,
  formatSize,
  splitColor,
  indexFingerprint,
  SIZE_KEYS,
  layerVisibleAtZoom,
  visibleSets,
  plotCount,
  areaLabel,
  zoomHintFor,
  autoShowAtView,
  unionBbox,
  boundsIntersect,
  paddedView,
  pickLabels,
  pointInRect,
  labelWeightOf,
  LABEL_WEIGHTS,
  fitMaxZoom,
  selectColorOf,
  PLOTS_INDEX_URL,
  PLOT_FIT_MAX_ZOOM,
  AREA_FIT_MAX_ZOOM,
  SELECT_COLOR_DEFAULT,
  SELECT_STYLES,
  SELECT_STYLE_KEYS,
  SELECT_STYLE_DEFAULT,
  selectStyleOf,
  selectDashArray,
} from './plots.js';

// ---- label တွင် ပြမည့် ကော်လံများ (Admin ရွေး) ----
// မြန်မာ ကိုဩဒိနိတ် (လောင်ဂျီတွဒ် ၉၆ · လတ္တီတွဒ် ၁၆.၈) တွင် တကယ့် ဧရိယာ နှင့် တိုက်စစ်ရန်
// — 20 m × 30 m စတုရန်းပုံ တစ်ကွက် (0.000216° lng ≈ 20 m · 0.000271° lat ≈ 30 m)
const M_LAT = 110574;
const mPerLng = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);
const rectAt = (lat, lng, wM, hM) => {
  const dw = wM / mPerLng(lat);
  const dh = hM / M_LAT;
  return {
    type: 'Polygon',
    coordinates: [[
      [lng, lat], [lng + dw, lat], [lng + dw, lat + dh], [lng, lat + dh], [lng, lat],
    ]],
  };
};

const qgisSet = {
  id: 'dagon-seikkan',
  kind: 'plot',
  label: 'ဒဂုံဆိပ်ကမ်း (၅၉) ရပ်ကွက် အကွက်များ',
  file: 'dagon-seikkan.geojson',
  count: 386,
  bbox: [16.835236, 96.252071, 16.840206, 96.256258],
  labelField: 'Plot_No',
  sampleLabel: '773',
  minZoom: 17,
  maxZoom: null,
  visible: true,
  style: {
    fill: 'rgba(15,225,0,0.807843137254902)',
    stroke: 'rgba(27,197,27,1.0)',
    weight: 0.988,
    labelFont: "13.0px \\'Open Sans\\', sans-serif",
    labelColor: '#323232',
    haloColor: '#fafafa',
    haloWidth: 3,
    offsetX: 0,
    offsetY: 0,
    textAlign: 'center',
  },
};

const wardSet = {
  id: 'dagon-seikkan-area',
  kind: 'area',
  label: 'Wards',
  file: 'dagon-seikkan-area.geojson',
  count: 1,
  bbox: [16.835221, 96.24983, 16.842732, 96.256806],
  labelField: 'Ward',
  sampleLabel: '59 Ward',
  minZoom: 3,
  maxZoom: 16,
  visible: true,
  style: { fill: 'rgba(27,155,255,0.66)', stroke: 'rgba(25,25,183,1.0)', weight: 0.988, labelFont: "130.0px \\'Cambria\\', sans-serif" },
};

describe('normalizeLot', () => {
  it('ကိန်း 773.0 → "773"', () => {
    expect(normalizeLot(773.0)).toBe('773');
  });
  it('မြန်မာဂဏန်း "၇၇၃" → "773"', () => {
    expect(normalizeLot('၇၇၃')).toBe('773');
  });
  it('"၄၉၈+၄၉၉" ကဲ့သို့ ပေါင်းထားသည့် နံပါတ်ကို မဖျက်ပါ', () => {
    expect(normalizeLot('၄၉၈+၄၉၉')).toBe('498+499');
  });
  it('null/undefined → "" (label ထဲ "undefined" မပေါ်စေရ)', () => {
    expect(normalizeLot(null)).toBe('');
    expect(normalizeLot(undefined)).toBe('');
  });
});

describe('plotsFileUrl', () => {
  it('index.json ထဲက ဖိုင်နာမည်ကို /plots/ URL အဖြစ်', () => {
    expect(plotsFileUrl('dagon-seikkan.geojson')).toBe('/plots/dagon-seikkan.geojson');
  });
  it('path traversal / folder ပါလာလျှင် ဖိုင်နာမည်သာ ယူသည်', () => {
    expect(plotsFileUrl('../../etc/passwd')).toBe('/plots/passwd');
    expect(plotsFileUrl('a\\b\\plots.geojson')).toBe('/plots/plots.geojson');
  });
  it('hash ပါလျှင် ?v=<hash> တပ်သည် — ဒေတာ ပြောင်းတိုင်း cache အသစ်', () => {
    expect(plotsFileUrl('dagon-seikkan.geojson', '4fd9c2b4fa')).toBe('/plots/dagon-seikkan.geojson?v=4fd9c2b4fa');
  });
  it('ဗလာ → null', () => {
    expect(plotsFileUrl('')).toBe(null);
    expect(plotsFileUrl(null)).toBe(null);
  });
});

describe('labelFontCss (QGIS font → CSS · အလွန်ကြီးသည့် ကိန်းကို ချုံ့)', () => {
  it("QGIS ၏ escape ပါ font ကို သန့်ရှင်းစေသည် — 13.0px \\'Open Sans\\', sans-serif", () => {
    expect(labelFontCss("13.0px \\'Open Sans\\', sans-serif")).toBe("13px 'Open Sans', sans-serif");
  });
  it('QGIS ရဲ့ 130px (ward label) ကို **အတိုင်း** ယူသည် — QGIS နှင့် တစ်ပုံစံတည်း', () => {
    expect(labelFontCss("130.0px \\'Cambria\\', sans-serif")).toBe("130px 'Cambria', sans-serif");
  });
  it('ဖျက်ဆီးလုနိုင်သည့် တန်ဖိုး (5000px) ကို 200px တွင်သာ ရပ်တန့်သည်', () => {
    expect(labelFontCss('5000px Arial')).toBe('200px Arial');
  });
});

describe('labelPx · fitLabelPx (feature အတွင်း အံဝင်သည့် label အရွယ်)', () => {
  it('QGIS ကိန်းကို ထုတ်သည် — 13 / 130', () => {
    expect(labelPx("13.0px \\'Open Sans\\', sans-serif")).toBe(13);
    expect(labelPx("130.0px \\'Cambria\\', sans-serif")).toBe(130);
    expect(labelPx(null)).toBe(13);
  });

  it('feature ကြီးလျှင် QGIS ကိန်း အတိုင်း (ချုံ့မည် မဟုတ်) — အကွက် cell 60×40px → 13px', () => {
    expect(fitLabelPx({ qgisPx: 13, boxWidthPx: 60, boxHeightPx: 40 })).toBe(13);
  });

  it('Ward 130px + polygon 400×360px → 104px (နယ်နိမိတ်အတွင်း အံဝင်စွာ ကြီး)', () => {
    expect(fitLabelPx({ qgisPx: 130, boxWidthPx: 400, boxHeightPx: 360 })).toBe(104);
  });

  it('zoom ချုံ့ထားလျှင် (polygon 130×110px) 130px မဟုတ်တော့ဘဲ အချိုးကျ သေး — 33.8px', () => {
    expect(fitLabelPx({ qgisPx: 130, boxWidthPx: 130, boxHeightPx: 110 })).toBe(33.8);
  });

  it('အလွန်သေးသည့် feature တွင်လည် ဖတ်နိုင်သည့် အနည်းဆုံး 10px (ပျောက်မသွားစေရ)', () => {
    expect(fitLabelPx({ qgisPx: 13, boxWidthPx: 8, boxHeightPx: 6 })).toBe(10);
  });

  it('အရွယ် မသိလျှင် QGIS ကိန်း (မြေပုံ မပျက်စေရ)', () => {
    expect(fitLabelPx({ qgisPx: 130, boxWidthPx: NaN, boxHeightPx: 0 })).toBe(130);
  });

  // zoom အလိုက် နံပါတ် ပေါ်/ဖျောက် — fitLabelPx က 10px အထိ ဆွဲထားသဖြင့်
  // ဤစစ်ကောက်မပါလျှင် zoom အဝေးတွင် နံပါတ်ထောင်ချီ တစ်ခုပေါ်တစ်ခု ထပ်နေမည်
  it('အကွက် အတွင်း နံပါတ် အံဝင်လျှင် ပြသည် (z17 — 20×30m အကွက် 25×17px)', () => {
    expect(labelFitsOnBox({ boxWidthPx: 25, boxHeightPx: 17 })).toBe(true);
  });

  it('zoom အဝေး (z16 − 12×9px · z14 − 3×2px) တွင် မပြရ', () => {
    expect(labelFitsOnBox({ boxWidthPx: 12, boxHeightPx: 9 })).toBe(false);
    expect(labelFitsOnBox({ boxWidthPx: 3, boxHeightPx: 2 })).toBe(false);
  });

  it('အကျယ်/အလျား တစ်ခုခု မပြည့်လျှင် မပြရ (သွယ်လွန်းသည့် အကွက်)', () => {
    expect(labelFitsOnBox({ boxWidthPx: 60, boxHeightPx: 8 })).toBe(false);
    expect(labelFitsOnBox({ boxWidthPx: 9, boxHeightPx: 60 })).toBe(false);
  });

  it('အရွယ် မသိလျှင် ပြသည် (မြေပုံ မပျက်စေရ — fitLabelPx နှင့် တူ)', () => {
    expect(labelFitsOnBox({ boxWidthPx: NaN, boxHeightPx: 0 })).toBe(true);
    expect(labelFitsOnBox({ boxWidthPx: null, boxHeightPx: undefined })).toBe(true);
  });
  it('font မပါလျှင် 13px (မည်သည့် CSS မှ မပျက်စေရ)', () => {
    expect(labelFontCss(null)).toBe('13px');
    expect(labelFontCss('')).toBe('13px');
  });
});

describe('parsePlotsIndex', () => {
  it('QGIS style/label/zoom အားလုံးကို ယူသည် (အရောင် မပျောက်ရ)', () => {
    const { sets } = parsePlotsIndex({ version: 2, sets: [qgisSet, wardSet] });
    expect(sets).toHaveLength(2);
    expect(sets[0]).toMatchObject({
      id: 'dagon-seikkan',
      kind: 'plot',
      count: 386,
      labelField: 'Plot_No',
      minZoom: 17,
      maxZoom: null,
      visible: true,
    });
    expect(sets[0].style.fill).toBe('rgba(15,225,0,0.807843137254902)');
    expect(sets[0].style.stroke).toBe('rgba(27,197,27,1.0)');
    expect(sets[0].style.labelFont).toBe("13px 'Open Sans', sans-serif");
    expect(sets[0].style.labelColor).toBe('#323232');
    expect(parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson', hash: 'abc123' }] }).sets[0].hash).toBe('abc123'); // freshness
    expect(parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson' }] }).sets[0].hash).toBe(null);
    expect(sets[1]).toMatchObject({ kind: 'area', labelField: 'Ward', minZoom: 3, maxZoom: 16, sampleLabel: '59 Ward' });
    expect(sets[1].style.labelFont).toBe("130px 'Cambria', sans-serif"); // QGIS အတိုင်း (မချုံ့)
  });
  it('index ဖိုင် လုံးဝ မရှိ (null) → layer ၀ (ခလုတ် မပြရ)', () => {
    expect(parsePlotsIndex(null).sets).toEqual([]);
    expect(parsePlotsIndex(undefined).sets).toEqual([]);
  });
  it('JSON မှားနေလျှင် ချက်မပစ် — ၀ ခု ပြန်ပေးသည်', () => {
    expect(parsePlotsIndex('{ oops').sets).toEqual([]);
    expect(parsePlotsIndex('[]').sets).toEqual([]);
  });
  it('entry မှား (id/file မပါ) ကို ချန်လှပ်သည်', () => {
    const { sets } = parsePlotsIndex({ sets: [{ label: 'x', file: 'a.geojson' }, { id: 'ok', file: 'b.geojson' }] });
    expect(sets.map((s) => s.id)).toEqual(['ok']);
  });
  it('label/count/zoom/style မပါလျှင် ဘေးကင်းသော default (UI မကျစေရ)', () => {
    const { sets } = parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson', bbox: 'bad' }] });
    expect(sets[0]).toMatchObject({ id: 'a', file: 'a.geojson', label: 'a', count: 0, bbox: null, minZoom: null, maxZoom: null });
    expect(sets[0].style).toMatchObject({ fill: null, stroke: null, weight: 1, labelFont: '13px' });
  });
  it('kind မပါသော (အဟောင်း) index — label ကော်လံအလိုက် plot/area ကို ခန့်မှန်းသည်', () => {
    const { sets } = parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson', labelField: 'Plot_No' }, { id: 'b', file: 'b.geojson', labelField: 'Ward' }] });
    expect(sets.map((s) => s.kind)).toEqual(['plot', 'area']);
  });
});

describe('layerVisibleAtZoom (QGIS min/maxResolution → zoom)', () => {
  it('အကွက် grid — zoom 17 မှ အထက်တွင်သာ (QGIS ကဲ့သို့ ချုံ့ထားလျှင် ဖျောက်)', () => {
    expect(layerVisibleAtZoom(qgisSet, 16)).toBe(false);
    expect(layerVisibleAtZoom(qgisSet, 17)).toBe(true);
    expect(layerVisibleAtZoom(qgisSet, 19)).toBe(true);
  });
  it('ရပ်ကွက်နယ်နိမိတ် — zoom 3–16 အတွင်းသာ', () => {
    expect(layerVisibleAtZoom(wardSet, 2)).toBe(false);
    expect(layerVisibleAtZoom(wardSet, 10)).toBe(true);
    expect(layerVisibleAtZoom(wardSet, 17)).toBe(false);
  });
  it('visible=false ကို QGIS မှ ပိတ်ထားသဖြင့် ဘယ်တော့မှ မပြပါ', () => {
    expect(layerVisibleAtZoom({ ...qgisSet, visible: false }, 18)).toBe(false);
  });
  it('zoom မသိလျှင် ပြသည် (အန္တရာယ် မဖြစ်စေရ)', () => {
    expect(layerVisibleAtZoom(qgisSet, undefined)).toBe(true);
  });
  // 🚫 အကွက် (plot) — အပေါ်ဘက် ကန့်သတ် (maxZoom) ကို မလိုက်နာ (ချဲ့လျှင် မပျောက်ရ · တောင်းဆိုချက် 2026-09-29)
  it('🚫 အကွက် — maxZoom (QGIS minResolution) ကြောင့် zoom ချဲ့လျှင် မပျောက်ရ', () => {
    // ထုတ်လုပ်မှု index မှာ DagonSeikkan_0 → z ≤ 17 ဖြစ်ခဲ့သဖြင့် z18 တွင် အကွက် ၃၈၆ ကွက် လုံးဝ ပျောက်ခဲ့သည်
    const prod = { ...qgisSet, minZoom: 0, maxZoom: 17 };
    for (const z of [17, 18, 19, 21]) expect(layerVisibleAtZoom(prod, z)).toBe(true);
    // NorthDagon_1 → z ≤ 0 (အလားတူ QGIS ကန့်သတ်) — ဤအတွက်လည်း အကွက် မဖျောက်ရ
    expect(layerVisibleAtZoom({ ...prod, maxZoom: 0 }, 18)).toBe(true);
    // ချုံ့လျှင် (minZoom အောက်) မူ မူလအတိုင်း — အကွက် ဖျောက်သည်
    expect(layerVisibleAtZoom({ ...prod, minZoom: 17 }, 16)).toBe(false);
    // ရပ်ကွက်/နယ်နိမိတ် (area) သည် အပေါ်ဘက် ကန့်သတ် အတိုင်း ဆက်လက် (မပြောင်း)
    expect(layerVisibleAtZoom(wardSet, 17)).toBe(false);
  });
  it('visibleSets — zoom 12 တွင် ရပ်ကွက်သာ (နယ်နိမိတ် သာ တင်ထားလျှင်)', () => {
    expect(visibleSets([wardSet], 12).map((s) => s.id)).toEqual(['dagon-seikkan-area']);
  });
});

// QGIS zoom အပိုင်းအခြား (min/maxZoom) ကို **အမြဲ** လိုက်နာသည် — ယခင် ‟လက်ဆင့်ကမ်း”
// စည်းမျဉ်း (zoom ≥ 18 တွင် အကွက် ဖျောက်) က zoom ချဲ့လိုက်တိုင်း အကွက် ပျောက်သွားသဖြင့်
// ဖယ်ရှားပြီ (ပြဿနာ 2026-09-24 — ‟zoom အရမ်းဆွဲလျှင် အကွက်လေးတွေ မပေါ်တော့ဘူး”)။
describe('visibleSets (QGIS zoom အပိုင်းအခြား အတိအကျ)', () => {
  const both = [qgisSet, wardSet];

  it('min/maxZoom အတိုင်းသာ ပြသည် — အခြား စည်းမျဉ်း မလုပ်တော့ပါ', () => {
    // zoom 12 · 14 — နယ်နိမိတ် (3–16) ပေါ် · အကွက် (17+) မပေါ်
    for (const z of [6, 12, 14, 16]) {
      expect(visibleSets(both, z).map((s) => s.id)).toEqual(['dagon-seikkan-area']);
    }
    // zoom 17 — အကွက် ပေါ် · နယ်နိမိတ် (max 16) မပေါ်
    expect(visibleSets(both, 17).map((s) => s.id)).toEqual(['dagon-seikkan']);
  });

  it('zoom 18+ တွင်လည်း အကွက် ပေါ် — ချဲ့လျှင် မပျောက် (QGIS min/max အတိုင်း)', () => {
    for (const z of [18, 19, 20]) {
      expect(visibleSets(both, z).map((s) => s.id)).toEqual(['dagon-seikkan']);
    }
  });

  it('တစ်ခု visible=false ဖြစ်လျှင် ကျန်သည်လည်း ကိုယ်ပိုင် အပိုင်းအခြား အတိုင်း', () => {
    // အကွက် ပိတ်ထားလျှင် zoom 18 တွင် နယ်နိမိတ် လည်း (max 16) မပေါ် — ဗလာ
    expect(visibleSets([{ ...qgisSet, visible: false }, wardSet], 18)).toEqual([]);
    expect(visibleSets([{ ...qgisSet, visible: false }, wardSet], 10).map((s) => s.id)).toEqual(['dagon-seikkan-area']);
    // နယ်နိမိတ် ပိတ်ထားလျှင် အကွက် သည် minZoom (17) အတိုင်း
    expect(visibleSets([qgisSet, { ...wardSet, visible: false }], 18).map((s) => s.id)).toEqual(['dagon-seikkan']);
  });

  it('zoom မသိလျှင် အားလုံး ပြ (min/max စစ်မရ — မြေပုံ မပျက်စေရ)', () => {
    expect(visibleSets(both, undefined).map((s) => s.id)).toEqual(['dagon-seikkan', 'dagon-seikkan-area']);
  });

  // 🏠 Ward ဦးစားပေး — Zoom ဝေး Ward (နယ်နိမိတ်) ပေါ်နေစဉ် အကွက်များ မပေါ်ရ ·
  // zoom ချဲ့၍ Ward ပျောက်မှ အကွက်များ ပြန်ပေါ်ရမည် (တောင်းဆိုချက် 2026-09-25)
  it('🏠 Ward မြင်ရသည့် zoom တွင် အကွက် ဖျောက် — Ward ပျောက်မှ ပြန်ပေါ် (ဦးစားပေး)', () => {
    // z6–16 — Ward (3–16) မြင်ရ → အကွက် (17+) မပါရ (zoom အပိုင်းအခြား ထပ်နေသည့် အခြေအနေမှာပါ)
    for (const z of [6, 12, 14, 16]) {
      expect(visibleSets(both, z).map((s) => s.id)).toEqual(['dagon-seikkan-area']);
    }
    // z17+ — Ward ပျောက် → အကွက် ပြန်ပေါ်
    for (const z of [17, 18, 20]) {
      expect(visibleSets(both, z).map((s) => s.id)).toEqual(['dagon-seikkan']);
    }
  });

  it('🏠 Ward ပိတ်ထားလျှင် (visible=false) အကွက် ကိုယ့်ပိုင်းအခြားအတိုင်း ဆက်ပြ', () => {
    // Ward ပိတ် — ဦးစားပေး စည်းမျဉ်း မအုပ်တော့ · အကွက် minZoom (17) အတိုင်း
    expect(visibleSets([qgisSet, { ...wardSet, visible: false }], 14).map((s) => s.id)).toEqual([]);
    expect(visibleSets([qgisSet, { ...wardSet, visible: false }], 18).map((s) => s.id)).toEqual(['dagon-seikkan']);
    // Ward မရှိသော index — အကွက်သာ ရှိလျှင်လည်း အတိအကျ
    expect(visibleSets([qgisSet], 14)).toEqual([]);
    expect(visibleSets([qgisSet], 17).map((s) => s.id)).toEqual(['dagon-seikkan']);
  });

  it('🏠 area မပါသော layer စာရင်း (အကွက်သာ) — အတိအကျ အတိုင်း', () => {
    const other = { ...qgisSet, id: 'p2', minZoom: 0, maxZoom: null };
    expect(visibleSets([other], 5).map((s) => s.id)).toEqual(['p2']);
    expect(visibleSets([other, wardSet], 5).map((s) => s.id)).toEqual(['dagon-seikkan-area']);
  });

  // 🚫 ထုတ်လုပ်မှု ဒေတာ (index.json) — DagonSeikkan_0 min0/max17 · Wards_2 min2/max16
  // z18 တွင် အကွက် လုံးဝ ပျောက်ခဲ့သည် (ပြဿနာ 2026-09-29) — အကွက် ဆက်ပေါ်ရမည်
  it('🚫 ထုတ်လုပ်မှု ဒေတာ (အကွက် max 17 · ရပ်ကွက် max 16) — z18 တွင် အကွက် ဆက်ပေါ်ရ', () => {
    const prod = [{ ...qgisSet, minZoom: 0, maxZoom: 17 }, { ...wardSet, minZoom: 2, maxZoom: 16 }];
    for (const z of [17, 18, 19]) {
      expect(visibleSets(prod, z).map((s) => s.id)).toEqual(['dagon-seikkan']);
    }
    // ချုံ့ထားစဉ် (z14) မူ ရပ်ကွက် သာ — Ward ဦးစားပေး စည်းမျဉ်း မပြောင်း
    expect(visibleSets(prod, 14).map((s) => s.id)).toEqual(['dagon-seikkan-area']);
  });
});

describe('plotCount · areaLabel · zoomHintFor', () => {
  it('အကွက် အရေအတွက် (kind=plot သာ ပေါင်း)', () => {
    expect(plotCount([qgisSet, wardSet])).toBe(386);
    expect(plotCount([wardSet])).toBe(0);
  });
  it('ရပ်ကွက် နာမည် — "59 Ward" (popup တွင် ပြရန်)', () => {
    expect(areaLabel([qgisSet, wardSet])).toBe('59 Ward');
    expect(areaLabel([qgisSet])).toBe('');
  });
  it('QGIS minZoom အောက် ရောက်နေလျှင် ချဲ့ရမည့် zoom ပြန်သည် (z14/z16 → 17)', () => {
    expect(zoomHintFor([qgisSet, wardSet], 6)).toBe(17);
    expect(zoomHintFor([qgisSet, wardSet], 14)).toBe(17);
    expect(zoomHintFor([qgisSet, wardSet], 16)).toBe(17);
  });
  it('minZoom ရောက်ပြီးလျှင် သတိပေးချက် မလို — ချဲ့ထားသည့် zoom တွင်လည်း အကွက် မပျောက်', () => {
    expect(zoomHintFor([qgisSet, wardSet], 17)).toBe(null);
    expect(zoomHintFor([qgisSet, wardSet], 18)).toBe(null);
    expect(zoomHintFor([qgisSet, wardSet], 20)).toBe(null);
  });
  it('နယ်နိမိတ် မရှိလျှင် QGIS minZoom အတိုင်း — zoom 16 တွင် 17 (ချဲ့ရန်)', () => {
    expect(zoomHintFor([qgisSet], 16)).toBe(17);
    expect(zoomHintFor([qgisSet], 17)).toBe(null);
    expect(zoomHintFor([qgisSet], 19)).toBe(null);
  });

  // 🏠 ထုတ်လုပ်မှု ဒေတာ (အကွက် minZoom = null · ရပ်ကွက် max 15) — အကွက်၏ minZoom မရှိသဖြင့်
  // ယခင် သတိပေးချက် လုံးဝ မပေါ်ခဲ့ပါ — "အကွက်" နှိပ်၍ ရပ်ကွက် သာ ပေါ်သဖြင့် "အကွက် မပေါ်ဘူး"
  // ဟု ထင်ရသည် (ပြဿနာ 2026-10-01: စာရင်းသွင်းသည့် မြေပုံတွင် QGIS အကွက် မပေါ်ခြင်း)။
  // → Ward ဦးစားပေး စည်းမျဉ်းအတွက် Ward ပျောက်သည့် zoom (max+1) ကို ပြန်ရမည်
  it('🏠 အကွက် minZoom မရှိသော်လည်း Ward ဖျောက်ထားလျှင် Ward ပျောက်သည့် zoom ပြန်သည်', () => {
    const prod = [{ ...qgisSet, minZoom: null, maxZoom: 17 }, { ...wardSet, minZoom: 2, maxZoom: 15 }];
    expect(zoomHintFor(prod, 8)).toBe(16);
    expect(zoomHintFor(prod, 10)).toBe(16);
    expect(zoomHintFor(prod, 15)).toBe(16);
    // z16+ — Ward (max 15) ပျောက် → အကွက် မြင်ရ → သတိပေးချက် မလို
    expect(zoomHintFor(prod, 16)).toBe(null);
    expect(zoomHintFor(prod, 19)).toBe(null);
  });
});

describe('unionBbox · boundsIntersect', () => {
  it('layer များ၏ bbox ပေါင်းသည်', () => {
    expect(unionBbox([qgisSet, wardSet])).toEqual([16.835221, 96.24983, 16.842732, 96.256806]);
  });
  it('bbox မရှိလျှင် null ✓', () => {
    expect(unionBbox([{ bbox: null }])).toBe(null);
    expect(unionBbox([])).toBe(null);
  });
  it('ထပ်နေသော မြင်ကွင်း → true · ဝေးနေလျှင် → false (အကွက်ရှိရာ ရွှေ့ပြရန်)', () => {
    expect(boundsIntersect([16.7, 96.0, 17.0, 96.4], [16.8, 96.2, 16.9, 96.3])).toBe(true);
    expect(boundsIntersect([16.7, 96.0, 17.0, 96.2], [16.8, 96.5, 16.9, 96.6])).toBe(false);
  });
  it('မသိသော တန်ဖိုး → true (မြေပုံကို မရွှေ့ရ)', () => {
    expect(boundsIntersect(null, [1, 2, 3, 4])).toBe(true);
    expect(boundsIntersect([1, 2, 3, 4], null)).toBe(true);
  });
});

describe('paddedView (မြင်ကွင်း ချဲ့ — label ရွေးရန်)', () => {
  it('view ကို ratio ဆ ချဲ့သည် (25% → တစ်ဘက် 12.5% မဟုတ် — အလုံးစုံ 25%)', () => {
    // 1° × 1° view ကို 50% ချဲ့ — span ၏ 50% (တစ်ဘက် 0.25°) စီ
    expect(paddedView([16.0, 96.0, 17.0, 97.0], 0.5)).toEqual([15.5, 95.5, 17.5, 97.5]);
    // 25% — span ၏ 25% (တစ်ဘက် 0.25°... 1° span → တစ်ဘက် 0.25°) စီ
    expect(paddedView([16.0, 96.0, 17.0, 97.0], 0.25)).toEqual([15.75, 95.75, 17.25, 97.25]);
  });
  it('ratio မပေးလျှင် 0.5 (ပုံမှန်)', () => {
    expect(paddedView([10.0, 20.0, 12.0, 24.0])).toEqual([9.0, 18.0, 13.0, 26.0]);
  });
  it('view မရလျှင် null (ခေါ်သည့် နေရာက ဆုံးဖြတ်)', () => {
    expect(paddedView(null)).toBe(null);
    expect(paddedView(null, 0.25)).toBe(null);
  });
  it('ချဲ့ထားသည့် view ထဲ စပ်နား feature ပါဝင်သည် (boundsIntersect နှင့် တွဲသုံး)', () => {
    const view = [16.0, 96.0, 16.01, 96.01]; // မြင်ကွင်း အလွန် သေး
    const padded = paddedView(view, 0.5);
    // မြင်ကွင်း အပြင်ဘက် နားနား feature — pad ထဲ ပါ
    expect(boundsIntersect(padded, [16.015, 96.015, 16.02, 96.02])).toBe(true);
    expect(boundsIntersect(view, [16.015, 96.015, 16.02, 96.02])).toBe(false);
  });
});

// 🧱 ညာဘက် အောက်ထောင့် ခလုတ်စု (အကွက်/နယ်နိမိတ်) အောက်တွင် အကွက်နံပါတ် ခိုးမပေါ်စေရ —
// PlotsLayer က label များကို ဤ စည်းဖြင့် စစ်ထုတ်သည် (၂၀၂၆-၁၀-၀၈ တိုင်ချက်)
describe('pointInRect (ထောင့် ခလုတ်စု အောက် နံပါတ် ဖျောက်ရန်)', () => {
  const rect = { x: 100, y: 50, w: 60, h: 40 };
  it('အတွင်းမှတ် → true · အပြင်မှတ် → false', () => {
    expect(pointInRect({ x: 130, y: 70 }, rect)).toBe(true);
    expect(pointInRect({ x: 100, y: 50 }, rect)).toBe(true); // ဘယ်အပေါ်ထောင့် (= ခလုတ်စု၏ ထိပ်)
    expect(pointInRect({ x: 160, y: 90 }, rect)).toBe(true); // ညာအောက်ထောင့်
    expect(pointInRect({ x: 99, y: 70 }, rect)).toBe(false);
    expect(pointInRect({ x: 130, y: 91 }, rect)).toBe(false);
  });
  it('pad — tooltip သည် anchor အလယ်တွင်သာ ရှိသဖြင့် အစွန်းမှ ကျော်ထွက်သည့် anchor ကိုပါ ဖမ်းသည်', () => {
    expect(pointInRect({ x: 95, y: 45 }, rect)).toBe(false);
    expect(pointInRect({ x: 95, y: 45 }, rect, 12)).toBe(true);
    expect(pointInRect({ x: 172, y: 80 }, rect, 12)).toBe(true);
    expect(pointInRect({ x: 172, y: 80 }, rect, 0)).toBe(false);
    // pad သည် အနုတ် ဖြစ်လာလျှင် 0 အတိုင်း သာ (box ကျဉ်း၍ နံပါတ် ပြန်ပေါက်မစေရ)
    expect(pointInRect({ x: 95, y: 45 }, rect, -50)).toBe(false);
  });
  it('point/rect မရ · တန်ဖိုး မမှန် (NaN) → false — စစ်ထုတ်ခြင်း မလုပ်ဘဲ label ပုံမှန် ချိတ်စေရ', () => {
    expect(pointInRect(null, rect)).toBe(false);
    expect(pointInRect({ x: 130, y: 70 }, null)).toBe(false);
    expect(pointInRect({ x: NaN, y: 70 }, rect)).toBe(false);
    expect(pointInRect({ x: 130, y: 70 }, { x: 100, y: 50, w: undefined, h: 40 })).toBe(false);
    expect(pointInRect({ x: 130, y: 70 }, { x: 100, y: 50, w: 60 })).toBe(false);
  });
});

// QGIS ၏ layer scale visibility ကဲ့သို့ — zoom အပိုင်းအခြား ရောက်သည်နှင့် ခလုတ် မနှိပ်ဘဲ ပေါ်ရန်
describe('autoShowAtView (QGIS zoom ရောက်လျှင် အလိုအလျောက် ဖွင့်)', () => {
  const both = [qgisSet, wardSet];
  const near = [16.7, 96.0, 17.0, 96.4]; // အကွက် နေရာ ပါသည့် မြင်ကွင်း
  const far = [21.8, 96.0, 22.0, 96.2]; // မန္တလေး — အကွက် နေရာ မပါ

  it('zoom အပိုင်းအခြား ရောက်ပြီး ဒေတာ မြင်ကွင်းထဲ ပါလျှင် true (အကွက် z17 · ရပ်ကွက် z14)', () => {
    expect(autoShowAtView(both, 17, near)).toBe(true);
    expect(autoShowAtView(both, 14, near)).toBe(true);
  });

  it('zoom အပိုင်းအခြား မရောက်သေးလျှင် false (z2 — ဘယ် layer မှ မမြင်ရ)', () => {
    expect(autoShowAtView(both, 2, near)).toBe(false);
    expect(autoShowAtView([qgisSet], 16, near)).toBe(false); // အကွက် min 17
  });

  it('မြင်ကွင်း မထိကြလျှင် false — အခြား မြို့ကို ကြည့်နေစဉ် ဖိုင်ကြီး မဆွဲရ', () => {
    expect(autoShowAtView(both, 17, far)).toBe(false);
  });

  it('bbox/မြင်ကွင်း မရလျှင် zoom အပိုင်းအခြားသာ စစ်သည် (မြေပုံ မပျက်စေရ)', () => {
    expect(autoShowAtView([{ ...qgisSet, bbox: null }], 17, null)).toBe(true);
    expect(autoShowAtView([], 17, near)).toBe(false);
    expect(autoShowAtView(null, 17, near)).toBe(false);
  });
});

describe('PLOTS_INDEX_URL', () => {
  it('public/plots/index.json ကို ညွှန်သည် (vite public folder)', () => {
    expect(PLOTS_INDEX_URL).toBe('/plots/index.json');
  });
});

describe('labelPointOf (label ကို polygon အတွင်း ထား — QGIS ပုံစံ)', () => {
  it('rect polygon → centroid (အတွင်း) ပြန်သည် [lat, lng]', () => {
    // (0,0)-(2,3) rectangle — centroid (1.5, 1)
    const g = { type: 'Polygon', coordinates: [[[0, 0], [3, 0], [3, 2], [0, 2], [0, 0]]] };
    expect(labelPointOf(g)).toEqual([1, 1.5]);
  });

  it('concave (L-ပုံ) → centroid အပြင် ရောက်လျှင် အတွင်းအမှတ် ပြန်သည်', () => {
    // L-ပုံ — centroid သည် အနားကွက်ထဲ (polygon အပြင်)
    const g = { type: 'Polygon', coordinates: [
      [[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10], [0, 0]],
    ] };
    const p = labelPointOf(g);
    expect(p).not.toBe(null);
    const [lat, lng] = p;
    // ပြန်ရလာသည့် အမှတ်သည် polygon အတွင်း တကယ် ရှိရမည်
    const inside = (x, y) => {
      let c = false;
      const ring = g.coordinates[0];
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        if ((ring[i][1] > y) !== (ring[j][1] > y) && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c;
      }
      return c;
    };
    expect(inside(lng, lat)).toBe(true);
  });

  it('MultiPolygon → အကြီးဆုံး polygon အတွင်းမှ ပြန်သည်', () => {
    const g = { type: 'MultiPolygon', coordinates: [
      [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
      [[[10, 10], [14, 10], [14, 14], [10, 14], [10, 10]]],
    ] };
    const [lat, lng] = labelPointOf(g);
    expect(lat).toBeCloseTo(12, 5);
    expect(lng).toBeCloseTo(12, 5);
  });

  it('point/line geometry → null (bbox-center ဆက်သုံး)', () => {
    expect(labelPointOf({ type: 'Point', coordinates: [96, 16] })).toBe(null);
    expect(labelPointOf({ type: 'LineString', coordinates: [[0, 0], [1, 1]] })).toBe(null);
    expect(labelPointOf(null)).toBe(null);
    expect(labelPointOf({ type: 'Polygon', coordinates: [] })).toBe(null);
  });

  it('degenerate ring (အမှတ် < 3) → null', () => {
    expect(labelPointOf({ type: 'Polygon', coordinates: [[[0, 0], [1, 1]]] })).toBe(null);
  });
});

// ============================================================
//  ⚠️ ကိုဩဒိနိတ် တိကျမှု — "အကွက်နံပါတ် အကွက်အလယ် မပေါ်" ပြန်မဖြစ်စေရ
// ------------------------------------------------------------
//  တကယ် ဖြစ်ခဲ့သည် — မြန်မာ ကိုဩဒိနိတ် (lng ~96 · lat ~16) ကို absolute တန်ဖိုးဖြင့်
//  shoelace/centroid တွက်လျှင် ~1600 အဆင့် မြှောက်ကိန်းများ ချေဖျက်ခံရပြီး ဧရိယာ (~1e-8)
//  မြုပ်သွားသည် → centroid သည် အကွက် ၁ ကွက်အတွက် **၁၉ မီတာ** အထိ လွဲခဲ့သည်
//  (မြေပုံပေါ်တွင် နံပါတ်က အကွက် အလယ်မှာမဟုတ်ဘဲ အနား/အပြင် ရောက်နေသည်)။
//  ဖြေရှင်း — ရှေးဦး vertex ကို origin ယူ၍ (ကိန်းသေးများဖြင့်) တွက်ပြီးမှ ပြန်ပေါင်းသည်။
// ============================================================
describe('labelPointOf — ကိုဩဒိနိတ် တိကျမှု (origin shift မရှိလျှင် မီတာ ဆယ်ဂဏန်း လွဲသည်)', () => {
  /** မီတာ အကွာအဝေး (မြန်မာ latitude ခန့်မှန်း) */
  const meters = (a, b) => Math.hypot((a[1] - b[1]) * 110574, (a[0] - b[0]) * 111320 * Math.cos((16.84 * Math.PI) / 180));

  /** Yangon အနီး ~၂၀ မီတာ စတုရန်း (QGIS data ၏ အရွယ်အစားအတိုင်း) */
  const square = (cx, cy, d = 0.0001) => ({
    type: 'Polygon',
    coordinates: [[[cx - d, cy - d], [cx + d, cy - d], [cx + d, cy + d], [cx - d, cy + d], [cx - d, cy - d]]],
  });

  it('Yangon ကိုဩဒိနိတ်ရှိ အကွက် → label သည် အလယ် (၅ ဆင်တီမီတာ အတွင်း)', () => {
    const p = labelPointOf(square(96.254638, 16.839241));
    const err = meters([16.839241, 96.254638], p);
    expect(err, `label သည် အလယ်မှ ${err.toFixed(2)} မီတာ လွဲနေသည်`).toBeLessThan(0.05);
  });

  it('တည်နေရာ ရွှေ့လျှင် label လည်း ထိုအတိုင်း ရွှေ့ရမည် (translation invariance)', () => {
    const a = labelPointOf(square(0.1, 0.1));
    const b = labelPointOf(square(96.254638, 16.839241));
    expect(b[0] - a[0]).toBeCloseTo(16.739241, 8);
    expect(b[1] - a[1]).toBeCloseTo(96.154638, 8);
  });

  it('တကယ့် QGIS data (၃၈၆ အကွက်) — label တိုင်း ကိုယ့်အကွက် အတွင်း · အလယ်တွင်', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const gj = JSON.parse(readFileSync(resolve(here, '../../public/plots/dagon-seikkan.geojson'), 'utf8'));
    const ringOf = (g) => (g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0]);
    const inside = (pt, ring) => {
      const [px, py] = pt;
      let c = false;
      for (let i = 0, n = ring.length, j = n - 1; i < n; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    /** ring ဧရိယာ centroid (ကိုယ်တိုင် — origin shift ဖြင့်) */
    const centroid = (ring) => {
      const ox = ring[0][0], oy = ring[0][1];
      let ar = 0, cx = 0, cy = 0;
      for (let i = 0, n = ring.length; i < n; i++) {
        const ax = ring[i][0] - ox, ay = ring[i][1] - oy, bx = ring[(i + 1) % n][0] - ox, by = ring[(i + 1) % n][1] - oy;
        const f = ax * by - bx * ay;
        ar += f; cx += (ax + bx) * f; cy += (ay + by) * f;
      }
      ar /= 2;
      return [ox + cx / (6 * ar), oy + cy / (6 * ar)];
    };
    let outside = 0, worst = 0;
    for (const f of gj.features) {
      const p = labelPointOf(f.geometry);
      const pt = [p[1], p[0]];
      const ring = ringOf(f.geometry);
      if (!inside(pt, ring)) outside += 1;
      const xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]);
      const diag = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      const c = centroid(ring);
      worst = Math.max(worst, Math.hypot(pt[0] - c[0], pt[1] - c[1]) / diag);
    }
    expect(gj.features.length).toBe(386);
    expect(outside, 'အကွက် အပြင် ရောက်နေသော label ရှိသည်').toBe(0);
    expect(worst, `label သည် အကွက် အလယ်မှ ${(worst * 100).toFixed(1)}%% လွဲနေသည်`).toBeLessThan(0.02);
  });
});

// ============================================================
//  label တွင် ပြမည့် ကော်လံ ရွေးချယ်မှု — Plot No · Ward · အကျယ် (Size)
//  Admin က "နံပါတ်နှင့်အတူ အကျယ်ကိုပါ ပြချင်" ဆိုသည့် တောင်းဆိုချက် — QGIS export ထဲ
//  အကျယ် ကော်လံ မပါလျှင် polygon ဧရိယာကို ကိုယ်တိုင် တွက်၍ ပြရမည်။
// ============================================================
describe('labelFieldsOf', () => {
  const base = { labelField: 'Plot_No', labelFields: null };

  it('ရွေးမထားလျှင် import ချိန် ကော်လံ တစ်ခုတည်း', () => {
    expect(labelFieldsOf(base)).toEqual(['Plot_No']);
    expect(labelFieldsOf({ labelField: null })).toEqual([]);
    expect(labelFieldsOf(null)).toEqual([]);
  });

  it('ရွေးထားလျှင် ထို အစီအစဉ်အတိုင်း (ဗလာ/null entries ချန်)', () => {
    expect(labelFieldsOf({ ...base, labelFields: ['Plot_No', '__area_sqft'] })).toEqual(['Plot_No', '__area_sqft']);
    expect(labelFieldsOf({ ...base, labelFields: ['Ward', null, '', 'Plot_No'] })).toEqual(['Ward', 'Plot_No']);
  });
});

describe('labelTextOf', () => {
  const set = { kind: 'plot', labelField: 'Plot_No', labelFields: null };
  const feature = {
    type: 'Feature',
    properties: { Plot_No: 773.0, Ward: '59 Ward', lot: '773' },
    geometry: rectAt(16.8378, 96.2541, 20, 30),
  };

  it('plot နံပါတ် — normalizeLot (773.0 → 773)', () => {
    expect(labelTextOf(set, feature)).toBe('773');
  });

  it('ကော်လံ များ စုထားလျှင် " · " ဖြင့် ဆက် (Plot No · Ward)', () => {
    const s = { ...set, labelFields: ['Plot_No', 'Ward'] };
    expect(labelTextOf(s, feature)).toBe('773 · 59 Ward');
  });

  it('အကျယ် (Size) — polygon မှ တွက်သည် (20 × 30 m = 600 m²)', () => {
    const s = { ...set, labelFields: ['Plot_No', '__area_sqm'] };
    expect(labelTextOf(s, feature)).toBe('773 · 600 m²');
    const sqft = labelTextOf({ ...set, labelFields: ['__area_sqft'] }, feature);
    expect(sqft).toMatch(/^6,4\d\d sq ft$/); // 600 m² ≈ 6,458 sq ft
  });

  it('တန်ဖိုး မရှိသည့် ကော်လံ ကျော် · အားလုံး မရလျှင် import ကော်လံသို့ ပြန်', () => {
    const sparse = { type: 'Feature', properties: { Plot_No: 148 }, geometry: feature.geometry };
    expect(labelTextOf({ ...set, labelFields: ['Ward', 'Plot_No'] }, sparse)).toBe('148');
    // ရွေးထားသည့် ကော်လံ လုံးဝ မရ + import ကော်လံရှိ → ထိုစာသား ပြသည် (label မပျောက်စေရ)
    expect(labelTextOf({ ...set, labelFields: ['Ward'] }, sparse)).toBe('148');
    expect(labelTextOf({ ...set, labelFields: ['Plot_No', '__area_sqft'] }, sparse)).toBe('148 · 6,458 sq ft');
    // geometry မရှိ/ပျက်နေလျှင် အကျယ် မထည့် (label မပျက်စေရ)
    const noGeom = { type: 'Feature', properties: { Plot_No: 148 } };
    expect(labelTextOf({ ...set, labelFields: ['Plot_No', '__area_sqft'] }, noGeom)).toBe('148');
    expect(labelTextOf({ ...set, labelFields: ['__area_sqm'] }, noGeom)).toBe('148'); // import ကော်လံသို့ ပြန်
  });

  it('ကော်လံ ဖြုတ်ထားလျှင် (labelFields = []) import ကော်လံအတိုင်း', () => {
    expect(labelTextOf({ ...set, labelFields: [] }, feature)).toBe('773');
  });
});

describe('polygonAreaSqm', () => {
  it('ရိုးရိုး စတုရန်းပုံ 20 × 30 m → 600 m² (±1%)', () => {
    const a = polygonAreaSqm(rectAt(16.8378, 96.2541, 20, 30));
    expect(a).toBeGreaterThan(594);
    expect(a).toBeLessThan(606);
  });

  it('လတ္တီတွဒ် မတူခြင်းကို ထည့်သွင်းတွက် (တရုတ်/မြန်မာ နှစ်ခုလုံးတွင် တူညီ)— origin shift မပါလျှင် ဤစမ်း ကျမည်', () => {
    for (const lat of [16.8, 47.2, -33.9]) {
      const a = polygonAreaSqm(rectAt(lat, 96.2, 40, 40));
      expect(Math.abs(a - 1600) / 1600).toBeLessThan(0.01);
    }
  });

  it('MultiPolygon — အကြီးဆုံး အပိုင်း · point/line → null', () => {
    const multi = {
      type: 'MultiPolygon',
      coordinates: [rectAt(16.8378, 96.2541, 10, 10).coordinates, rectAt(16.838, 96.255, 20, 30).coordinates],
    };
    expect(Math.round(polygonAreaSqm(multi))).toBe(600);
    expect(polygonAreaSqm({ type: 'Point', coordinates: [96.2, 16.8] })).toBe(null);
    expect(polygonAreaSqm(null)).toBe(null);
  });
});

describe('splitColor — QGIS rgba → color input (hex) + ဖျော့မှု', () => {
  it('rgba → hex + alpha (Ward layer ၏ 0.66 ။ မခွဲလျှင် အကွက် တောင်းတင်း ဖြစ်မည်)', () => {
    expect(splitColor('rgba(27,155,255,0.6666666666666666)')).toEqual({ hex: '#1b9bff', alpha: 0.6666666666666666 });
    expect(splitColor('rgba(0,255,6,1.0)')).toEqual({ hex: '#00ff06', alpha: 1 });
    expect(splitColor('rgb(15, 225, 0)')).toEqual({ hex: '#0fe100', alpha: 1 });
  });

  it('hex (#rrggbb · #rgb) — alpha မသတ်မှတ် (null = မပြောင်း)', () => {
    expect(splitColor('#22c55e')).toEqual({ hex: '#22c55e', alpha: null });
    expect(splitColor('#0F0')).toEqual({ hex: '#00ff00', alpha: null });
    expect(splitColor('')).toEqual({ hex: null, alpha: null });
    expect(splitColor('javascript:alert(1)')).toEqual({ hex: null, alpha: null });
  });
});

describe('formatSize', () => {
  it('sqft · m² · acre', () => {
    expect(formatSize('__area_sqm', 600)).toBe('600 m²');
    expect(formatSize('__area_sqft', 600)).toBe('6,458 sq ft');
    expect(formatSize('__area_acre', 4046.8564224)).toBe('1.000 acre');
    expect(formatSize('__area_sqft', 0)).toBe('');
    expect(formatSize('__area_sqft', null)).toBe('');
  });

  it('SIZE_KEYS — server နှင့် တူညီရမည် (route/plots.js SIZE_FIELDS)', () => {
    expect(SIZE_KEYS).toEqual(['__area_sqft', '__area_sqm', '__area_acre']);
  });
});

describe('indexFingerprint — Admin ပြောင်းလဲမှု ဖမ်းမိရမည်', () => {
  const base = [{
    id: 'p', hash: 'abc', count: 10, visible: true, labelField: 'Plot_No',
    labelFields: null, minZoom: 16, maxZoom: 19, style: { fill: '#00ff06', fillOpacity: 1 },
  }];

  it('မပြောင်းလျှင် တူညီ', () => {
    expect(indexFingerprint(base)).toBe(indexFingerprint([{ ...base[0] }]));
  });

  it('fill ဖျော့မှု/အရောင် · label ကော်လံ · zoom ပြောင်းလျှင် ကွဲ', () => {
    const fp = indexFingerprint(base);
    expect(indexFingerprint([{ ...base[0], style: { fill: '#00ff06', fillOpacity: 0.4 } }])).not.toBe(fp);
    expect(indexFingerprint([{ ...base[0], style: { fill: '#ff0000', fillOpacity: 1 } }])).not.toBe(fp);
    expect(indexFingerprint([{ ...base[0], labelFields: ['Plot_No', '__area_sqft'] }])).not.toBe(fp);
    expect(indexFingerprint([{ ...base[0], minZoom: 15 }])).not.toBe(fp);
  });
});

describe('parsePlotsIndex — labelFields (DB index)', () => {
  it('labelFields ကို ယူသည် · မပါလျှင် null (import ကော်လံ တစ်ခုတည်း)', () => {
    const withSel = parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', labelField: 'Plot_No', labelFields: ['Plot_No', '__area_sqm'] }] });
    expect(withSel.sets[0].labelFields).toEqual(['Plot_No', '__area_sqm']);
    const noSel = parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', labelField: 'Plot_No' }] });
    expect(noSel.sets[0].labelFields).toBe(null);
    expect(labelFieldsOf(noSel.sets[0])).toEqual(['Plot_No']);
  });
});

// 🎯 ရှာဖွေမှု ရလဒ် (Plot_No / Ward) ကို ချဲ့ပြသည့် zoom — QGIS ၏ `maxZoom: 0` ကို မယုံရ
// (ပြဿနာ 2026-10-06 — \"Plot_No/Ward ရှာလျှင် မြေပုံ တစ်ကမ္ဘာလုံး ချုံ့သွားသည်၊ အကွက်ကို အနီးကပ် မပြဘူး\")
describe('fitMaxZoom — ရှာရင် အကွက်ဆီ ချဲ့ပြရန် maxZoom (zoom out ပြဿနာ ပြန်မဖြစ်စေရ)', () => {
  // ထုတ်လုပ်မှု ဒေတာအတိုင်း — NorthDagon_1 = maxZoom 0 · DagonSeikkan_0 = minZoom 0/maxZoom 17
  const prodZero = { kind: 'plot', setId: 'northdagon-1', setKind: 'plot', minZoom: null, maxZoom: 0 };
  const prod17 = { kind: 'plot', setId: 'dagonseikkan-0', setKind: 'plot', minZoom: 0, maxZoom: 17 };

  it('🚫 maxZoom = 0 (QGIS အကန့်အသတ်) ဖြစ်လျှင် zoom 0 သို့ မချုံ့ရ — အကွက် zoom အထိ ချဲ့သည်', () => {
    expect(fitMaxZoom(prodZero)).toBe(PLOT_FIT_MAX_ZOOM);
    expect(fitMaxZoom(prodZero)).toBeGreaterThanOrEqual(17);
    expect(fitMaxZoom(prod17)).toBe(PLOT_FIT_MAX_ZOOM);
  });

  it('ဘယ် ဒေတာ ဖြစ်လည်း 0 (တစ်ကမ္ဘာလုံး) ပြန်မပေးရ', () => {
    const cases = [
      prodZero, prod17, { kind: 'plot' }, { kind: 'plot', maxZoom: null },
      { kind: 'plot', minZoom: null, maxZoom: null }, {},
    ];
    for (const c of cases) expect(fitMaxZoom(c)).toBeGreaterThan(0);
  });

  it('minZoom က default အထက် ဖြစ်လျှင် minZoom ကို လေးစား (ချဲ့ပြီးချိန် အကွက် ပျောက်မနေရ)', () => {
    expect(fitMaxZoom({ kind: 'plot', minZoom: 20, maxZoom: 0 })).toBe(20);
  });

  it('ရပ်ကွက်/နယ်နိမိတ် (area) — သတ်မှတ် maxZoom အတိုင်း · မမှန် လျှင် area default', () => {
    expect(fitMaxZoom({ kind: 'area', minZoom: 3, maxZoom: 16 })).toBe(16);
    expect(fitMaxZoom({ kind: 'area', maxZoom: 0 })).toBe(AREA_FIT_MAX_ZOOM);
    expect(fitMaxZoom({ kind: 'area' })).toBe(AREA_FIT_MAX_ZOOM);
    // area default ထက် ကြီးသော maxZoom — area default တွင် ကန့် (အလွန်ဝေး မချဲ့ရ)
    expect(fitMaxZoom({ kind: 'area', maxZoom: 19 })).toBe(AREA_FIT_MAX_ZOOM);
  });

  it('/plots/search ရလဒ် (= kind plot + setKind area) — ရပ်ကွက် အတိုင်း', () => {
    expect(fitMaxZoom({ kind: 'plot', setKind: 'area', maxZoom: 16 })).toBe(16);
    expect(fitMaxZoom({ kind: 'plot', setKind: 'plot', maxZoom: 0 })).toBe(PLOT_FIT_MAX_ZOOM);
  });
});

// 🎨 ရွေးချယ်မှု အရောင် — QGIS import panel မှ ချိန်သည် (MapSearchBox က အကွက် ဘောင်ခတ်ရာတွင် သုံး)
describe('selectColorOf — ဖျောက် လို့မရသည့် အကွက်ဘောင်ခတ်အရောင်', () => {
  it('မသတ်မှတ်လျှင် ပုံသေ အနီ', () => {
    expect(selectColorOf(null)).toBe(SELECT_COLOR_DEFAULT);
    expect(selectColorOf({})).toBe(SELECT_COLOR_DEFAULT);
    expect(selectColorOf({ style: {} })).toBe(SELECT_COLOR_DEFAULT);
    expect(SELECT_COLOR_DEFAULT).toBe('#ea4335');
  });

  it('/plots/search ရလဒ် (top-level) ကို ယူသည်', () => {
    expect(selectColorOf({ selectColor: '#123456' })).toBe('#123456');
    expect(selectColorOf({ selectColor: '#abc' })).toBe('#aabbcc'); // ၃ လုံး hex → ၆ လုံး
    expect(selectColorOf({ selectColor: 'rgba(255,0,0,0.5)' })).toBe('#ff0000');
  });

  it('/plots/index.json set (style.selectColor) ကိုလည်း ယူသည်', () => {
    expect(selectColorOf({ style: { selectColor: '#00ff00' } })).toBe('#00ff00');
    expect(selectColorOf({ style: { fill: '#ff0000' } })).toBe(SELECT_COLOR_DEFAULT); // fill ကို မယူရ
  });

  it('မမှန်/ကျပန်း တန်ဖိုး လျှင် ပုံသေ (Leaflet ထဲ ကျပန်း စာသား မရောက်စေရ)', () => {
    for (const bad of ['red', '#zzz', 'javascript:alert(1)', 5, {}, []]) {
      expect(selectColorOf({ selectColor: bad })).toBe(SELECT_COLOR_DEFAULT);
    }
  });
});

describe('parsePlotsIndex — style.selectColor (Admin ချိန်ထားသည့် ရွေးချယ်မှု အရောင်)', () => {
  it('selectColor ကို ယူသည် · မပါလျှင် null', () => {
    const withSel = parsePlotsIndex({
      sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', style: { fill: '#ff0000', selectColor: '#00ffff' } }],
    });
    expect(withSel.sets[0].style.selectColor).toBe('#00ffff');
    const noSel = parsePlotsIndex({
      sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', style: { fill: '#ff0000' } }],
    });
    expect(noSel.sets[0].style.selectColor).toBe(null);
    expect(selectColorOf(noSel.sets[0])).toBe(SELECT_COLOR_DEFAULT);
  });
});

// ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — 2026-10-13 တောင်းဆိုချက်:
//   ‟Selection Type ကို Line Style ရွေးလို့လဲ ရချင်တယ်” — ယခင် `6 4` dashed ပုံသေ ခိုင်မာ
describe('selectStyleOf / selectDashArray — ရွေးချယ်မှု မျဉ်းပုံစံ', () => {
  it('မသတ်မှတ်လျှင် ပုံသေ = dash (ယခင် 6 4 dashed မပျက်စေရ)', () => {
    expect(SELECT_STYLE_DEFAULT).toBe('dash');
    expect(selectStyleOf(null)).toBe('dash');
    expect(selectStyleOf({})).toBe('dash');
    expect(selectStyleOf({ style: {} })).toBe('dash');
    expect(selectDashArray({})).toBe('6 4');
  });

  it('/plots/search (top-level) နှင့် index set (style.selectStyle) နှစ်မျိုးလုံး ယူသည်', () => {
    expect(selectStyleOf({ selectStyle: 'dot' })).toBe('dot');
    expect(selectStyleOf({ style: { selectStyle: 'solid' } })).toBe('solid');
    expect(selectDashArray({ selectStyle: 'dot' })).toBe('1 3');
    // အစိုင်အခဲ — Leaflet တွင် null (dashed မဟုတ်)
    expect(selectDashArray({ selectStyle: 'solid' })).toBe(null);
    expect(selectDashArray({ selectStyle: 'dashdot' })).toBe('6 4 1 4');
  });

  it('မမှန်/ကျပန်း တန်ဖိုး လျှင် မူလ dash (session မကျစေရ)', () => {
    for (const bad of ['wavy', 'SOLID ', 5, {}, [], 'javascript:alert(1)']) {
      expect(selectStyleOf({ selectStyle: bad })).toBe('dash');
      expect(selectDashArray({ selectStyle: bad })).toBe('6 4');
    }
  });

  it('SELECT_STYLES — key များ ထပ်မနေရ · client/server constantsSync နှင့် ညီရန်', () => {
    expect(SELECT_STYLE_KEYS).toEqual(['solid', 'dash', 'dot', 'dashdot']);
    expect(new Set(SELECT_STYLE_KEYS).size).toBe(SELECT_STYLE_KEYS.length);
  });
});

describe('parsePlotsIndex — style.selectStyle (Admin ချိန်ထားသည့် ရွေးချယ်မှု မျဉ်းပုံစံ)', () => {
  it('selectStyle ကို ယူသည် · မပါလျှင် null → client က dash ပြန်သုံး', () => {
    const withSel = parsePlotsIndex({
      sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', style: { fill: '#ff0000', selectStyle: 'dot' } }],
    });
    expect(withSel.sets[0].style.selectStyle).toBe('dot');
    const noSel = parsePlotsIndex({
      sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', style: { fill: '#ff0000' } }],
    });
    expect(noSel.sets[0].style.selectStyle).toBe(null);
    expect(selectStyleOf(noSel.sets[0])).toBe('dash');
  });
});

// 🏷 label ရွေးချယ်မှု (MAX_LABELS အတွင်း) — 2026-10-08 တိုင်ချက်:
//   ‟Zoom က အတူတူပဲ၊ မြေပုံ မြင်ရတဲ့ အပေါ်ပိုင်းလောက်ပဲ အကွက် ပေါ်နေတာ၊ အောက်ရောက်တာနဲ့ အကွက်နံပါတ် ပျောက်နေတယ်”
//   အကြောင်းရင်း — ကန့်သတ်ချက် (400) အတွင်း ယူသည့် အစီအစဉ်သည် **ဖိုင် အစီအစဉ်** (QGIS ၏
//   ထုတ်လုပ်သည့် အစီအစဉ် ≈ မြောက်→တောင်) ဖြစ်သဖြင့် ကွက် ၄၀၀ ကျော်သည့် နေရာတွင် မြောက်ဘက် အစုသာ
//   နံပါတ် ပေါ်ပြီး အောက်ဘက် (= တောင်ဘက်) လုံးဝ ပျောက်ခဲ့သည်။
describe('pickLabels — မြင်ကွင်း အတွင်း အားလုံး နံပါတ် ပေါ်ရန် (ဖိုင် အစီအစဉ် မဖြတ်ရ)', () => {
  // ကွက် အစစ် ပုံစံ — 25 m ခန့် ကွက် ၃၀ တန်း × ၅၀ တန်း (northdagon-1 ကဲ့သို့ ဖိုင် အစီအစဉ် = မြောက်→တောင်)
  const ROWS = 50;
  const COLS = 30;
  const LAT0 = 16.900;
  const LNG0 = 96.200;
  const STEP = 0.0004; // ≈ 44 m
  const grid = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      grid.push({
        item: { fl: `plot-${r}-${c}`, latLng: [LAT0 - r * STEP, LNG0 + c * STEP] },
        set: { id: 'northdagon-1' },
      });
    }
  }
  // view [s, w, n, e] — မြေပုံ အောက်ဘက် (တောင်ဘက်) အပိုင်း ကို ကြည့်နေသည်
  // (lat သည် row တိုးလျှင် ကျသည် — ‟မြေပုံ အောက်ဘက်” = တန်း ၄၀–၄၉)
  const view = [LAT0 - 49.5 * STEP, LNG0 - 0.003, LAT0 - 39.5 * STEP, LNG0 + (COLS * STEP) + 0.003];
  const inBox = (ll, v) => ll[0] >= v[0] && ll[0] <= v[2] && ll[1] >= v[1] && ll[1] <= v[3];

  it('မြင်ကွင်း အတွင်း ကွက် ≤ ကန့်သတ်ချက် ဖြစ်လျှင် အားလုံး ပြန်ပေးသည် (မူလ အစီအစဉ် မထိ)', () => {
    const few = grid.filter((x) => x.item.latLng[0] <= LAT0 - 46 * STEP); // အနိမ့်ဆုံး တန်း ၄ တန်း
    const picked = pickLabels(few, view, { max: 400 });
    expect(picked.map((x) => x.item.fl)).toEqual(few.map((x) => x.item.fl));
  });

  it('ကန့်သတ်ချက် ကျော်လျှင် — မြင်ကွင်းအတွင်း ကွက် အားလုံး နံပါတ် ရသည် (အောက်ဘက်လည်း မလွတ်)', () => {
    const pad = paddedView(view, 0.25);
    const inView = grid.filter((x) => inBox(x.item.latLng, view));
    const inPad = grid.filter((x) => inBox(x.item.latLng, pad));
    const MAX = inView.length; // မြင်ကွင်းအတွင်း အားလုံး ဖုံးရန် လုံလောက်သည့် ကန့်သတ်ချက်
    expect(inPad.length).toBeGreaterThan(MAX); // padded view တွင် ပိုရှိသည် (မဟုတ်လျှင် ဤ test သည် ကန့်သတ်ချက် မစမ်း)

    const picked = pickLabels(grid, view, { max: MAX });
    const got = new Set(picked.map((x) => x.item.fl));
    expect(picked.length).toBe(MAX);
    for (const c of inView) {
      expect(got.has(c.item.fl), `${c.item.fl} — မြင်ကွင်းအတွင်း ကွက် ဖြစ်လျက် နံပါတ် မရ`).toBe(true);
    }
    // ⚠️ ယခင် စနစ် (ဖိုင် အစီအစဉ် ပထမ MAX) က ဤ အခြေအနေကို ဖုံးနိုင်ခြင်း မရှိ — test က တကယ် ဖမ်းသည်
    const oldGot = new Set(inPad.slice(0, MAX).map((x) => x.item.fl));
    expect(inView.every((c) => oldGot.has(c.item.fl))).toBe(false);
  });

  it('ကန့်သတ်ချက် ကျော်လျှင် — ဖိုင် အစပိုင်း (မြောက်ဘက် အစု) မဟုတ်တော့ဘဲ အလယ်ဗဟို အနီးဆုံးကို ယူသည်', () => {
    const picked = pickLabels(grid, view, { max: 60 });
    const cLat = (view[0] + view[2]) / 2;
    expect(picked.length).toBe(60);
    // အလယ်ဗဟို နှစ်ဖက်လုံးတွင် ကွက် ရှိရမည် (မြောက်ဘက် အစုတည်း မဖြစ်ရ)
    expect(picked.some((x) => x.item.latLng[0] < cLat)).toBe(true);
    expect(picked.some((x) => x.item.latLng[0] > cLat)).toBe(true);
    // ဖိုင် အစီအစဉ် ပထမ ၆၀ (= မြောက်ဘက် အစွန်း တန်းများ) သည် လုံးဝ မပါရ
    const northmost = grid.slice(0, 60).map((x) => x.item.fl);
    const got = new Set(picked.map((x) => x.item.fl));
    expect(northmost.some((fl) => got.has(fl))).toBe(false);
  });

  it('မြင်ကွင်း မရ / latLng မရှိ / max မမှန် → ဗလာ (မြေပုံ မကျစေရ)', () => {
    expect(pickLabels(grid, null, { max: 10 })).toEqual([]);
    expect(pickLabels([{ item: {} }], view, { max: 10 })).toEqual([]);
    expect(pickLabels(grid, view, { max: 0 })).toEqual([]);
    expect(pickLabels([], view, { max: 10 })).toEqual([]);
    expect(pickLabels(null, view, { max: 10 })).toEqual([]);
  });
});

// 🖋 နံပါတ် အထူ (font-weight) — QGIS export ထဲ မပါသည့် app ချိန်ညှိချက် (2026-10-08 တောင်းဆိုချက်)
describe('labelWeight — နံပါတ် အထူ (parsePlotsIndex)', () => {
  it('သိမ်းထားသည့် အဆင့်ကို ယူသည် · မရှိ/မမှန်လျှင် null (CSS မူလ အတိုင်း — လက်ရှိ အသွင်အပြင် မပျက်)', () => {
    expect(labelWeightOf(700)).toBe(700);
    expect(labelWeightOf('800')).toBe(800);
    expect(labelWeightOf(undefined)).toBe(null);
    expect(labelWeightOf(null)).toBe(null);
    expect(labelWeightOf('')).toBe(null);
    expect(labelWeightOf(450)).toBe(null); // 100 တစ်ဆင့် မဟုတ်လျှင် ငြင်း
    expect(labelWeightOf('bold')).toBe(null); // ကျပန်း စာသား → CSS font-weight မဖြစ်စေရ
    expect(LABEL_WEIGHTS).toContain(400);
    expect(LABEL_WEIGHTS).not.toContain(null); // null သည် အဘိဓာန် မဟုတ်
  });

  it('server ၏ တားမြစ်စာရင်း (plotStylePatch.LABEL_WEIGHTS) နှင့် တူညီရမည် (drift ကာကွယ်)', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const src = readFileSync(resolve(here, '../../../server/src/lib/plotStylePatch.js'), 'utf8');
    const m = /export const LABEL_WEIGHTS = \[([^\]]+)\]/.exec(src);
    expect(m, 'server တွင် LABEL_WEIGHTS ရှိရမည်').toBeTruthy();
    const serverList = m[1].split(',').map((x) => Number(x.trim())).filter(Number.isFinite);
    expect(serverList).toEqual(LABEL_WEIGHTS);
    // မည်သည့် အဆင့်ကို ပို့လည်း accept/deny တူညီရမည် (တစ်ခုတည်း "ဟုတ်" ဖြစ်ရမည်)
    for (const w of LABEL_WEIGHTS) {
      expect(serverList.includes(w)).toBe(true);
      expect(labelWeightOf(w)).toBe(w);
    }
  });

  it('index.json ထဲက style.labelWeight ကို ယူသည်', () => {
    const idx = parsePlotsIndex({
      sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', style: { labelFont: '13.0px Arial', labelWeight: 700 } }],
    });
    expect(idx.sets[0].style.labelWeight).toBe(700);
    expect(idx.sets[0].style.labelPx).toBe(13);
    const none = parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', style: {} }] });
    expect(none.sets[0].style.labelWeight).toBe(null); // မသတ်မှတ် — CSS မူလ (600/800) အတိုင်း
    const junk = parsePlotsIndex({ sets: [{ id: 'a', file: 'a.geojson', kind: 'plot', style: { labelWeight: 'bold' } }] });
    expect(junk.sets[0].style.labelWeight).toBe(null);
  });
});
