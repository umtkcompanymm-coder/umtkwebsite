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
