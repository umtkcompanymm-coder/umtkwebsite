// ============================================================
//  🔍 zoomAudit — layer တိုင်း၏ zoom 3–20 ပေါ်/ပျောက် စစ်ဆေးမှု (guard tests)
//
//  စစ်ချက် —
//   1) build-time bundle (public/plots/index.json) ထဲက layer တိုင်း — အကွက် (plot) သည်
//      zoom ချဲ့လာစဉ် မပျောက်ရ (violations 0)
//   2) ထုတ်လုပ်မှု ဒေတာ ပုံစံ (DagonSeikkan_0 max 17 · NorthDagon_1 max 0 · Wards_2 2–16) — z18 တွင် အကွက် ဆက်ပေါ်ရ
//   3) စည်းမျဉ်း အဟောင်း (zoom ≥ 18 → အကွက် ဖျောက်) ကို **ဖမ်းမိရမည်** (audit က အလုပ်လုပ်ကြောင်း သက်သေ)
//   4) အကွက် လုံးဝ မပေါ်လျှင် / maxZoom ကျန်နေလျှင် သတိပေးချက် ထုတ်ရ
// ============================================================
import { describe, expect, it } from 'vitest';
import bundledIndex from '../../public/plots/index.json';
import { auditZoomRanges, formatAudit, visibleRanges } from './zoomAudit.js';
import { layerVisibleAtZoom } from './plots.js';

const ward = {
  id: 'wards-2-area', kind: 'area', label: 'Wards_2', file: 'wards-2-area.geojson', count: 5,
  bbox: [16.835221, 96.175541, 16.878787, 96.256806], labelField: 'Ward', sampleLabel: '16A Ward',
  minZoom: 2, maxZoom: 16, visible: true, style: {},
};
const plotProd = {
  id: 'dagonseikkan-0', kind: 'plot', label: 'DagonSeikkan_0', file: 'dagonseikkan-0.geojson', count: 386,
  bbox: [16.835222, 96.252071, 16.840206, 96.256258], labelField: 'Plot_No', sampleLabel: '773',
  minZoom: 0, maxZoom: 17, visible: true, style: {},
};
const plotZero = { ...plotProd, id: 'northdagon-1', count: 679, maxZoom: 0 };

describe('visibleRanges', () => {
  it('ဆက်တိုက် မြင်ရသည့် အပိုင်းအခြားများ ပြန်သည်', () => {
    const zooms = [1, 2, 3, 4, 5, 6];
    expect(visibleRanges(zooms, [false, false, true, true, false, true])).toEqual([
      { from: 3, to: 4 }, { from: 6, to: 6 },
    ]);
    expect(visibleRanges(zooms, [true, true, true, true, true, true])).toEqual([{ from: 1, to: 6 }]);
    expect(visibleRanges(zooms, [false, false, false, false, false, false])).toEqual([]);
  });
});

describe('auditZoomRanges — build-time bundle (client/public/plots/index.json)', () => {
  const report = auditZoomRanges(bundledIndex.sets);

  it('layer အားလုံး zoom 3–20 အတွင်း တစ်ခါမှ zoom ချဲ့လာစဉ် မပျောက်ပါ', () => {
    expect(report.violations).toEqual([]);
  });

  it('အကွက် အားလုံး — ပေါ်ပြီးနောက် zoom အဆုံး (20) အထိ ဆက်ပေါ်သည်', () => {
    const plots = report.rows.filter((r) => r.kind === 'plot');
    expect(plots.length).toBeGreaterThan(0);
    for (const r of plots) {
      expect(r.disappearsAt).toEqual([]);
      if (r.everVisible) expect(r.lastVisible).toBe(report.to);
    }
  });

  it('ဇယား — layer တိုင်း zoom အပိုင်းအခြား ပါသည် (ဇယား ဖောမတ်)', () => {
    for (const r of report.rows) {
      expect(Array.isArray(r.ranges)).toBe(true);
      expect(r.visible.length).toBe(report.zooms.length);
    }
    const text = formatAudit(report, { color: false });
    expect(text).toContain('zoom 3 → 20');
    expect(text.indexOf('zoom 3 → 20')).toBeLessThan(text.indexOf(report.rows[0].id));
    expect(text).toMatch(/z\d+(–\d+)?|မမြင်ရ/); // အပိုင်းအခြား (သို့) ‘မမြင်ရ’ ဖော်ပြရမည်
  });
});

describe('auditZoomRanges — စာတမ်းပါ အပြုအမူ (QGIS range အတိုင်း)', () => {
  const bodyBundle = [
    { ...plotProd, id: 'plot-bundle', minZoom: 17, maxZoom: null },
    ward,
  ];
  const report = auditZoomRanges(bodyBundle);

  it('အကွက် — z17–20 ပေါ် · ရပ်ကွက် — z3–16 (နှင့် z17 တွင် ရပ်ကွက် ဖျောက် · သတိပေးချက်)', () => {
    const plot = report.rows.find((r) => r.kind === 'plot');
    const area = report.rows.find((r) => r.kind === 'area');
    expect(plot.ranges).toEqual([{ from: 17, to: 20 }]);
    expect(plot.appearsAt).toEqual([17]);
    expect(plot.disappearsAt).toEqual([]);
    expect(area.ranges).toEqual([{ from: 3, to: 16 }]);
    expect(area.appearsAt).toEqual([3]);
    expect(area.disappearsAt).toEqual([17]); // ရပ်ကွက် ဖျောက်ခြင်း — ပုံမှန် (သတိပေးချက် သာ)
    expect(report.violations).toEqual([]);
    expect(report.warnings.some((w) => w.id === area.id && w.reason === 'area_range')).toBe(true);
  });
});

describe('auditZoomRanges — ထုတ်လုပ်မှု ဒေတာ ပုံစံ', () => {
  const report = auditZoomRanges([plotProd, plotZero, ward]);

  it('z18+ တွင် အကွက် ၂ ခုလုံး ဆက်ပေါ်သည် — ချဲ့လာစဉ် မပျောက်', () => {
    expect(report.violations).toEqual([]);
    for (const r of report.rows.filter((x) => x.kind === 'plot')) {
      expect(r.appearsAt).toEqual([17]); // ရပ်ကွက် (max 16) ဖျောက်ပြီးမှ
      expect(r.ranges).toEqual([{ from: 17, to: 20 }]);
      expect(r.visible[report.zooms.indexOf(18)]).toBe(true);
    }
  });

  it('maxZoom ကျန်နေခြင်းကို သတိပေးချက် အဖြစ် ဖော်ပြသည် (ဒေတာ ရှင်းရန်)', () => {
    const stale = report.warnings.filter((w) => w.reason === 'stale_max_zoom').map((w) => w.id);
    expect(stale).toEqual(['dagonseikkan-0', 'northdagon-1']);
    expect(formatAudit(report, { color: false })).toContain('maxZoom 17');
  });
});

describe('auditZoomRanges — စည်းမျဉ်း အဟောင်း/ဒေတာ ချို့ယွင်းမှုကို ဖမ်းမိသည်', () => {
  it('🚫 စည်းမျဉ်း အဟောင်း (zoom ≥ 18 တွင် အကွက် ဖျောက်) ကို violation အဖြစ် ဖမ်းသည်', () => {
    // 2026-09-24 မတိုင်မီ ရှိခဲ့သည့် ‟လက်ဆင့်ကမ်း“ စည်းမျဉ်း — ဒါကို ပြန်ထည့်မိလျှင် ဤ test က ဖမ်းမည်
    const legacy = (set, zoom) => (set.kind === 'plot' && zoom >= 18 ? false : layerVisibleAtZoom(set, zoom));
    const report = auditZoomRanges([plotProd, ward], { visibleAt: legacy });
    // ပျောက်သည့် **အစက်အပြောက်** (transition) ကို ဖမ်းသည် — z17 ပေါ် · z18 မှ ပျောက်
    expect(report.rows.find((r) => r.kind === 'plot').ranges).toEqual([{ from: 17, to: 17 }]);
    expect(report.violations.map((v) => [v.id, v.zoom, v.reason])).toEqual([
      ['dagonseikkan-0', 18, 'hidden_on_zoom_in'],
    ]);
    expect(formatAudit(report, { color: false })).toContain('✖ အကွက် zoom ချဲ့လာစဉ် ပျောက်ခြင်း');
  });

  it('အကွက် လုံးဝ မပေါ်လျှင် (visible=false) violation မဟုတ် — သတိပေးချက်', () => {
    const report = auditZoomRanges([{ ...plotProd, visible: false }, ward]);
    expect(report.violations).toEqual([]);
    expect(report.warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'dagonseikkan-0', reason: 'never_visible' }),
    ]));
  });

  it('zoom အပိုင်းအခြင်း ကို ရွေး၍ စစ်နိုင်သည် (--from/--to)', () => {
    const report = auditZoomRanges([plotProd, ward], { from: 16, to: 18 });
    expect(report.zooms).toEqual([16, 17, 18]);
    expect(report.rows.find((r) => r.kind === 'plot').visible).toEqual([false, true, true]);
  });
});
