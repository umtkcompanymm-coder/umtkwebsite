// MapSearchBox — guard tests (leaflet ကို mock · map ကို stub)
// ကာသည့် အချက်:
//  ① အိမ်အမှတ်/အကွက်အမှတ် (ဂဏန်း) ရှာလျှင် Overpass **mirror များကို တစ်ပြိုင်နက်** ခေါ်ပြီး
//     primary ကျလျှင် fallback မှ ရလဒ် ရရမည် — CSP ကြောင့် fallback ပိတ်ခံရသည့် ဖြစ်ရပ်
//     (production တွင် \"ရလဒ် မပေါ်\") ပြန်မဖြစ်စေရ။
//  ② mirror အားလုံး ကျလျှင် အဓိပ္ပာယ်ရှိသည့် သတိပေးချက် (crash မဖြစ်ရ)
//  ③ နေရာအမည် ရိုက်လျှင် Nominatim သို့ ရောက်ပြီး ရလဒ် ပြရမည်
//  ④ 🗺 မြေပုံ ကိုယ်တိုင်၏ ဒေတာ (`/plots/search` — QGIS အကွက်/ရပ်ကွက်) ကို ရှာပြီး
//     ရွေးလျှင် ထို အကွက်သို့ ချဲ့သည် — OSM မှ မတွေ့သည့် သတိပေးချက် မလာစေရ
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { LangProvider } from '../context/LangContext.jsx';
import MapSearchBox from './MapSearchBox.jsx';

// bbox အလွန်ကြီး မဖြစ်စေရ — component က ကြီးလျှင် မြေပုံအလယ် ±0.05° သာ ရှာသည်
const fakeMap = {
  getBounds: () => ({
    getSouth: () => 16.83, getWest: () => 96.25,
    getNorth: () => 16.84, getEast: () => 96.26,
  }),
  getCenter: () => ({ lat: 16.835, lng: 96.255 }),
  getZoom: () => 17,
  addLayer: vi.fn(), removeLayer: vi.fn(),
  flyTo: vi.fn(), flyToBounds: vi.fn(),
};

/** 🗺 server (`/plots/search`) ရလဒ် — အကွက် တစ်ကွက် (ring + bbox ပါ) */
const plotHit = {
  kind: 'plot', setId: 'dagon-seikkan', setLabel: 'DagonSeikkan_0',
  field: 'Plot_No', value: '395', count: 1,
  minZoom: 17, maxZoom: 20, fill: 'rgba(15,225,0,0.8)',
  bbox: [16.835, 96.25, 16.8353, 96.2505],
  center: { lat: 16.83515, lng: 96.25025 },
  rings: [[[96.25, 16.835], [96.2505, 16.835], [96.2505, 16.8353], [96.25, 16.8353], [96.25, 16.835]]],
};

const renderBox = (props = {}) =>
  render(
    <LangProvider>
      <MapSearchBox mapRef={{ current: fakeMap }} {...props} />
    </LangProvider>,
  );

/** ရိုက်ထည့်၍ debounce (450ms) ကို စောင့်သည် */
const type = (text) => {
  const input = document.querySelector('.map-search-input');
  fireEvent.change(input, { target: { value: text } });
  return input;
};

const overpassOk = (hn = '18', street = 'Aung Tha Pyay St') => ({
  ok: true,
  json: async () => ({ elements: [{ type: 'node', lat: 16.8355, lon: 96.2555, tags: { 'addr:housenumber': hn, 'addr:street': street } }] }),
});

describe('🗺 MapSearchBox — ရှာဖွေရေး (Overpass mirror fallback + Nominatim)', () => {
  beforeEach(() => { vi.restoreAllMocks(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('အိမ်အမှတ် ရှာလျှင် mirror အားလုံးကို ခေါ်သည် (တစ်ပြိုင်နက်) — primary ကျလျှင် fallback မှ ရသည်', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      calls.push(String(url));
      if (String(url).includes('overpass-api.de')) throw new Error('net::ERR_FAILED'); // primary ကျ
      if (String(url).includes('overpass.kumi.systems')) return overpassOk('18');
      throw new Error('blocked');
    }));

    renderBox();
    type('18');

    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBe(1);
    }, { timeout: 4000 });

    // fallback မှ ရလာသည့် ရလဒ်
    expect(document.querySelector('.map-search-item').textContent).toContain('18');
    // mirror ၃ ခုလုံး ခေါ်ခဲ့သည် (အစဉ်လိုက် စောင့်ခြင်း မဟုတ်)
    expect(calls.filter((u) => u.includes('overpass')).length).toBe(3);
    expect(document.querySelector('.map-search-msg')).toBeNull();
  }, 10000);

  it('mirror အားလုံး ကျလျှင် သတိပေးချက် ပြသည် (crash မဖြစ်)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      if (String(url).includes('overpass')) throw new Error('net::ERR_FAILED');
      throw new Error('blocked');
    }));

    renderBox();
    type('18');

    await waitFor(() => {
      expect(document.querySelector('.map-search-msg')?.textContent || '').toContain('မအောင်မြင်ပါ');
    }, { timeout: 6000 });
    expect(document.querySelectorAll('.map-search-item').length).toBe(0);
  }, 12000);

  it('နေရာအမည် ရိုက်လျှင် Nominatim မှ ရလဒ် ပြသည်', async () => {
    const urls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      urls.push(String(url));
      return {
        ok: true,
        json: async () => ([{ lat: '16.8', lon: '96.2', display_name: 'မရမ်းကုန်း, ရန်ကုန်မြို့', osm_id: 1 }]),
      };
    }));

    renderBox();
    type('မရမ်းကုန်း');

    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBe(1);
    }, { timeout: 4000 });
    expect(urls.some((u) => u.startsWith('https://nominatim.openstreetmap.org/search'))).toBe(true);
    expect(document.querySelector('.map-search-item').textContent).toContain('မရမ်းကုန်း');
  }, 10000);

  it('🗺 မြေပုံ ဒေတာ (Plot_No) ကို ရှာသည် — OSM မတွေ့သော်လည်း သတိပေးချက် မလာ · ရွေးလျှင် ချဲ့သည်', async () => {
    const urls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.startsWith('/plots/search')) return { ok: true, json: async () => ({ results: [plotHit] }) };
      if (u.includes('overpass')) return { ok: true, json: async () => ({ elements: [] }) }; // OSM တွင် မတွေ့
      return { ok: true, json: async () => ([]) };
    }));

    renderBox();
    type('395');

    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBe(1);
    }, { timeout: 4000 });

    // မြေပုံ ဒေတာ အုပ်စု ခေါင်းစီး + တန်ဖိုး (QGIS ၏ Plot_No)
    expect(document.querySelector('.map-search-head')?.textContent || '').toContain('မြေပုံ ဒေတာ');
    expect(document.querySelector('.map-search-item .msi-main').textContent).toBe('395');
    expect(document.querySelector('.map-search-item .msi-sub').textContent).toContain('DagonSeikkan_0');
    // OSM house-number မတွေ့သည့် သတိပေးချက် မလာရ (အကွက် ရလဒ် ရှိသဖြင့်)
    expect(document.querySelector('.map-search-msg')).toBeNull();
    // server သို့ တကယ် ရောက်သည်
    expect(urls.some((u) => u.startsWith('/plots/search?q=395'))).toBe(true);

    // ရွေးလျှင် ထို အကွက် ဘောင်အတွင်းသို့ ချဲ့သည် (crash မဖြစ်)
    fireEvent.click(document.querySelector('.map-search-item'));
    expect(fakeMap.flyToBounds).toHaveBeenCalled();
    expect(document.querySelector('.map-search-results')).toBeNull(); // dropdown ပိတ်
  }, 10000);

  // ============================================================
  //  🔎 "16,102" — ရပ်ကွက် + အကွက် **ကော်မာ/space** ဖြင့် တွဲရှာခြင်း (၂၀၂၆-၁၀-၀၇ တောင်းဆိုချက်)
  //   · အသုံးပြုသူ ရိုက်သည့် အတိုင်း server သို့ ပို့သည် (ကော်မာ → အကွက်လပ် ပြောင်းခြင်းက server ၏ တာဝန်)
  //   · ရလဒ် ခေါင်းစီးတွင် သုံးမျိုးလုံး ("16B 103" · "16,103" · "16 103") ဖြင့် ရှာနိုင်ကြောင်း ကြိုပြရမည်
  // ============================================================
  it('🔎 "16,102" — ကော်မာအတိုင်း server သို့ ပို့သည် · 16 Ward ထဲက 102 ကို ပြသည်', async () => {
    const urls = [];
    const narrowed = { ...plotHit, value: '102', count: 1, ringWards: ['16 Ward'] };
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.startsWith('/plots/search')) return { ok: true, json: async () => ({ results: [narrowed] }) };
      if (u.includes('overpass')) return { ok: true, json: async () => ({ elements: [] }) };
      return { ok: true, json: async () => ([]) };
    }));

    renderBox();
    type('16,102');

    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBeGreaterThan(0);
    }, { timeout: 4000 });

    // ရိုက်ထားသည့် အတိုင်း (ကော်မာ ပါ) server သို့ ရောက်သည် — normalize ကို server က လုပ်သည်
    expect(urls.some((u) => u.startsWith('/plots/search?q=16%2C102'))).toBe(true);
    // ရလဒ် — 102 (Plot_No · NorthDagon_1) နှင့် သတိပေးချက် မလာ
    const item = document.querySelector('.map-search-item');
    expect(item.querySelector('.msi-main').textContent).toBe('102');
    expect(item.querySelector('.msi-sub').textContent).toContain('DagonSeikkan_0');
    expect(document.querySelector('.map-search-msg')).toBeNull();
    // ခေါင်းစီး — ကော်မာ/space များဖြင့်ပါ ရှာနိုင်ကြောင်း ကြိုပြထားသည်
    const head = document.querySelector('.map-search-head')?.textContent || '';
    expect(head).toContain('16,103');
    expect(head).toContain('16 103');
    expect(head).toContain('16/103');
    expect(head).toContain('16-103');
  }, 10000);

  // 🆕 ရှာနည်း အသစ် (၂၀၂၆-၁၀-၀၇) — ကော်မာ တစ်မျိုးတည်း မဟုတ်တော့
  // `/` `-` `:` `;` `_` `|` `၊` `။` အားလုံး ရပ်ကွက် + အကွက် တွဲရှာမှု အဖြစ် server က ဖတ်သည်
  // (client က ရိုက်သည့် အတိုင်း ပို့သည် — normalize ကို server က လုပ်သည်)
  it('🔎 “16/102” ကဲ့သို့ အခြား အမှတ်အသား ဖြင့် ရိုက်လည် ရလဒ် ရသည် (တိမ်းတူ ပို့)', async () => {
    const urls = [];
    const narrowed = { ...plotHit, value: '102', count: 1, ringWards: ['16 Ward'] };
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      urls.push(u);
      if (u.startsWith('/plots/search')) return { ok: true, json: async () => ({ results: [narrowed] }) };
      if (u.includes('overpass')) return { ok: true, json: async () => ({ elements: [] }) };
      return { ok: true, json: async () => ([]) };
    }));

    renderBox();
    type('16/102');

    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBeGreaterThan(0);
    }, { timeout: 4000 });

    // ရိုက်ထားသည့် အတိုင်း server သို့ ရောက်သည် (normalize ကို server က လုပ်သည်)
    expect(urls.some((u) => u.startsWith('/plots/search?q=16%2F102'))).toBe(true);
    expect(document.querySelector('.map-search-item .msi-main').textContent).toBe('102');
    expect(document.querySelector('.map-search-msg')).toBeNull();
  }, 10000);

  it('Overpass မခေါ်ရ — ဂဏန်းမဟုတ်သော input တွင် overpass host မပါ', async () => {
    const urls = [];
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      urls.push(String(url));
      return { ok: true, json: async () => ([]) };
    }));

    renderBox();
    type('Bahan');

    await waitFor(() => {
      expect(document.querySelector('.map-search-msg')?.textContent || '').toContain('ရှာမတွေ့');
    }, { timeout: 4000 });
    expect(urls.some((u) => u.includes('overpass'))).toBe(false);
  }, 10000);
});

// ============================================================
//  🎯 zoom out ပြဿနာ (2026-10-06) + 🎨 ရွေးချယ်မှု အရောင်
// ------------------------------------------------------------
//  အသုံးပြုသူ တိုင်ချက် — “Plot_No / Ward ရှာလျှင် မြေပုံက zoom out ဖြစ်သွားသည်၊
//  အကွက်ကို အနီးကပ် မပြဘူး”။ အကြောင်းရင်း — ထုတ်လုပ်မှု layer (NorthDagon_1) တွင်
//  QGIS မှ `maxZoom: 0` ပါလာသဖြင့် `flyToBounds(..., { maxZoom: 0 })` ဖြစ်ကာ
//  မြေပုံ တစ်ကမ္ဘာလုံး ချုံ့သွားခဲ့သည်။
// ============================================================
describe('🗺 MapSearchBox — အကွက် ရှာရင် အနီးကပ် ချဲ့ခြင်း + ရွေးချယ်မှု အရောင်', () => {
  beforeEach(() => { vi.restoreAllMocks(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  /** စမ်းသပ်မှု တစ်ခုချင်းအတွက် သီးခြား map stub (call များ မရောစေရ) */
  const stubMap = () => ({
    getBounds: () => ({
      getSouth: () => 16.83, getWest: () => 96.25,
      getNorth: () => 16.84, getEast: () => 96.26,
    }),
    getCenter: () => ({ lat: 16.835, lng: 96.255 }),
    getZoom: () => 17,
    addLayer: vi.fn(), removeLayer: vi.fn(),
    flyTo: vi.fn(), flyToBounds: vi.fn(),
  });

  /** `/plots/search` ရလဒ် — ထုတ်လုပ်မှု ဒေတာ၏ တန်ဖိုးများ (maxZoom 0 / 17) */
  const hit = (over = {}) => ({
    ...plotHit,
    ...over,
    bbox: over.bbox || [16.837702, 96.253643, 16.837879, 96.253903],
    rings: over.rings || [[[96.253643, 16.837702], [96.253903, 16.837702], [96.253903, 16.837879], [96.253643, 16.837879], [96.253643, 16.837702]]],
  });

  const stubSearch = (results) => vi.stubGlobal('fetch', vi.fn(async (url) => {
    const u = String(url);
    if (u.startsWith('/plots/search')) return { ok: true, json: async () => ({ results }) };
    if (u.includes('overpass')) return { ok: true, json: async () => ({ elements: [] }) };
    return { ok: true, json: async () => ([]) };
  }));

  const clickFirstResult = async (map) => {
    renderBox({ mapRef: { current: map } });
    type('35');
    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBeGreaterThan(0);
    }, { timeout: 4000 });
    fireEvent.click(document.querySelector('.map-search-item'));
  };

  it('🚫 maxZoom = 0 ဖြစ်နေလျှင် မြေပုံ zoom out မဖြစ်ရ — fit maxZoom အများဆုံး ၁၉ (အကွက်ဆီ ချဲ့)', async () => {
    const map = stubMap();
    stubSearch([hit({ setId: 'northdagon-1', setLabel: 'NorthDagon_1', value: '35', minZoom: null, maxZoom: 0 })]);
    await clickFirstResult(map);

    expect(map.flyToBounds).toHaveBeenCalledTimes(1);
    const opts = map.flyToBounds.mock.calls[0][1];
    expect(opts.maxZoom).toBeGreaterThanOrEqual(17); // အနီးကပ် ချဲ့သည် (zoom out မဖြစ်)
    expect(opts.maxZoom).toBeLessThanOrEqual(19);
    expect(opts.padding).toEqual([70, 70]);
    expect(map.flyTo).not.toHaveBeenCalled();
  });

  it('maxZoom 17 ရှိသည့် layer လည်း အကွက်ဆီ ချဲ့သည် (zoom out မဖြစ်)', async () => {
    const map = stubMap();
    stubSearch([hit({ setId: 'dagonseikkan-0', setLabel: 'DagonSeikkan_0', value: '358', minZoom: 0, maxZoom: 17 })]);
    await clickFirstResult(map);
    expect(map.flyToBounds.mock.calls[0][1].maxZoom).toBeGreaterThanOrEqual(17);
  });

  it('🎨 ရွေးချယ်မှု အရောင် — layer ၏ selectColor ဖြင့် အကွက် ဘောင်ခတ်သည်', async () => {
    const map = stubMap();
    stubSearch([hit({ value: '35', selectColor: '#00ffff' })]);
    await clickFirstResult(map);

    // featureGroup → polygon ၏ အရောင် (Leaflet option)
    const group = map.addLayer.mock.calls.map((c) => c[0]).find((l) => l && typeof l.getLayers === 'function');
    expect(group).toBeTruthy();
    const poly = group.getLayers()[0];
    expect(poly.options.color).toBe('#00ffff');
    expect(poly.options.fillColor).toBe('#00ffff');
  });

  it('🎨 selectColor မသတ်မှတ်လျှင် ပုံသေ အနီနှင့် ဘောင်ခတ်သည် (မူလ အတိုင်း)', async () => {
    const map = stubMap();
    stubSearch([hit({ value: '35', selectColor: null })]);
    await clickFirstResult(map);
    const group = map.addLayer.mock.calls.map((c) => c[0]).find((l) => l && typeof l.getLayers === 'function');
    expect(group.getLayers()[0].options.color).toBe('#ea4335');
  });

  // 🧭 ၂၀၂၆-၁၀-၀၈ တောင်းဆိုချက် — “အကွက်ရှာရင်လဲ Get Direction ပေါ်စေချင်တယ်”
  //   · အကွက် ရလဒ် ရွေးလျှင် ထို အကွက်၏ အလယ်တွင် pin ချရမည်
  //   · ထို pin ၏ popup တွင် Google Maps လမ်းကြောင်းပြ link ပါရမည် (destination = အကွက် အလယ်)
  it('🧭 အကွက် ရလဒ် ရွေးလျှင် pin + Get Direction popup ချသည် (featureGroup/marker နှစ်မျိုးလုံး)', async () => {
    const map = stubMap();
    stubSearch([hit({ value: '35' })]);
    await clickFirstResult(map);

    // dashed ဘောင် (featureGroup) — ယခင် အတိုင်း ရှိနေဆဲ
    const group = map.addLayer.mock.calls.map((c) => c[0]).find((l) => l && typeof l.getLayers === 'function');
    expect(group).toBeTruthy();

    // 🧭 pin — marker ကို ထပ်မံ ချထားသည်
    // (⚠️ featureGroup ကလည်း getPopup ရှိသဖြင့် marker ကို getLatLng ဖြင့် ခွဲရသည်)
    const marker = map.addLayer.mock.calls.map((c) => c[0]).find((l) => l && typeof l.getLatLng === 'function');
    expect(marker).toBeTruthy();
    const html = String(marker.getPopup() && marker.getPopup().getContent());
    expect(html).toContain('35');
    // destination = ringCenter (ring ၏ ပျမ်းမျှ အမှတ်) — lat ≈ 16.83777 · lng ≈ 96.25374
    expect(html).toMatch(/maps\/dir\/\?api=1&destination=16\.8377\d*,96\.2537\d*/);
    // 🧭 စာသား အတို (၂၀၂၆-၁၀-၀၈ — “စာအရမ်းရှည်တယ် · လမ်းကြောင်းပြ လောက်ဆိုရပြီ”)
    expect(html).toContain('လမ်းကြောင်းပြ');
    expect(html).not.toContain('Google Maps လမ်းကြောင်းပြ');
  });

  // 🔍 တူညီသည့် နံပါတ် အကွက် များစွာ (ဥပမာ NorthDagon ရဲ့ "110" ၃ ကွက်) —
  // အားလုံး union fit လုပ်လျှင် zoom out အဝေးကြီး ဖြစ်သွားသည် (ပြဿနာ 2026-10-07) —
  // မြေပုံဗဟို **အနီးဆုံး ring** ကိုသာ fit ရမည် · ကျန် match များ dashed ဘောင်အဖြစ် ဆက်ပြရမည်
  // ring တစ်ခု = [[lng,lat], …] (GeoJSON outer ring) — server မှ ပါလာသည့် ပုံစံ
  const NEAR_RING = [[96.253, 16.8352], [96.2535, 16.8352], [96.2535, 16.8355], [96.253, 16.8355], [96.253, 16.8352]]; // ဗဟို (16.835, 96.255) အနီး
  const FAR_RING_A = [[96.21, 16.87], [96.2105, 16.87], [96.2105, 16.8703], [96.21, 16.8703], [96.21, 16.87]]; // ~5km ဝေး
  const FAR_RING_B = [[96.30, 16.80], [96.3005, 16.80], [96.3005, 16.8003], [96.30, 16.8003], [96.30, 16.80]]; // အကြေားဗဟို ဆန့်ကျင်ဘက်
  it('🔍 အကွက် match များစွာ — ဗဟိုအနီးဆုံး ring ကိုသာ fit (zoom out အဝေး မဖြစ်ရ)', async () => {
    const map = stubMap();
    // real Leaflet polygon သည် small ring ကို ပေါ့ပေါ့ပါး ဖန်တီး၍ bounds ရသည် (jsdom ဖြင့်)
    stubSearch([hit({ setId: 'northdagon-1', setLabel: 'NorthDagon_1', value: '110', count: 3,
      rings: [FAR_RING_A, NEAR_RING, FAR_RING_B] })]);
    await clickFirstResult(map);

    expect(map.flyToBounds).toHaveBeenCalledTimes(1);
    // fit bounds မှာ **အနီးဆုံး ring ၏ bounds** သာ ဖြစ်ရမည် — ဝေးရာ ၂ ခု (east 96.21/96.30) မပါရ
    const b = map.flyToBounds.mock.calls[0][0];
    // Leaflet bounds (lat/lng) အတိအကျ — south/north = lat · west/east = lng
    expect(b.getSouth()).toBe(16.8352);   // NEAR ring ၏ lat min — ဝေးရာ (16.80/16.87) မပါ
    expect(b.getNorth()).toBe(16.8355);   // NEAR ring ၏ lat max
    expect(b.getWest()).toBe(96.253);     // NEAR ring ၏ lng min
    expect(b.getEast()).toBe(96.2535);    // NEAR ring ၏ lng max
    // dashed ဘောင် featureGroup မှာ ring ၃ ခုလုံး ဆက်ပြထားသည်
    const group = map.addLayer.mock.calls.map((c) => c[0]).find((l) => l && typeof l.getLayers === 'function');
    expect(group.getLayers().length).toBe(3);
  });

  it('🔍 အကွက် match တစ်ခုတည်း — ယခင် အတိုင်း ring bounds ဖြင့် fit', async () => {
    const map = stubMap();
    stubSearch([hit({ value: '35', rings: [NEAR_RING] })]);
    await clickFirstResult(map);
    const b2 = map.flyToBounds.mock.calls[0][0];
    expect(b2.getSouth()).toBe(16.8352);
    expect(b2.getNorth()).toBe(16.8355);
    expect(b2.getWest()).toBe(96.253);
    expect(b2.getEast()).toBe(96.2535);
  });

  // 🏘 အသုံးပြုသူ တိုင်ချက် (၂၀၂၆-၁၀-၀၇) — “16B Ward ထဲက 103 ကို အလွယ်တကူ ရှာတွေ့ချင်တာ”
  // အကွက် နံပါတ် တူညီသည့် အကွက် ၃ ကွက် (16A · 16B · 16 Ward) ရှိလျှင် မည်သည့် ရပ်ကွက် ထဲက
  // လဲ မသိရ → server က ringWards (rings နှင့် တွဲနေသည့် ရပ်ကွက် အမည်) ပို့သည်။
  // client က chip များ ပြပြီး နှိပ်လျှင် **ထို ရပ်ကွက် ၏ အကွက်ကိုသာ** ချဲ့ပြရမည်
  it('🏘 ringWards ပါလာလျှင် ရပ်ကွက် အလိုက် chip ပြ · နှိပ်လျှင် ထို ရပ်ကွက် အကွက်သာ ချဲ့သည်', async () => {
    const map = stubMap();
    stubSearch([hit({
      setId: 'northdagon-1', setLabel: 'NorthDagon_1', value: '103', count: 3,
      rings: [FAR_RING_A, NEAR_RING, FAR_RING_B],
      ringWards: ['16A Ward', '16B Ward', '16 Ward'],
    })]);
    renderBox({ mapRef: { current: map } });
    type('103');
    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-ward').length).toBe(3);
    }, { timeout: 4000 });

    const chips = [...document.querySelectorAll('.map-search-ward')];
    // chip ၁ ခုလျှင် အကွက် ၁ ကွက် — count badge မလိုသဖြင့် အမည်သာ
    expect(chips.map((c) => c.textContent)).toEqual(['16A Ward', '16B Ward', '16 Ward']);

    // 「16B Ward」 chip (= NEAR_RING) ကို နှိပ်
    fireEvent.click(chips[1]);
    expect(map.flyToBounds).toHaveBeenCalledTimes(1);
    const b = map.flyToBounds.mock.calls[0][0];
    expect(b.getSouth()).toBe(16.8352);
    expect(b.getWest()).toBe(96.253);
    expect(b.getEast()).toBe(96.2535);

    // ဘောင်ခတ်သည့် polygon — ထို ရပ်ကွက်၏ ring **တစ်ခုတည်း** (၃ ခု မဟုတ်)
    const group = map.addLayer.mock.calls.map((c) => c[0]).find((l) => l && typeof l.getLayers === 'function');
    expect(group.getLayers().length).toBe(1);
  });

  it('🏘 ringWards မပါ / ရပ်ကွက် တစ်ခုတည်း ဖြစ်လျှင် chip မပေါ် (ယခင် အတိုင်း ရိုးရိုး)', async () => {
    const map = stubMap();
    stubSearch([hit({ value: '103', count: 3, rings: [NEAR_RING, NEAR_RING], ringWards: [null, null] })]);
    renderBox({ mapRef: { current: map } });
    type('103');
    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBeGreaterThan(0);
    }, { timeout: 4000 });
    expect(document.querySelectorAll('.map-search-ward').length).toBe(0);
  });
});

// ⚡ ၂၀၂၆-၁၁-၁၆ တိုင်ချက် — “26 ဆိုရှာရင် အောက်မှာ ပြပေးတယ် ဒါပေမဲ့ Loading အတိုင်း လည်နေတုန်း ·
//    Loading မရပ်ခင် အောက်က ဟာကို ရွေးပြီးသွားရင်လဲ loading ရပ်သွားရင် အောက်က ရွေးစရာ ပြန်ပြနေတယ်”
// ရလဒ် ရွေးလျှင် လည်နေဆဲ ရှာဖွေမှုကို အလကား ဖြစ်စေ (seq) + spinner ရပ် — နောက်မှ ရောက်လာသည့်
// OSM ရလဒ်က dropdown ကို ပြန် မ ဖွင့်ရ။
describe('🗺 MapSearchBox — loading မရပ်ခင် ရလဒ် ရွေးချယ်မှု', () => {
  beforeEach(() => { vi.restoreAllMocks(); });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  const stubMap = () => ({
    getBounds: () => ({
      getSouth: () => 16.83, getWest: () => 96.25,
      getNorth: () => 16.84, getEast: () => 96.26,
    }),
    getCenter: () => ({ lat: 16.835, lng: 96.255 }),
    getZoom: () => 17,
    addLayer: vi.fn(), removeLayer: vi.fn(),
    flyTo: vi.fn(), flyToBounds: vi.fn(),
  });

  const plot26 = {
    ...plotHit,
    value: '26',
    rings: [[[96.253643, 16.837702], [96.253903, 16.837702], [96.253903, 16.837879], [96.253643, 16.837879], [96.253643, 16.837702]]],
  };

  /** `/plots/search` က ချက်ချင်း ရ · OSM (Overpass) က gate ပွင့်မှ ရ — spinner လည်နေစဉ် အခြေအနေ */
  const stubSlowOsm = () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const u = String(url);
      if (u.startsWith('/plots/search')) return { ok: true, json: async () => ({ results: [plot26] }) };
      if (u.includes('overpass')) {
        await gate;
        return { ok: true, json: async () => ({ elements: [] }) };
      }
      return { ok: true, json: async () => ([]) };
    }));
    return () => release();
  };

  it('OSM မ ရောက်သေးစဉ် (spinner လည်နေစဉ်) မြေပုံ ဒေတာ ရလဒ် ရွေးလျှင် — spinner ရပ် · OSM ရောက်လာလည်း dropdown ပြန် မ ပွင့်ရ', async () => {
    const map = stubMap();
    const releaseOsm = stubSlowOsm();

    renderBox({ mapRef: { current: map } });
    type('26');
    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBe(1);
    }, { timeout: 4000 });
    // မြေပုံ ဒေတာ ရလဒ် ပေါ်ပြီ · OSM က မ ပြီးသေး → spinner လည်နေဆဲ
    expect(document.querySelector('.map-search-loading')).toBeTruthy();

    fireEvent.click(document.querySelector('.map-search-item'));
    // ရွေးပြီးသည်နှင့် spinner ရပ် · dropdown ပိတ် · အကွက်ဆီ ချဲ့ပြီး
    expect(document.querySelector('.map-search-loading')).toBeNull();
    expect(document.querySelector('.map-search-results')).toBeNull();
    expect(map.flyToBounds).toHaveBeenCalledTimes(1);

    // OSM ရလဒ် နောက်မှ ရောက်လာ — dropdown/spinner ပြန် မ ပေါ်ရ
    releaseOsm();
    await new Promise((r) => setTimeout(r, 150));
    expect(document.querySelector('.map-search-results')).toBeNull();
    expect(document.querySelector('.map-search-loading')).toBeNull();
  });

  it('✕ (ရှင်းမည်) နှိပ်လျှင်လည်း spinner ရပ်ရမည်', async () => {
    const map = stubMap();
    const releaseOsm = stubSlowOsm();

    renderBox({ mapRef: { current: map } });
    type('26');
    await waitFor(() => {
      expect(document.querySelectorAll('.map-search-item').length).toBe(1);
    }, { timeout: 4000 });
    expect(document.querySelector('.map-search-loading')).toBeTruthy();

    fireEvent.click(document.querySelector('.map-search-clear'));
    expect(document.querySelector('.map-search-loading')).toBeNull();
    expect(document.querySelector('.map-search-results')).toBeNull();

    releaseOsm();
    await new Promise((r) => setTimeout(r, 150));
    expect(document.querySelector('.map-search-results')).toBeNull();
  });
});
