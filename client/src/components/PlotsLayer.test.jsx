// PlotsLayer — guard tests (leaflet ကို mock လုပ်သည် · jsdom တွင် မြေပုံ တကယ် မဆွဲရ)
// ကာသည့် အချက်: index.json မရှိ/format မှား → ခလုတ် လုံးဝ မပေါ် (မြေပုံ မကျ) ·
// **QGIS အရောင်/label/class** အတိုင်း ဆွဲသည် · zoom အပိုင်းအခြား (grid zoom≥17) ကို လိုက်နာ ·
// geojson မရလျှင် ချက်ချင်း ပြန်ပိတ် + သတိပေး
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LangProvider } from '../context/LangContext.jsx';

const added = [];
const groups = []; // layerGroup instances — zoom အလိုက် ပြ/ဖျောက်မှု (group membership) စစ်ရန်
const geoCalls = [];
const tilesAdded = []; // 🚫 tile layer များ .addTo() ပြုလုပ်ခဲ့လျှင် ဤနေရာတွင် ကျန် — base ကို မထိ/အစားမထိုး ကာသည်
// 🏷 label နေရာချခြင်း — Leaflet က label နေရာချတိုင်း `offsetWidth/Height` ဖတ်ခြင်း (forced reflow)
// ကို ဖယ်ရှားခြင်း (@see lib/plotLabelDom.js) တွင် ခေါ်သည့် DomUtil.setPosition — ခေါ်ချက် မှတ်ရန်
const domPositions = [];
vi.mock('leaflet', () => ({
  default: {
    // ⚡ canvas renderer (perf) — jsdom/mock တွင် အမှန် canvas မလို — အမှတ်အသား သင့်တင့်သော object
    canvas: () => ({ _isCanvasRenderer: true }),
    // 🏷 transform သာ ရေးသည့် နေရာချခြင်း (offsetWidth/Height မဖတ် — @see lib/plotLabelDom.js)
    DomUtil: { setPosition: (el, pos) => { domPositions.push([el, pos]); } },
    // 🚫 PlotsLayer သည် tile layer တစ်ခုမှ ဖန်တီး/တပ်သင့်သည် မဟုတ် (base-swap ဖျက်ထား) —
    // ဖန်တီးမိလျှင် tilesAdded ထဲ ကျန်ခဲ့မည် (test က ဖမ်းမည်)
    tileLayer: (url) => {
      const tile = {
        __url: url,
        addTo: (m) => { if (m && typeof m.addLayer === 'function') m.addLayer(tile); tilesAdded.push(tile); return tile; },
      };
      return tile;
    },
    layerGroup: () => {
      const g = {
        layers: [],
        addLayer(l) { this.layers.push(l); added.push(l); },
        hasLayer(l) { return this.layers.includes(l); },
        removeLayer(l) { this.layers = this.layers.filter((x) => x !== l); },
        addTo(map) { added.push(map); return g; },
      };
      groups.push(g);
      return g;
    },
    geoJSON: (gj, opts) => {
      const tooltipEl = { style: {} };
      const children = [{
        getBounds: () => ({ getSouthWest: () => ({ lat: 16.8, lng: 96.2 }), getNorthEast: () => ({ lat: 16.9, lng: 96.3 }) }),
        getTooltip: () => ({ getElement: () => tooltipEl }),
        __child: true,
      }];
      const layer = { gj, opts, __isGeo: true, __tooltipEl: tooltipEl, eachLayer: (fn) => children.forEach((c) => fn(c)) };
      geoCalls.push(layer);
      return layer;
    },
  },
}));

const { default: PlotsLayer } = await import('./PlotsLayer.jsx');

// map.on(...) မှ ချိတ်ထားသည့် event handlers — test များက zoomend/moveend ကို ကိုယ်တိုင် လှုံ့ရန်
const handlers = {};

const fakeMap = {
  getZoom: () => 14,
  setZoom: vi.fn(),
  // 0.1° = 490px (label အရွယ် တွက်ချက်မှုကို စမ်းရန်)
  latLngToContainerPoint: (ll) => ({ x: ll.lng * 4900, y: -ll.lat * 4900 }),
  getBounds: () => ({ getSouth: () => 16.7, getWest: () => 96.0, getNorth: () => 17.0, getEast: () => 96.3 }),
  fitBounds: vi.fn(),
  removeLayer: vi.fn(),
  on: vi.fn((ev, fn) => { handlers[ev] = fn; }),
  off: vi.fn(),
};

// auto=false (default) — QGIS zoom အလိုက် အလိုအလျောက် ဖွင့်ခြင်းကို ပိတ်၍ ခလုတ်၏
// လက်ဖြင့် အပြုအမူများကို စမ်းသည် (auto ကို စမ်းသည့် test များက `{ auto: true }` ပေးသည်)
const renderLayer = (map, { auto: autoOn = false, ...props } = {}) =>
  render(
    <LangProvider>
      <PlotsLayer mapRef={{ current: map }} auto={autoOn} {...props} />
    </LangProvider>,
  );

const qgisIndex = {
  ok: true,
  json: async () => ({
    version: 2,
    sets: [
      {
        id: 'dagon-seikkan', kind: 'plot', label: 'ဒဂုံဆိပ်ကမ်း အကွက်များ', file: 'dagon-seikkan.geojson', hash: '4fd9c2b4fa', count: 386,
        bbox: [16.835, 96.252, 16.840, 96.256], labelField: 'Plot_No', sampleLabel: '773', minZoom: 17, maxZoom: null,
        style: { fill: 'rgba(15,225,0,0.807)', stroke: 'rgba(27,197,27,1.0)', weight: 0.988, labelFont: "13.0px \\'Open Sans\\', sans-serif", labelColor: '#323232', haloColor: '#fafafa', haloWidth: 3 },
      },
      {
        id: 'dagon-seikkan-area', kind: 'area', label: 'Wards', file: 'dagon-seikkan-area.geojson', count: 1,
        bbox: [16.835, 96.249, 16.842, 96.256], labelField: 'Ward', sampleLabel: '59 Ward', minZoom: 3, maxZoom: 16,
        style: { fill: 'rgba(27,155,255,0.66)', stroke: 'rgba(25,25,183,1.0)', weight: 0.988, labelFont: "130.0px \\'Cambria\\', sans-serif" },
      },
    ],
  }),
};
const oneFeature = (props) => ({ ok: true, json: async () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [[[96.2, 16.8], [96.3, 16.8], [96.3, 16.9], [96.2, 16.8]]] } }] }) });

beforeEach(() => {
  added.length = 0; groups.length = 0; geoCalls.length = 0; tilesAdded.length = 0; domPositions.length = 0;
  for (const k of Object.keys(handlers)) delete handlers[k];
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe('PlotsLayer', () => {
  it('layer မသွင်းရသေးလျှင် (index 404) ခလုတ် လုံးဝ မပေါ်ပါ', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    const { container } = renderLayer(fakeMap);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector('.map-plots-wrap')).toBe(null);
  });

  it('index.json format မှားလျှင်လည် ချက်မပစ် — ခလုတ် မပေါ်', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ sets: 'oops' }) })));
    const { container } = renderLayer(fakeMap);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector('.map-plots-wrap')).toBe(null);
  });

  it('🔄 Auto-update — Admin က export အသစ် တင်လျှင် polling က index ပြန်ဆွဲ၍ sets အစားထိုးသည်', async () => {
    // pollMs=50 — real timers (fake timers သည် testing-library ၏ act timer များနှင့် တိုက်မိသည်)
    let version = 0;
    const baseSets = [
      { id: 'dagon-seikkan', kind: 'plot', label: 'X', file: 'dagon-seikkan.geojson', hash: 'aaaa', count: 1, bbox: [16.8, 96.2, 16.9, 96.3], labelField: 'Plot_No', sampleLabel: '773', minZoom: 17, maxZoom: null, style: {} },
    ];
    const newSets = [
      { ...baseSets[0], hash: 'bbbb', count: 2 },
      { id: 'wards-area', kind: 'area', label: 'Wards', file: 'wards-area.geojson', hash: 'cccc', count: 1, bbox: [16.8, 96.2, 16.9, 96.3], labelField: 'Ward', sampleLabel: '59 Ward', minZoom: 3, maxZoom: 16, style: {} },
    ];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) {
        return { ok: true, json: async () => ({ version: 2, sets: version === 0 ? baseSets : newSets }) };
      }
      return oneFeature({ Plot_No: 773 });
    }));
    const user = userEvent.setup();
    const { container } = render(
      <LangProvider>
        <PlotsLayer mapRef={{ current: fakeMap }} pollMs={50} auto={false} />
      </LangProvider>,
    );
    await waitFor(() => expect(container.querySelector('.map-plots-wrap')).not.toBe(null));
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    // 🔢 ၂၀၂၆-၁၀-၀၈ မူဝါဒ — ခလုတ်၏ ထဲတွင် ဂဏန်း လုံးဝ မပြ (label သာ)
    expect(btn.textContent).toBe('အကွက်');

    // Admin က export အသစ် တင် — plot အကွက် ၂ ကွက် + area layer အသစ်
    version = 1;
    await waitFor(
      () => expect(fetch.mock.calls.filter((c) => String(c[0]).includes('index.json')).length).toBeGreaterThan(1),
      { timeout: 3000 },
    );

    // sets အစားထိုး ဖြစ်ကြောင်း — ခလုတ် နှိပ်၍ **အသစ်** layer ကို ဆွဲစေသည်
    // (ခလုတ်ထဲ ဂဏန်း မပြတော့သဖြင့် ရေတွက် စာသားဖြင့် မစစ်နိုင်တော့ — အသစ် file ဆွဲမှုဖြင့် စစ်သည်)
    await user.click(btn);
    await waitFor(() => expect(
      fetch.mock.calls.map((c) => String(c[0])).some((u) => u.includes('wards-area.geojson?v=cccc')),
    ).toBe(true));
    expect(geoCalls.length).toBeGreaterThan(0);
  });

  it('ဖွင့်လျှင် QGIS ၏ အရောင်/class/label အတိုင်း layer ဆွဲသည် + legend ပြသည် (⚡ lazy — z17 တွင် အကွက် သာ ဆွဲ)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return qgisIndex;
      return String(url).includes('-area') ? oneFeature({ Ward: '59 Ward' }) : oneFeature({ Plot_No: 773 });
    }));
    const user = userEvent.setup();
    // z17 — အကွက် (min 17) မြင်ရ · နယ်နိမိတ် (max 16) မမြင်ရ → ⚡ lazy build က **အကွက် layer သာ ဆွဲသည်**
    const map = { ...fakeMap, getZoom: () => 17 };
    const { container } = renderLayer(map);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    // 🔢 ခလုတ်၏ ထဲတွင် ဂဏန်း မပြ (2026-10-08 မူဝါဒ) — label သာ
    expect(btn.textContent).toBe('အကွက်');

    await user.click(btn);
    await waitFor(() => expect(geoCalls.length).toBe(1));

    // ဖိုင် URL တွင် content hash ပါရမည် — QGIS ပြန်သွင်းတိုင်း browser cache ကို ဖြတ်ရန်
    expect(fetch.mock.calls.map((c) => String(c[0])).some((u) => u.includes('/plots/dagon-seikkan.geojson?v=4fd9c2b4fa'))).toBe(true);
    // index.json ကို no-cache ဖြင့် ဆဲါရမည် (static server က ၇ ရက် cache ပေးထားသဖြင့်)
    expect(fetch.mock.calls.find((c) => String(c[0]).includes('index.json'))?.[1]?.cache).toBe('no-cache');

    // ⚡ lazy — မမြင်ရသည့် နယ်နိမိတ် layer ကို မဆွဲရ (နှိပ်ချက်မှာ အလုပ် မဖြုန်ရ)
    expect(geoCalls.some((c) => c.opts.className === 'plot-area')).toBe(false);
    // QGIS အရောင် (fill/stroke) — မှန်းဆထားသည့် အရောင် မဟုတ်ဘဲ QGIS မှ လာသည့် တန်ဖိုး
    const plot = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    expect(plot.opts.style.fillColor).toBe('rgba(15,225,0,0.807)');
    expect(plot.opts.style.color).toBe('rgba(27,197,27,1.0)');
    // 🏷 label — QGIS style (font/အရောင်/halo) ကို **မြင်ကွင်းအတွင်း ချိတ်ချိန်** (updateLabels) တွင် ချိန်သည်
    // (QGIS ကိန်း 13px + 490×490px feature → 13px — QGIS အတိုင်း)
    const tipEl = { style: {} };
    const child = {
      __text: null,
      bindTooltip: (tx) => { child.__text = tx; },
      bindPopup: () => {},
      on: () => {},
      getTooltip: () => ({ getElement: () => tipEl, setLatLng: () => {} }),
      // 490×490px (fakeMap mapping ×4900) — QGIS ကိန်း 13px ထက် ကြီးသဖြင့် 13px အဖြစ် ဆက်ရသည်
      getBounds: () => ({ getSouthWest: () => ({ lat: 16.8, lng: 96.2 }), getNorthEast: () => ({ lat: 16.9, lng: 96.3 }) }),
    };
    plot.opts.onEachFeature({
      type: 'Feature',
      properties: { Plot_No: 773 },
      geometry: { type: 'Polygon', coordinates: [[[96.2, 16.8], [96.2003, 16.8], [96.2003, 16.801], [96.2, 16.8]]] },
    }, child);
    await act(async () => { handlers.moveend && handlers.moveend(); });
    expect(child.__text).toBe('773');
    expect(tipEl.style.fontSize).toBe('13px');
    // မဆွဲထားသော နယ်နိမိတ် layer — legend တွင် မပါ (ပြနေသည့် layer များသာ)
    expect(container.textContent).not.toContain('59 Ward');

    // label ကော်လံ — Plot_No / Ward (tooltip permanent)
    expect(plot.opts.onEachFeature).toBeTypeOf('function');

    // မြေပုံတွင် တကယ် ထည့်သည် + legend (အရောင် အတိုက်အခံ) ပေါ်သည်
    expect(added.some((x) => x === map)).toBe(true);
    expect(container.querySelector('.map-plots-legend')).toBeTruthy();
  });

  it('🔄 Admin က အရောင်/ဖျော့မှု/label ချိန်လျှင် ဖွင့်ထားသည့် layer ကို အလိုအလျောက် ပြန်ဆွဲသည်', async () => {
    // ဖွင့်ထားသူသည် refresh မလုပ်ရ — pollMs အတွင်း index.json က fingerprint ပြောင်းလျှင် ပြန်ဆွဲရမည်
    let version = 0;
    const setOf = (style, labelFields) => [{
      id: 'dagon-seikkan', kind: 'plot', label: 'X', file: 'dagon-seikkan.geojson', hash: 'aaaa', count: 1,
      bbox: [16.8, 96.2, 16.9, 96.3], labelField: 'Plot_No', labelFields, sampleLabel: '773',
      minZoom: 0, maxZoom: null, style,
    }];
    const before = setOf({ fill: 'rgba(15,225,0,0.807)', stroke: '#159615', weight: 1 }, null);
    const after = setOf({ fill: '#22c55e', stroke: '#15803d', weight: 2, fillOpacity: 0.4 }, ['Plot_No', '__area_sqft']);
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return { ok: true, json: async () => ({ version: 2, sets: version === 0 ? before : after }) };
      return oneFeature({ Plot_No: 773 });
    }));
    const user = userEvent.setup();
    render(<LangProvider><PlotsLayer mapRef={{ current: fakeMap }} pollMs={50} auto={false} /></LangProvider>);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    await waitFor(() => expect(geoCalls.length).toBe(1));
    expect(geoCalls[0].opts.style.fillOpacity).toBe(1);

    version = 1; // Admin က ချိန်ညှိပြီး
    await waitFor(() => expect(geoCalls.length).toBe(2), { timeout: 3000 });
    expect(geoCalls[1].opts.style.fillColor).toBe('#22c55e');
    expect(geoCalls[1].opts.style.fillOpacity).toBe(0.4);
    expect(geoCalls[1].opts.style.color).toBe('#15803d');
  });

  it('🖌 အဖြည့် ပုံစံ — No Brush လျှင် transparent · hatch လျှင် (jsdom) အရောင် ပြန်ကျ (app မကျ)', async () => {
    // jsdom တွင် canvas မရှိ — "Not implemented: getContext" မထုတ်စေရန် null ကို တိုက်ရိုက် ပြန်ပေးသည်
    const gc = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const idx = (fillStyle, fill = 'rgba(15,225,0,0.807)') => ({
      ok: true,
      json: async () => ({
        version: 2,
        sets: [{
          id: 'dagon-seikkan', kind: 'plot', label: 'X', file: 'dagon-seikkan.geojson', hash: 'bbbb', count: 1,
          bbox: [16.8, 96.2, 16.9, 96.3], labelField: 'Plot_No', sampleLabel: '773',
          minZoom: 0, maxZoom: null, style: { fill, stroke: '#159615', weight: 1, fillStyle },
        }],
      }),
    });
    let current = idx('none');
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? current : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    render(<LangProvider><PlotsLayer mapRef={{ current: fakeMap }} pollMs={50} auto={false} /></LangProvider>);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    await waitFor(() => expect(geoCalls.length).toBe(1));
    // QGIS 'No Brush' — အဖြည့် လုံးဝ မပြ (stroke သာ)
    expect(geoCalls[0].opts.style.fillColor).toBe('transparent');

    // Admin က Horizontal/hatch သို့ ပြောင်း → fingerprint ပြောင်း၍ ပြန်ဆွဲရမည်
    current = idx('cross');
    await waitFor(() => expect(geoCalls.length).toBe(2), { timeout: 3000 });
    // jsdom တွင် canvas မရ — pattern အစား အရောင် ပြန်ကျ (browser တွင် pattern ဆွဲမည်)
    expect(geoCalls[1].opts.style.fillColor).toBe('rgba(15,225,0,0.807)');
    gc.mockRestore();
  });

  it('label စာသား — ရွေးထားသည့် ကော်လံများ (Plot No · Ward · အကျယ်) ကို ဆက်၍ ပြသည်', async () => {
    const idx = {
      ok: true,
      json: async () => ({
        version: 2,
        sets: [{
          id: 'dagon-seikkan', kind: 'plot', label: 'X', file: 'dagon-seikkan.geojson', hash: 'aaaa', count: 1,
          bbox: [16.8, 96.2, 16.9, 96.3], labelField: 'Plot_No', labelFields: ['Plot_No', 'Ward', '__area_sqft'],
          sampleLabel: '773', minZoom: 0, maxZoom: null, style: { fill: '#00ff06' },
        }],
      }),
    };
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? idx : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    renderLayer(fakeMap);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.length).toBe(1));

    // 🏷 tooltip ချိတ်ခြင်းကို updateLabels (မြင်ကွင်းအတွင်း) က လုပ်သည် — child မှ ဖမ်းရန်
    const tooltipEl = { style: {} };
    const child = {
      __text: null,
      bindTooltip: (tx) => { child.__text = tx; },
      unbindTooltip: () => { child.__text = null; },
      bindPopup: () => {},
      on: () => {},
      getTooltip: () => ({ getElement: () => tooltipEl, setLatLng: (ll) => { child.__latLng = ll; } }),
      getBounds: () => ({ getSouthWest: () => ({ lat: 16.8, lng: 96.2 }), getNorthEast: () => ({ lat: 16.81, lng: 96.21 }) }),
    };
    geoCalls[0].opts.onEachFeature({
      type: 'Feature',
      properties: { Plot_No: 773.0, Ward: '59 Ward' },
      // ~32 m × 110 m ≈ 3,535 m² ≈ 38,050 sq ft
      geometry: { type: 'Polygon', coordinates: [[[96.2, 16.8], [96.2003, 16.8], [96.2003, 16.801], [96.2, 16.801], [96.2, 16.8]]] },
    }, child);
    // 🏷 မြင်ကွင်း (fakeMap.getBounds = 16.7–17.0 / 96.0–96.3) ထဲ ရှိသဖြင့် — pan ပြီးလျှင် ချိတ်မည်
    await act(async () => { handlers.moveend && handlers.moveend(); });
    // 773.0 → 773 · Ward · အကျယ် (polygon မှ တွက် — sq ft)
    expect(child.__text).toMatch(/^773 · 59 Ward · 38,0\d\d sq ft$/);
    // အတွင်းအမှတ် — polygon အတွင်း (bbox-center မဟုတ်)
    expect(child.__latLng).toBeTruthy();
    expect(child.__latLng[0]).toBeGreaterThan(16.8);
    expect(child.__latLng[0]).toBeLessThan(16.801);
  });

  // 🏷 ၂၀၂၆-၁၀-၁၆ — “Map က Zoom in, Zoom Out မှာ QGIS Data တွေ Load လုပ်တာ အရမ်းကြာနေတာပါ”။
  // အကွက် label များ (Leaflet permanent tooltip) သည် label တစ်ခုစီ နေရာချတိုင်း `offsetWidth`/
  // `offsetHeight` ကို ဖတ်သည် — ဖတ်ချက်တိုင်း **forced synchronous reflow** ဖြစ်သဖြင့် label ၈၀၀ အထိ
  // ရှိသည့် မြေပုံတွင် zoom တစ်ချက် = reflow ရာနှင့်ချီ (စက္ကန့် တစ်ဝက်ခန့် ရပ်)။
  // ဤ test က — (က) label ကို `plot-label` class (CSS `translate: -50% -50%` က ဗဟိုချက်ချိန်သည်) +
  // direction center ဖြင့် ချိတ်ကြောင်း · (ခ) `_setPosition` ကို layout မဖတ်သည့် function ဖြင့်
  // အစားထိုးကြောင်း စစ်သည် (container ၏ offsetWidth/Height ဖတ်လျှင် throw ဖြစ်စေသည်)။
  it('🏷 label နေရာချချိန် layout (offsetWidth/Height) ကို လုံးဝ မဖတ် — zoom တွင် forced reflow မဖြစ်ရ', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const map = { ...fakeMap, getZoom: () => 17 }; // z17 — အကွက် မြင်ရသည့် zoom
    renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.length).toBe(1));

    // offsetWidth/offsetHeight ဖတ်လျှင် ကျသည့် container — Leaflet ၏ မူလ _setPosition ဖြစ်နေလျှင်
    // အောက်က `_setPosition(...)` ခေါ်ချက်တွင် ကျမည် (ထို့ကြောင့် ဤ test သည် တကယ် စစ်သည်)
    const container = {};
    Object.defineProperty(container, 'offsetWidth', { get() { throw new Error('forced reflow — offsetWidth'); } });
    Object.defineProperty(container, 'offsetHeight', { get() { throw new Error('forced reflow — offsetHeight'); } });
    const tooltipEl = { style: {} };
    const tooltip = { _container: container, options: { direction: 'center' }, getElement: () => tooltipEl, setLatLng: () => {} };
    let bindOpts = null;
    const child = {
      bindTooltip: (tx, opts) => { bindOpts = opts; },
      unbindTooltip: () => {},
      bindPopup: () => {},
      on: () => {},
      getTooltip: () => tooltip,
      getBounds: () => ({ getSouthWest: () => ({ lat: 16.8, lng: 96.2 }), getNorthEast: () => ({ lat: 16.81, lng: 96.21 }) }),
    };
    geoCalls[0].opts.onEachFeature({
      type: 'Feature',
      properties: { Plot_No: 773 },
      geometry: { type: 'Polygon', coordinates: [[[96.2, 16.8], [96.2003, 16.8], [96.2003, 16.801], [96.2, 16.8]]] },
    }, child);
    await act(async () => { handlers.moveend && handlers.moveend(); });

    // (က) ဗဟိုချက်ကို CSS က ချိန်မည့် class (`.plot-label { translate: -50% -50% }` — plotLabelCss.test.js)
    expect(bindOpts).toBeTruthy();
    expect(bindOpts.className).toContain('plot-label');
    expect(bindOpts.direction).toBe('center');
    expect(bindOpts.permanent).toBe(true);
    // (ခ) `_setPosition` အစားထိုးပြီး — transform သာ ရေး (layout ဖတ်ချက် ၀ ကြိမ်)
    expect(tooltip.__plotFastPos).toBe(true);
    domPositions.length = 0;
    expect(() => tooltip._setPosition({ x: 30, y: 40 })).not.toThrow();
    expect(domPositions).toEqual([[container, { x: 30, y: 40 }]]);
  });

  // 🏷 ၂၀၂၆-၁၀-၁၆ တိုင်းတာချက် (Chromium · အကွက် ၁၂၀၀ · label ၈၀၀) — tooltip တစ်ခု ဖန်တီး/ဖျက်
  // (bind/unbind) = ~၁ms → ၈၀၀ ကွက် တစ်ကြိမ် = ~၈၀၀ms · `display` style တစ်ခု = ~၀.၀၁ms။
  // ယခင် updateLabels သည် zoom အဆင့် တစ်ဆင့် ကူးတိုင်း မကိုက်တော့သည့် label များကို `unbindTooltip()`
  // လုပ်၍ ပြန်ပေါ်လျှင် အသစ် bind ခဲ့သည် → **ချဲ့/ချုံ့ တိုင်း ~၀.၈ စက္ကန့် ရပ်** (အသုံးပြုသူ တိုင်ချက် —
  // “Zoom in, Zoom Out မှာ QGIS Data လွတ်တာ အရမ်းကြာ”)။ ယခု — `display: none` ဖြင့်သာ ဖျောက်သည်။
  it('🏷 မမြင်ရတော့သည့် label ကို unbind မလုပ် (display ဖျောက်သာ) — ချဲ့/ချုံ့ တိုင်း ပြန်ချိတ်ရခြင်း မရှိရ', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    // မြင်ကွင်းကို test က ထိန်းနိုင်ရန် — getBounds ကို လဲလို့ ရသည့် function
    let view = { getSouth: () => 16.7, getWest: () => 96.0, getNorth: () => 17.0, getEast: () => 96.3 };
    const map = { ...fakeMap, getZoom: () => 17, getBounds: () => view };
    renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.length).toBe(1));

    const tipEl = { style: {} };
    let binds = 0;
    let unbinds = 0;
    const child = {
      bindTooltip: () => { binds += 1; },
      unbindTooltip: () => { unbinds += 1; },
      bindPopup: () => {},
      on: () => {},
      getTooltip: () => ({ getElement: () => tipEl, setLatLng: () => {} }),
      getBounds: () => ({ getSouthWest: () => ({ lat: 16.8, lng: 96.2 }), getNorthEast: () => ({ lat: 16.81, lng: 96.21 }) }),
    };
    geoCalls[0].opts.onEachFeature({
      type: 'Feature',
      properties: { Plot_No: 773 },
      geometry: { type: 'Polygon', coordinates: [[[96.2, 16.8], [96.2003, 16.8], [96.2003, 16.801], [96.2, 16.8]]] },
    }, child);

    // ① မြင်ကွင်းအတွင်း — ချိတ်၍ ပြသည်
    await act(async () => { handlers.moveend && handlers.moveend(); });
    expect(binds).toBe(1);
    expect(tipEl.style.display).toBe('');

    // ② မြင်ကွင်းပြင် (padded view) သို့ ရွေ့ — ဖျောက်သည် **သိုမဟုတ်** unbind မလုပ် (DOM ချန်ထား)
    view = { getSouth: () => 20.0, getWest: () => 100.0, getNorth: () => 20.3, getEast: () => 100.3 };
    await act(async () => { handlers.moveend && handlers.moveend(); });
    expect(tipEl.style.display).toBe('none');
    expect(unbinds).toBe(0); // ⛔ unbindTooltip လုံးဝ မ​ခေါ်ရ

    // ③ ပြန်ရောက် — ထို tooltip ကိုပင် ပြန်ပြ (bindTooltip ထပ် မခေါ်ရ — အသစ် bind လျှင် ~1ms/ကွက်)
    view = { getSouth: () => 16.7, getWest: () => 96.0, getNorth: () => 17.0, getEast: () => 96.3 };
    await act(async () => { handlers.moveend && handlers.moveend(); });
    expect(tipEl.style.display).toBe('');
    expect(binds).toBe(1); // ⛔ ပြန်ချိတ်ခြင်း မရှိရ — တစ်ကြိမ်တည်း
  });

  // 🧭 ၂၀၂၆-၁၀-၁၂ အသုံးပြုသူ တောင်းဆိုချက် — “အကွက်နှိပ်ရင် ဘာလို့ အကွက်နေရာတွေကို zoom ဖြစ်သွားတာလဲ?
  // ပုံမှန် user ထားတဲ့ zoom မှာပဲ ရှိနေစေချင်တယ်”။ ယခင် (၂၀၂၆-၁၀-၀၈) က ခလုတ်သည် အကွက် မြင်ရမည့်
  // zoom (16/17) သို့ ချိန် + အကွက်ရှိရာ ရွှေ့ခဲ့သည် (ပြန်ပိတ်ချိန် ယခင် မြင်ကွင်းသို့ ပြန်ပို့ခဲ့သည်)။
  // ယခု — ထို အပြုအမူ အားလုံး ဖျက်ပြီး **မြေပုံကို လုံးဝ မထိ** (zoom/အလယ်အမှတ် မကောင်း)။
  // အကွက် မမြင်ရသေးသည့် zoom တွင် နှိပ်လျှင် — ဂဏန်း မပါသော “🔍 ချဲ့ကြည့်ရန်” သာ ပြသည်။
  it('🧭 zoom ၁၄ (QGIS minZoom ၁၇ အောက်) တွင် နှိပ်လျှင် မြေပုံကို လုံးဝ မထိ — လက်ရှိ zoom အတိုင်း', async () => {
    const zoom = 14;
    const map = { ...fakeMap, getZoom: () => zoom, setZoom: vi.fn(), fitBounds: vi.fn(), setView: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const { container } = renderLayer(map);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    // အကွက် မြင်ရမည့် zoom မရောက် — သတိပေးစာ (ဂဏန်း မပါ) သာ ပြ · ကိုယ်တိုင် ချဲ့ရမည်
    await waitFor(() => expect(container.querySelector('.map-boundary-info')?.textContent).toContain('ချဲ့ကြည့်ရန်'));
    expect(container.querySelector('.map-boundary-info').textContent).not.toMatch(/[0-9]/);
    // 🧭 မြေပုံ အနေအထား — zoom · အလယ်အမှတ် · fitBounds လုံးဝ မပြောင်း
    expect(map.setZoom).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.setView).not.toHaveBeenCalled();
    // ဤ zoom တွင် မြင်ရသည့် layer (Ward · z3–16) သာ ဆွဲ — အကွက် (z17+) မဆွဲ (lazy)
    const classes = geoCalls.map((c) => c.opts.className);
    expect(classes).toContain('plot-area');
    expect(classes).not.toContain('plot-parcel');
  });

  it('✅ အကွက် မြင်ရသည့် zoom (၁၇) တွင် နှိပ်/ပြန်ပိတ် — အကွက် ပေါ်သည် · zoom/ရွှေ့ လုံးဝ မလုပ်', async () => {
    const zoom = 17;
    const map = {
      ...fakeMap,
      getZoom: () => zoom,
      setZoom: vi.fn(),
      setView: vi.fn(),
      // မြင်ကွင်းသည် ဒေတာ နေရာနှင့် အဝေး — ယခင်က fitBounds ဖြင့် အကွက်ရှိရာသို့ ရွှေ့ခဲ့သည်
      // (အသုံးပြုသူ၏ မြင်ကွင်း ပျောက်) · ယခု လုံးဝ မရွှေ့ရ
      getBounds: () => ({ getSouth: () => 16.0, getWest: () => 96.0, getNorth: () => 16.1, getEast: () => 96.1 }),
      fitBounds: vi.fn(),
    };
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    renderLayer(map);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    // အကွက် ပေါ်လာ (လက်ရှိ မြင်ကွင်း အတွင်း — zoom မချိန်ဘဲ)
    await waitFor(() => expect(geoCalls.some((c) => c.opts.className === 'plot-parcel')).toBe(true));
    expect(map.setZoom).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.setView).not.toHaveBeenCalled();
    // ပြန်ပိတ်ချိန်လည်း မြေပုံ မထိ (zoom မပြောင်းခဲ့သဖြင့် “ပြန်ပို့ရန်” မလိုတော့)
    await user.click(btn);
    await waitFor(() => expect(btn.getAttribute('aria-pressed')).toBe('false'));
    expect(map.setZoom).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
    expect(map.setView).not.toHaveBeenCalled();
  });

  it('🔁 zoom မြန်မြန် ဆက်တိုက် ပြောင်းလျှင် ဟောင်း zoom ၏ syncZoom က legend ကို မလွှမ်းရ (race guard)', async () => {
    // တိုင်းတာ တွေ့ချက် (၂၀၂၆-၁၀-၀၈) — ခလုတ် နှိပ်ချိန် fitBounds က z13 သို့ ရောက်၍ ချက်ချင်း z16 သို့
    // ပြန်ချိန်သည်။ z13 ၏ syncZoom (အကွက် မမြင်ရ · ရပ်ကွက် သာ) က geojson fetch ကြောင့် နောက်ကျမှ
    // ပြီးသဖြင့် **အသစ် (z16) ၏ legend/group** ကို လွှမ်းမိုးခဲ့သည် — "အကွက် ဖွင့်ထားပေမယ့် အကွက်
    // မပေါ်" ဖြစ်သည်။ ဤ guard က နောက်ဆုံး ခေါ်ဆိုမှုသာ ရေးစေသည်။
    let areaResolve;
    const areaGate = new Promise((res) => { areaResolve = res; });
    let zoom = 17;
    const map = { ...fakeMap, getZoom: () => zoom, setZoom: (z) => { zoom = z; } };
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('index.json')) return qgisIndex;
      if (u.includes('area')) { await areaGate; return oneFeature({ Ward: '59 Ward' }); }
      return oneFeature({ Plot_No: 773 });
    }));
    const user = userEvent.setup();
    const { container } = renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(container.querySelector('.map-plots-legend')?.textContent).toContain('ဒဂုံဆိပ်ကမ်း'));
    // z13 — ရပ်ကွက် layer ဆွဲရန် (fetch ကို ဆိုင်းထားသည်)
    await act(async () => { zoom = 13; if (handlers.zoomend) handlers.zoomend(); });
    // z17 ပြန်ချိန် (z13 ၏ fetch ဆိုင်းနေဆဲ) — အသစ်က ရလဒ် တင်သည်
    await act(async () => { zoom = 17; if (handlers.zoomend) handlers.zoomend(); });
    // ဟောင်း (z13) ရလဒ် နောက်ကျမှ ပြန်လာ — legend ကို မလွှမ်းရ
    await act(async () => { areaResolve(); await areaGate; });
    await waitFor(() => expect(container.querySelector('.map-plots-legend')?.textContent).toContain('ဒဂုံဆိပ်ကမ်း'));
    expect(container.querySelector('.map-plots-legend')?.textContent || '').not.toContain('59 Ward');
  });

  it('🔍 zoom အနိမ့်တွင် အကွက် မမြင်ရလျှင် ဂဏန်း မပါသော "ချဲ့ကြည့်ရန်" သတိပေးသည်', async () => {
    // zoom ကို လုံးဝ မထိ (၂၀၂၆-၁၀-၁၂ — အသုံးပြုသူ ထားသည့် zoom အတိုင်း)
    const map = { ...fakeMap, setZoom: vi.fn(), fitBounds: vi.fn() };
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const { container } = renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(container.querySelector('.map-boundary-info')?.textContent).toContain('ချဲ့ကြည့်ရန်'));
    // 🚫 ဂဏန်း လုံးဝ မပါရ (2026-10-08 မူဝါဒ)
    expect(container.querySelector('.map-boundary-info').textContent).not.toMatch(/[0-9]/);
    // 🧭 zoom/မြင်ကွင်း မထိ (၂၀၂၆-၁၀-၁၂)
    expect(map.setZoom).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  // 👁 interactive={false} — စာရင်းသွင်းသည့် မြေပုံများ (MapDrawer) တွင် အကွက်များကို
  // "ကြည့်ရှုရန် အလွှာ" အဖြစ်သာ ဆွဲသည် — polygon click/popup များက မြေပုံပေါ် နေရာရွေးခြင်း၊
  // ခြံကွက်ဆွဲခြင်း (leaflet-draw) ကို မနှောင့်ယှက်ရ
  it('👁 interactive={false} — အကွက် များကို ကြည့်ရှုရန် အလွှာ အဖြစ် ဆွဲသည် (popup မချိတ်)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const map = { ...fakeMap, getZoom: () => 17 };
    renderLayer(map, { interactive: false });
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.some((c) => c.opts.className === 'plot-parcel')).toBe(true));
    const parcel = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    // Leaflet ကို interactive=false ပေး — click များသည် မြေပုံ (နောက်ခံ) သို့ တိုက်ရိုက် ရောက်သည်
    expect(parcel.opts.interactive).toBe(false);
    // popup မချိတ် (mock က onEachFeature ကို မခေါ်သဖြင့် ကိုယ်တိုင် ခေါ်၍ စစ်သည်)
    const popups = [];
    const child = { bindPopup: (h) => { popups.push(h); return child; } };
    parcel.opts.onEachFeature({ properties: { Plot_No: 773 } }, child);
    expect(popups).toHaveLength(0);
  });

  it('👁 interactive (ပုံမှန်) — အကွက် click လျှင် popup (အကွက်အမှတ် · ရပ်ကွက်) ချိတ်သည်', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const map = { ...fakeMap, getZoom: () => 17 };
    renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.some((c) => c.opts.className === 'plot-parcel')).toBe(true));
    const parcel = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    expect(parcel.opts.interactive).toBe(true);
    const popups = [];
    const child = { bindPopup: (h) => { popups.push(h); return child; } };
    parcel.opts.onEachFeature({ properties: { Plot_No: 773 } }, child);
    expect(popups).toHaveLength(1);
    expect(popups[0]).toContain('773');
  });

  // 🧭 ၂၀၂၆-၁၀-၀၈ တောင်းဆိုချက် — “အကွက်ရှာရင်လဲ Get Direction ပေါ်စေချင်တယ်”
  // property marker popups များတွင် ပါပြီးသား Google Maps လမ်းကြောင်းပြ link ကို
  // အကွက် (plot) popup ထဲတွင်ပါ ချိတ်ရမည် — destination = အကွက်၏ အတွင်းအမှတ် (label anchor)
  it('🧭 အကွက် popup — Get Direction (Google Maps လမ်းကြောင်းပြ) link ပါသည်', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const map = { ...fakeMap, getZoom: () => 17 };
    renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.some((c) => c.opts.className === 'plot-parcel')).toBe(true));
    const parcel = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    const popups = [];
    const opts = [];
    const child = { bindPopup: (h, o) => { popups.push(h); opts.push(o); return child; } };
    // geometry ပါသော feature — labelPointOf မှ အကွက်အတွင်းအမှတ် (destination) ရသည်
    parcel.opts.onEachFeature(
      {
        properties: { Plot_No: 773 },
        geometry: { type: 'Polygon', coordinates: [[[96.25, 16.835], [96.2505, 16.835], [96.2505, 16.8353], [96.25, 16.8353], [96.25, 16.835]]] },
      },
      child
    );
    expect(popups).toHaveLength(1);
    expect(popups[0]).toContain('773');
    // Google Maps လမ်းကြောင်းပြ link — destination ကို lat,lng အဖြစ် ပါရမည်
    expect(popups[0]).toContain('https://www.google.com/maps/dir/?api=1&destination=');
    expect(popups[0]).toMatch(/destination=16\.\d+,\s*96\.\d+/);
    // 🧭 စာသား အတို (၂၀၂၆-၁၀-၀၈ — “စာအရမ်းရှည်တယ် · လမ်းကြောင်းပြ လောက်ဆိုရပြီ”)
    expect(popups[0]).toContain('လမ်းကြောင်းပြ');
    expect(popups[0]).not.toContain('Google Maps လမ်းကြောင်းပြ');
    // property marker popup များနှင့် တူညီသည့် ပုံစံ (mm-nav class + popup wrapper)
    expect(popups[0]).toContain('class="mm-nav"');
    expect(opts[0] && opts[0].className).toBe('map-marker-popup-wrap');
  });

  it('🚫 base tile ကို လုံးဝ မထိ — အကွက် ဖွင့်/ပိတ်လျှင်လည်း OSM အတိုင်း ဆက်ရှိ (CARTO watermark fix)', async () => {
    // ⚠️ ယခင် base-swap (CARTO voyager_nolabels) ကို ဖျက်ထားသည် — CARTO က API key လိုအပ်လာပြီး
    // key မပါလျှင် "API KEY REQUIRED" watermark tile ပြန်သဖြင့် မြေပုံတစ်ခုလုံး watermark ဖြစ်ခဲ့သည်။
    // ဤ test က — အကွက် ဖွင့်ချိန် base layer တစ်ခုမှ ဖယ်/အစားထိုး မလုပ်ကြောင်း ကာသည်။
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const osm = { __osm: true };
    const map = {
      ...fakeMap,
      layers: [osm],
      hasLayer: (l) => map.layers.includes(l),
      addLayer: (l) => map.layers.push(l),
      removeLayer: (l) => { map.layers = map.layers.filter((x) => x !== l); },
    };
    renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.length).toBeGreaterThan(0)); // အကွက် ဖွင့်ပြီး (ဆွဲပြီး)
    // OSM base မြေပုံပေါ်တွင် ဆက်ရှိဆဲ · tile layer တစ်ခုမှ မဖန်တီး/မတပ်
    expect(map.layers.includes(osm)).toBe(true);
    expect(tilesAdded).toHaveLength(0);
  });

  // 🏠 Ward ဦးစားပေး — Zoom ဝေး Ward (နယ်နိမိတ်) ပေါ်နေစဉ် အကွက်များ မပေါ်ရ ·
  // zoom ချဲ့၍ Ward ပျောက်မှ အကွက်များ ပြန်ပေါ်ရမည် (တောင်းဆိုချက် 2026-09-25)
  it('🏠 zoom ဝေး (Ward မြင်ရစဉ်) ဖွင့်လျှင် အကွက် layer မဆွဲ — Ward သာ ပြသည်', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return qgisIndex;
      return String(url).includes('-area') ? oneFeature({ Ward: '59 Ward' }) : oneFeature({ Plot_No: 773 });
    }));
    // z14 — အကွက် minZoom (17) အောက် · ခလုတ်က zoom ကို မထိတော့သဖြင့် (၂၀၂၆-၁၀-၁၂)
    // syncZoom က z14 (Ward မြင်ရသည့် zoom) အတိုင်း ဆုံးဖြတ်သည် — Ward သာ ဆွဲ · အကွက် မဆွဲ
    const map = { ...fakeMap, getZoom: () => 14 };
    const user = userEvent.setup();
    const { container } = renderLayer(map);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    await waitFor(() => expect(added.some((x) => x === map)).toBe(true));
    // 🧭 zoom ကို မထိ — Ward သာ မြင်ရသည့် z14 အတိုင်း (၂၀၂၆-၁၀-၁၂ တောင်းဆိုချက်)
    expect(map.setZoom).not.toHaveBeenCalled();
    // နယ်နိမိတ် (area) layer သာ ဆွဲ — အကွက် (plot) မဆွဲ
    const classes = geoCalls.map((c) => c.opts.className);
    expect(classes).toContain('plot-area');
    expect(classes).not.toContain('plot-parcel');
    // legend — Ward အရောင် သာ ပါ · zoom အကြိုပြ ကို ဂဏန်း မပါဘဲ ပြ (2026-10-08 မူဝါဒ)
    expect(container.querySelector('.map-plots-legend')?.textContent).toContain('59 Ward');
    expect(container.querySelector('.map-boundary-info')?.textContent).toContain('ချဲ့ကြည့်ရန်');
    expect(container.textContent).not.toMatch(/zoom\s*\d/);
  });

  it('🏠 zoomend — Ward မြင်ရလျှင် အကွက် group မှ ဖြုတ် · Ward ပျောက်လျှင် ပြန်ထည့် (z14 ↔ z17)', async () => {
    let zoom = 17;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return qgisIndex;
      return String(url).includes('-area') ? oneFeature({ Ward: '59 Ward' }) : oneFeature({ Plot_No: 773 });
    }));
    const map = { ...fakeMap, getZoom: () => zoom };
    const user = userEvent.setup();
    renderLayer(map);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    await waitFor(() => expect(geoCalls.some((c) => c.opts.className === 'plot-parcel')).toBe(true));
    const group = groups[groups.length - 1];
    expect(group).toBeTruthy();
    const parcel = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    expect(group.hasLayer(parcel)).toBe(true); // z17 — Ward ပျောက် → အကွက် ပေါ်

    // ချုံ့သည် (z14) → Ward (max 16) ပြန်ပေါ် → အကွက် group မှ ဖြုတ် (Ward ဦးစားပေး) ·
    // Ward layer ကို မဆွဲရသေးလျှင် (z17 ဖွင့်ချိန် lazy ချန်ထား) ဤ zoomend တွင် ဆွဲ၍ ထည့်သည်
    zoom = 14;
    await act(async () => { handlers.zoomend && handlers.zoomend(); });
    await waitFor(() => expect(group.hasLayer(parcel)).toBe(false));
    const area = geoCalls.find((c) => c.opts.className === 'plot-area'); // z14 ရောက်မှ ဆွဲ (lazy)
    await waitFor(() => expect(area && group.hasLayer(area)).toBe(true)); // Ward layer ပြန်ပေါ်

    // ပြန်ချဲ့သည် (z17) → Ward ပျောက် → အကွက် ပြန်ထည့်
    zoom = 17;
    await act(async () => { handlers.zoomend && handlers.zoomend(); });
    await waitFor(() => expect(group.hasLayer(parcel)).toBe(true));
    expect(group.hasLayer(area)).toBe(false);
  });

  // 🚫 ထုတ်လုပ်မှု index ဒေတာ (DagonSeikkan_0 min 0/max 17 · Wards_2 min 2/max 16) — z18 တွင်
  // အကွက် ၃၈၆ ကွက် လုံးဝ ပျောက်ခဲ့သည် (ပြဿနာ 2026-09-29: ‟Zoom ဆွဲရင်း နီးလာရင် အကွက် ပျောက်”)
  it('🚫 index တွင် plot maxZoom 17 ဖြစ်နေလည်း z18 တွင် အကွက် မပျောက်', async () => {
    const plot = {
      id: 'dagonseikkan-0', kind: 'plot', label: 'ဒဂုံဆိပ်ကမ်း အကွက်များ', file: 'dagonseikkan-0.geojson', hash: 'aaaa', count: 386,
      bbox: [16.835, 96.252, 16.840, 96.256], labelField: 'Plot_No', sampleLabel: '773', minZoom: 0, maxZoom: 17,
      style: { fill: '#ff0000', stroke: '#ffffff', weight: 1 },
    };
    const ward = {
      id: 'wards-2-area', kind: 'area', label: 'Wards_2', file: 'wards-2-area.geojson', hash: 'bbbb', count: 5,
      bbox: [16.835, 96.249, 16.842, 96.256], labelField: 'Ward', sampleLabel: '16A Ward', minZoom: 2, maxZoom: 16,
      style: { fill: '#1b9bff', stroke: '#1919b7', weight: 1 },
    };
    let zoom = 18;
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return { ok: true, json: async () => ({ version: 2, sets: [plot, ward] }) };
      return String(url).includes('-area') ? oneFeature({ Ward: '16A Ward' }) : oneFeature({ Plot_No: 773 });
    }));
    const map = { ...fakeMap, getZoom: () => zoom };
    const user = userEvent.setup();
    renderLayer(map);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    await waitFor(() => expect(geoCalls.some((c) => c.opts.className === 'plot-parcel')).toBe(true));
    const parcel = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    const group = groups[groups.length - 1];
    expect(group.hasLayer(parcel)).toBe(true); // z18 — အကွက် ပေါ် (max 17 က မဖျောက်ရ)

    // z17 / z20 သို့ ရွှေ့ခြင်း — အကွက် ဆက် ပေါ်နေရ (minZoom 0)
    for (const z of [17, 20]) {
      zoom = z;
      await act(async () => { handlers.zoomend && handlers.zoomend(); });
      await waitFor(() => expect(group.hasLayer(parcel)).toBe(true));
    }

    // ချုံ့သည် (z14) — Ward (2–16) ပြန်ပေါ် → အကွက် ဖျောက် (ဦးစားပေး စည်းမျဉ်း မပြောင်း)
    zoom = 14;
    await act(async () => { handlers.zoomend && handlers.zoomend(); });
    await waitFor(() => expect(group.hasLayer(parcel)).toBe(false));
  });

  it('⚡ prefetch — index ရောက်ပြီးမှ geojson ဖိုင်များ နောက်ကွယ်မှ ကြိုဆွဲ၍ cache ထားသည် (နှိပ်ချိန် မြန်ရန်)', async () => {
    // requestIdleCallback မရှိသော jsdom — setTimeout(run, 1500) fallback path ဖြင့် စမ်းသည်
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return qgisIndex;
      return oneFeature({ Plot_No: 773 });
    }));
    const user = userEvent.setup();
    renderLayer(fakeMap);
    await screen.findByRole('button', { name: 'အကွက်' });
    // idle callback (1.5s) ပြီးမှ prefetch စသည် — စောင့်၍ စစ်
    await act(async () => { await new Promise((r) => setTimeout(r, 1700)); });
    // geojson ဖိုင်များ (dagon-seikkan + dagon-seikkan-area) ကို နှိပ်စရာ မလိုဘဲ ကြိုဆွဲပြီးသည်
    const geoUrls = fetch.mock.calls.map((c) => String(c[0])).filter((u) => u.includes('.geojson'));
    expect(geoUrls.length).toBeGreaterThanOrEqual(2);
    // နှိပ်လျှင် — cache မှ ဖတ်၍ geoJSON ဆွဲ (geojson အတွက် fetch အသစ် မလို)
    const fetchCountBefore = fetch.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.length).toBeGreaterThanOrEqual(1));
    const newGeoFetches = fetch.mock.calls.slice(fetchCountBefore).filter((c) => String(c[0]).includes('.geojson'));
    expect(newGeoFetches).toEqual([]); // cache hit — network မသွား
  });

  it('geojson ရယူ၍ မရလျှင် ခလုတ်က ချက်ချင်း ပြန်ပိတ် + သတိပေး (မြေပုံ မပျက်)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : { ok: false, status: 500 })));
    const user = userEvent.setup();
    renderLayer(fakeMap);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(btn.getAttribute('aria-pressed')).toBe('false');
  });

  it('မြေပုံ မရှိသေးလျှင် (mapRef null) နှိပ်လည် ချက်မပစ် · ခလုတ် မဖွင့်', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => qgisIndex));
    const user = userEvent.setup();
    renderLayer(null);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
  });

  // 🧱 ၂၀၂၆-၁၀-၀၈ — အသုံးပြုသူ တိုင်ချက်: ‟အကွက် နဲ့ နယ်နိမိတ် Button ကြားမှာ ဟနေတယ်၊ အဲ့ကြားထဲ
  // နံပါတ်ပြနေတာရှိရင် ဖျောက်လိုက်ပါ”။ (၁) အရေအတွက်/zoom အကြိုပြ သည် ခလုတ်၏ **ထဲ**တွင်သာ (ကြားကွက်
  // ထဲ သီးသန့် pill မကျန်ရ) · (၂) ထောင့် ခလုတ်စု အောက် ကျသည့် အကွက်နံပါတ် label များ ချိတ်ခြင်း မရှိရ။
  it('🧱 ခလုတ် ၂ ခု ကြားကွက် ထဲ နံပါတ် မကျန်ရ — ခလုတ်၏ ထဲတွင်လည်း ဂဏန်း လုံးဝ မပေါ်တော့', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const { container } = renderLayer(fakeMap);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    // 🔢 ၂၀၂၆-၁၀-၀၈ — ခလုတ်၏ ထဲတွင် ဂဏန်း လုံးဝ မပြ (label သာ)
    await waitFor(() => expect(btn.textContent).toBe('အကွက်'));
    // ခလုတ်စု (`.map-plots-wrap`) တွင် ပါဝင်သည့် အရာ — ခလုတ် တစ်ခုတည်း (ဖွင့်မထားလျှင် အညွှန်း မရှိ)
    await waitFor(() => expect(container.querySelector('.map-plots-wrap')?.children.length).toBe(1));
    expect(container.querySelector('.map-plots-hint')).toBe(null);
  });

  it('🧱 ထောင့် ခလုတ်စု (အကွက်/နယ်နိမိတ်) အောက် ကျသည့် label များကို မချိတ်', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    // မြေပုံ container + `.map-box > .map-corner-stack` (တကယ့် DOM) — rect များကို ကိုယ်တိုင် သတ်မှတ်သည်
    const containerEl = document.createElement('div');
    const mapBox = document.createElement('div');
    mapBox.className = 'map-box';
    const stack = document.createElement('div');
    stack.className = 'map-corner-stack';
    containerEl.appendChild(mapBox);
    mapBox.appendChild(stack);
    containerEl.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 600, right: 1000, bottom: 600 });
    // fakeMap.latLngToContainerPoint = { x: lng*4900, y: -lat*4900 } — (96.2, 16.8) ≈ (471380, -82320)
    stack.getBoundingClientRect = () => ({ left: 471360, top: -82330, width: 120, height: 40, right: 471480, bottom: -82290 });
    // ⚠️ fakeMap ၏ mapping သည် {lat, lng} ကို မျှော်သည် — label anchor က [lat, lng] array ဖြစ်သဖြင့်
    // နှစ်မျိုးလုံး လက်ခံသည့် mapping (တကယ့် Leaflet ကလည်း နှစ်မျိုးလုံး လက်ခံသည်)
    const map = {
      ...fakeMap,
      getZoom: () => 17,
      getContainer: () => containerEl,
      latLngToContainerPoint: (ll) => {
        const lat = Array.isArray(ll) ? ll[0] : ll.lat;
        const lng = Array.isArray(ll) ? ll[1] : ll.lng;
        return { x: lng * 4900, y: -lat * 4900 };
      },
    };
    renderLayer(map);
    await user.click(await screen.findByRole('button', { name: 'အကွက်' }));
    await waitFor(() => expect(geoCalls.length).toBe(1));
    const parcel = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    const tooltipEl = { style: {} };
    const mkChild = () => {
      const child = {
        __text: null,
        bindTooltip: (tx) => { child.__text = tx; },
        unbindTooltip: () => { child.__text = null; },
        bindPopup: () => {},
        on: () => {},
        getTooltip: () => ({ getElement: () => tooltipEl, setLatLng: () => {} }),
        getBounds: () => ({ getSouthWest: () => ({ lat: 16.8, lng: 96.2 }), getNorthEast: () => ({ lat: 16.81, lng: 96.21 }) }),
      };
      return child;
    };
    const under = mkChild(); // anchor ≈ (471380, -82320) — ခလုတ်စု box အတွင်း
    const outside = mkChild(); // anchor ≈ (471625, -82565) — box အပြင်
    const sq = (lng, lat) => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + 0.0003, lat], [lng + 0.0003, lat + 0.0003], [lng, lat]]] });
    parcel.opts.onEachFeature({ properties: { Plot_No: 1844 }, geometry: sq(96.2, 16.8) }, under);
    parcel.opts.onEachFeature({ properties: { Plot_No: 1845 }, geometry: sq(96.25, 16.85) }, outside);
    expect(map.getContainer().querySelector('.map-corner-stack')).toBeTruthy(); // box ကို တိုင်းနိုင်သည်
    await act(async () => { handlers.moveend && handlers.moveend(); });
    // ခလုတ်စု အောက် — နံပါတ် မချိတ် · ခလုတ်စု အပြင် — ပုံမှန် ချိတ်
    expect(outside.__text).toBe('1845');
    expect(under.__text).toBe(null);
  });

  // 🏁 QGIS ၏ layer scale visibility ကဲ့သို့ — zoom အပိုင်းအခြား ရောက်သည်နှင့် ခလုတ် မနှိပ်ဘဲ ပေါ်သည်
  it('🏁 QGIS zoom ရောက်လျှင် (z17) ခလုတ် မနှိပ်ဘဲ အလိုအလျောက် ပေါ်သည် · zoom ကို မချိန်', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return qgisIndex;
      return String(url).includes('-area') ? oneFeature({ Ward: '59 Ward' }) : oneFeature({ Plot_No: 773 });
    }));
    const map = { ...fakeMap, getZoom: () => 17 };
    const { container } = renderLayer(map, { auto: true });
    const btn = await screen.findByRole('button', { name: 'အကွက်' });

    await waitFor(() => expect(geoCalls.length).toBe(1));
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    // z17 — အကွက် (min 17) သာ မြင်ရ (နယ်နိမိတ် max 16) → lazy build က အကွက် layer သာ ဆွဲ
    expect(geoCalls[0].opts.className).toBe('plot-parcel');
    expect(container.querySelector('.map-plots-legend')).toBeTruthy();
    // အလိုအလျောက် ဖြစ်သဖြင့် မြေပုံ zoom ကို မထိ (QGIS zoom ရောက်ပြီးသား)
    expect(map.setZoom).not.toHaveBeenCalled();
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('🏁 zoomend — QGIS zoom အပိုင်းအခြား ထဲ ရောက်သည်နှင့် အလိုအလျောက် ပေါ်လာသည် (z14 → z17)', async () => {
    let zoom = 14;
    const idx = {
      ok: true,
      json: async () => ({
        version: 2,
        sets: [{
          id: 'grid', kind: 'plot', label: 'အကွက်များ', file: 'grid.geojson', hash: 'aa', count: 386,
          bbox: [16.835, 96.252, 16.840, 96.256], labelField: 'Plot_No', sampleLabel: '773',
          minZoom: 17, maxZoom: null, style: {},
        }],
      }),
    };
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? idx : oneFeature({ Plot_No: 773 }))));
    const map = { ...fakeMap, getZoom: () => zoom };
    const { container } = renderLayer(map, { auto: true });
    const btn = await screen.findByRole('button', { name: 'အကွက်' });

    // z14 — QGIS minZoom (17) မရောက်သေး → ဒေတာ မဆွဲ · ခလုတ် မဖွင့် · ခလုတ် ထဲ ဂဏန်း မပြ
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(btn.textContent).toBe('အကွက်');
    expect(geoCalls.length).toBe(0);

    // အသုံးပြုသူ zoom ချဲ့သည် → zoomend
    zoom = 17;
    await act(async () => { handlers.zoomend && handlers.zoomend(); });
    await waitFor(() => expect(geoCalls.length).toBe(1));
    expect(btn.getAttribute('aria-pressed')).toBe('true');
  });

  it('🏁 မြင်ကွင်းသည် ဒေတာ နေရာနှင့် မထိကြလျှင် အလိုအလျောက် မဖွင့် (မလိုအပ်သည့် ဖိုင် မဆွဲ)', async () => {
    const idx = {
      ok: true,
      json: async () => ({
        version: 2,
        sets: [{
          id: 'grid', kind: 'plot', label: 'အကွက်များ', file: 'grid.geojson', count: 1,
          bbox: [16.835, 96.252, 16.840, 96.256], labelField: 'Plot_No', minZoom: 17, maxZoom: null, style: {},
        }],
      }),
    };
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? idx : oneFeature({ Plot_No: 773 }))));
    // z17 ဖြစ်သော်လည်း မြင်ကွင်းသည် မန္တလေး — အကွက် ဒေတာ မပါ
    const map = {
      ...fakeMap,
      getZoom: () => 17,
      getBounds: () => ({ getSouth: () => 21.8, getWest: () => 96.0, getNorth: () => 22.0, getEast: () => 96.2 }),
    };
    const { container } = renderLayer(map, { auto: true });
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await waitFor(() => expect(container.querySelector('.map-plots-wrap')).toBeTruthy());
    expect(btn.textContent).toBe('အကွက်'); // ခလုတ် ထဲ ဂဏန်း မပြ
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    expect(geoCalls.length).toBe(0); // L.geoJSON မဆွဲရ (ဒေတာ မလို)
  });

  it('🏁 လူကိုယ်တိုင် ခလုတ် နှိပ်ပြီးပါက နောက် zoomend တွင် အလိုအလျောက် ပြန်မဖွင့် (ဆုံးဖြတ်ချက် အတည်)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return qgisIndex;
      return oneFeature({ Plot_No: 773 });
    }));
    const map = { ...fakeMap, getZoom: () => 17 };
    const user = userEvent.setup();
    renderLayer(map, { auto: true });
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await waitFor(() => expect(geoCalls.length).toBe(1)); // အလိုအလျောက် ဖွင့်ပြီး

    await user.click(btn); // လူက ပိတ်သည်
    expect(btn.getAttribute('aria-pressed')).toBe('false');

    await act(async () => { handlers.zoomend && handlers.zoomend(); });
    expect(btn.getAttribute('aria-pressed')).toBe('false'); // ပြန်မဖွင့်
    expect(geoCalls.length).toBe(1);
  });
});
