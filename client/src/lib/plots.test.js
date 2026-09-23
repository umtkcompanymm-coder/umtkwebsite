// plots.js — guard tests (QGIS layer data: အရောင် · label · zoom အပိုင်းအခြား)
// index.json မရှိ/format မှား/entry မှား ဖြစ်လျှင်လည်း မြေပုံ UI မကျစေရ —
// ထို့ကြောင့် index ဖတ်ခြင်းကို သည်းခံစွာ (tolerant) စမ်းထားသည်။
import { describe, it, expect } from 'vitest';
import {
  parsePlotsIndex,
  plotsFileUrl,
  normalizeLot,
  labelFontCss,
  labelPx,
  fitLabelPx,
  layerVisibleAtZoom,
  visibleSets,
  plotCount,
  areaLabel,
  zoomHintFor,
  unionBbox,
  boundsIntersect,
  PLOTS_INDEX_URL,
} from './plots.js';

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
  it('visibleSets — zoom 12 တွင် ရပ်ကွက်သာ · zoom 18 တွင် အကွက်သာ', () => {
    const sets = [qgisSet, wardSet];
    expect(visibleSets(sets, 12).map((s) => s.id)).toEqual(['dagon-seikkan-area']);
    expect(visibleSets(sets, 18).map((s) => s.id)).toEqual(['dagon-seikkan']);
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
  it('zoom 16 တွင် အကွက် မမြင်ရသေးလျှင် လိုအပ်သည့် zoom ကို ပြန်ပေးသည် (သတိပေး chip)', () => {
    expect(zoomHintFor([qgisSet, wardSet], 16)).toBe(17);
  });
  it('zoom 17+ တွင် သတိပေး မလိုပါ', () => {
    expect(zoomHintFor([qgisSet, wardSet], 17)).toBe(null);
    expect(zoomHintFor([qgisSet, wardSet], 19)).toBe(null);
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

describe('PLOTS_INDEX_URL', () => {
  it('public/plots/index.json ကို ညွှန်သည် (vite public folder)', () => {
    expect(PLOTS_INDEX_URL).toBe('/plots/index.json');
  });
});
