// PlotsLayer — guard tests (leaflet ကို mock လုပ်သည် · jsdom တွင် မြေပုံ တကယ် မဆွဲရ)
// ကာသည့် အချက်: index.json မရှိ/format မှား → ခလုတ် လုံးဝ မပေါ် (မြေပုံ မကျ) ·
// **QGIS အရောင်/label/class** အတိုင်း ဆွဲသည် · zoom အပိုင်းအခြား (grid zoom≥17) ကို လိုက်နာ ·
// geojson မရလျှင် ချက်ချင်း ပြန်ပိတ် + သတိပေး
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LangProvider } from '../context/LangContext.jsx';

const added = [];
const geoCalls = [];
vi.mock('leaflet', () => ({
  default: {
    layerGroup: () => ({
      layers: [],
      addLayer(l) { this.layers.push(l); added.push(l); },
      hasLayer(l) { return this.layers.includes(l); },
      removeLayer(l) { this.layers = this.layers.filter((x) => x !== l); },
      addTo(map) { added.push(map); return this; },
    }),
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

const fakeMap = {
  getZoom: () => 14,
  setZoom: vi.fn(),
  // 0.1° = 490px (label အရွယ် တွက်ချက်မှုကို စမ်းရန်)
  latLngToContainerPoint: (ll) => ({ x: ll.lng * 4900, y: -ll.lat * 4900 }),
  getBounds: () => ({ getSouth: () => 16.7, getWest: () => 96.0, getNorth: () => 17.0, getEast: () => 96.3 }),
  fitBounds: vi.fn(),
  removeLayer: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
};

const renderLayer = (map) =>
  render(
    <LangProvider>
      <PlotsLayer mapRef={{ current: map }} />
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

beforeEach(() => { added.length = 0; geoCalls.length = 0; });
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

  it('ဖွင့်လျှင် QGIS ၏ အရောင်/class/label အတိုင်း layer ဆွဲသည် + legend ပြသည်', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('index.json')) return qgisIndex;
      return String(url).includes('-area') ? oneFeature({ Ward: '59 Ward' }) : oneFeature({ Plot_No: 773 });
    }));
    const user = userEvent.setup();
    const { container } = renderLayer(fakeMap);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    expect(container.querySelector('.map-plots-hint')?.textContent).toBe('386'); // မဖွင့်မီ အကြိုပြ

    await user.click(btn);
    await waitFor(() => expect(geoCalls.length).toBe(2));

    // ဖိုင် URL တွင် content hash ပါရမည် — QGIS ပြန်သွင်းတိုင်း browser cache ကို ဖြတ်ရန်
    expect(fetch.mock.calls.map((c) => String(c[0])).some((u) => u.includes('/plots/dagon-seikkan.geojson?v=4fd9c2b4fa'))).toBe(true);
    // index.json ကို no-cache ဖြင့် ဆဲါရမည် (static server က ၇ ရက် cache ပေးထားသဖြင့်)
    expect(fetch.mock.calls.find((c) => String(c[0]).includes('index.json'))?.[1]?.cache).toBe('no-cache');

    // QGIS အရောင် (fill/stroke) — မှန်းဆထားသည့် အရောင် မဟုတ်ဘဲ QGIS မှ လာသည့် တန်ဖိုး
    const plot = geoCalls.find((c) => c.opts.className === 'plot-parcel');
    expect(plot.opts.style.fillColor).toBe('rgba(15,225,0,0.807)');
    expect(plot.opts.style.color).toBe('rgba(27,197,27,1.0)');
    // label အရွယ်ကို feature အလိုက် ချိန်သည် (Ward 130px သည် နယ်နိမိတ်ထက် မကြီးစေရ)
    const areaCall = geoCalls.find((c) => c.opts.className === 'plot-area');
    // zoom 14 တွင် ရပ်ကွက်နယ်နိမိတ် သာ ပေါ်သဖြင့် ထို layer ၏ label အရွယ်သာ ချိန်သည်
    // (QGIS 130px + 490×490px feature → 127.4px — နယ်နိမိတ်ထက် မကြီးစေရ)
    expect(areaCall.__tooltipEl.style.fontSize).toBe('127.4px');
    // အကွက် layer (zoom ≥ 17) ကို မပြသဖြင့် ၎င်း၏ tooltip ကို မချိန်ပါ
    expect(plot.__tooltipEl.style.fontSize).toBeUndefined();
    const area = geoCalls.find((c) => c.opts.className === 'plot-area');
    expect(area.opts.style.fillColor).toBe('rgba(27,155,255,0.66)');

    // label ကော်လံ — Plot_No / Ward (tooltip permanent)
    expect(plot.opts.onEachFeature).toBeTypeOf('function');

    // မြေပုံတွင် တကယ် ထည့်သည် + legend (အရောင် အတိုက်အခံ) ပေါ်သည်
    expect(added.some((x) => x === fakeMap)).toBe(true);
    expect(container.querySelector('.map-plots-legend')).toBeTruthy();
  });

  it('zoom အပိုင်းအခြား — zoom 14 တွင် အကွက် (zoom≥17) မပြ၊ သတိပေး chip ပေါ် + zoom ချိန်', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => (String(url).includes('index.json') ? qgisIndex : oneFeature({ Plot_No: 773 }))));
    const user = userEvent.setup();
    const { container } = renderLayer(fakeMap);
    const btn = await screen.findByRole('button', { name: 'အကွက်' });
    await user.click(btn);
    await waitFor(() => expect(fakeMap.setZoom).toHaveBeenCalledWith(18)); // 17 + 1
    expect(container.querySelector('.map-plots-hint')?.textContent).toContain('zoom 17+');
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
});
