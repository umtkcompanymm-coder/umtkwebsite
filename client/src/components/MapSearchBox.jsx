import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';
import { fitMaxZoom, selectColorOf, selectDashArray } from '../lib/plots.js';
import { ringCenter } from '../lib/parcelDraw.js';

/** server (src/lib/plotSearch.js) က ရပ်ကွက် (area) polygon အတွင်း ကျ၍ ထည့်သည့် ကော်လံ အမည် —
 *  အစစ် ကော်လံ မဟုတ်သဖြင့် UI တွင် ဘာသာပြန်၍ ပြသည် (`fieldLabel`) */
const AREA_FIELD = '@area';

// Google Maps ပုံစံ နေရာရှာဖွေရေး — မြေပုံအပေါ်တွင် ရှာစကားဝင်း + ရလဒ်စာရင်း dropdown
// "မရမ်းကုန်း" စသည့် မြို့နယ်/နေရာ အမည်ကို ရိုက်လျှင် Nominatim (OpenStreetMap — အခမဲ့၊ API key မလို) မှ
// ကိုဩဒိနိတ် ရှာ၍ မြေပုံကို ထိုနေရာဆီ ရွှေ့ပေးသည် (450ms debounce — ရိုက်နေရင်း ရှာသည်)။
//
// 🗺 ရလဒ် ၂ မျိုး —
//   ① မြေပုံ ကိုယ်တိုင်၏ ဒေတာ (`/plots/search`) — Admin တင်ထားသည့် QGIS layer ထဲက
//      အကွက် နံပါတ် (Plot_No) · ရပ်ကွက် (Ward) စသည့် property မည်သည့် တန်ဖိုးမဆို။
//      layer ကို မြေပုံပေါ် ဖွင့်မထားလည် ရသည် · ရလဒ်တွင် polygon (ring) များ ပါသဖြင့်
//      ရွေးလျှင် ထို အကွက်(များ)ကို ဘောင်ခတ်၍ ချဲ့ပြသည် (OSM နှင့် မရောနှော — အပေါ်ပိုင်းတွင် သီးခြား ပြသည်)။
//      ဘောင်ခတ်သည့် **ရွေးချယ်မှု အရောင်** ကို QGIS တင်သွင်းသည့် panel တွင် layer အလိုက်
//      ချိန်နိုင်သည် (`style.selectColor` — lib/plots.js ၏ selectColorOf)။
//   ② OSM/Nominatim — နေရာအမည် · လမ်း · အိမ်အမှတ် (အရင် အတိုင်း)။
// mapRef — Leaflet map instance ရှိသော ref (SiteMap / MapPage စသည်မှ ပေးသည်)
// onPick — ပေးလျှင် ကိုယ့် brand pin မချဘဲ ရွေးထားသော နေရာကို callback ပြန်ပေးသည်
//          (MapDrawer — setLocation ဖြင့် ကိုယ်ပိုင် marker ချရန်)
// onPickBoundary — နယ်နိမိတ် (polygon) ရလဒ် ရွေးလျှင် ၎င်း GeoJSON နှင့် အဓိက နာမည် (parts[0]) ကို ·
//                  နယ်နိမိတ်မဟုတ်သော ရလဒ်/ရှင်းလျှင် null ကို ပြန်ပေးသည် — ပိုင်ရှင် (MapPage/SiteMap) မှ
//                  ထိုနယ်မြေအတွင်းရှိ property marker များကိုသာ ပြရန် သုံးနိုင်သည်
// resolve — ရွေးချယ်နိုင်သော ရှေ့ပြေးဖြေရှင်းသူ (text → [lat, lng] | null) —
//           ကိုဩဒိနိတ်/Plus Code ကဲ့သို့ Nominatim မလိုသော input ကို တိုက်ရိုက် ဖြေရှင်းရန်
//           (MapDrawer — ကိုဩဒိနိတ်/Plus Code support ဆက်ထိန်းရန်)
// ref မှ clear() ခေါ်နိုင် (MapPage/SiteMap ၏ ရပ်ကွက် filter chip ✕ နှိပ်လျှင်
// နယ်နိမိတ်မျဉ်း + pin + ရှာစာဝင်း အကုန် ရှင်းရန်)
export default forwardRef(function MapSearchBox({ mapRef, zoom = 15, placeholder, onPick, onPickBoundary, resolve }, ref) {
  const { t } = useLang();
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null); // OSM ရလဒ် — null = မရှာရသေးသည် · [] = ရှာမတွေ့
  const [local, setLocal] = useState([]); // 🗺 မြေပုံ ဒေတာ (QGIS layer) ရလဒ်
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const boxRef = useRef(null);
  const debRef = useRef(null);
  const seqRef = useRef(0); // ရှာဖွေမှု အစဉ် နံပါတ် (ရလဒ် အဟောင်း မလွှမ်းစေရ)
  const pinRef = useRef(null);
  const boundaryRef = useRef(null);

  // dropdown အပြင်ဘက် နှိပ်လျှင် ပိတ်ရန်
  useEffect(() => {
    const onDoc = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('touchstart', onDoc, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('touchstart', onDoc);
    };
  }, []);

  // unmount တွင် pin/boundary ဖယ်
  useEffect(() => () => {
    if (debRef.current) clearTimeout(debRef.current);
    if (pinRef.current) { try { pinRef.current.remove(); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
    if (boundaryRef.current) { try { boundaryRef.current.remove(); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
  }, []);

  // အိမ်/အကွက်အမှတ် ပုံစံ ဟုတ်မဟုတ် — "18" / "18B" / "၁၈" ကဲ့သို့ ဂဏန်း (နောက်ဆက် တစ်လုံး ပါနိုင်)
  const HN_RE = /^\d{1,6}[a-zA-Z]?$/;
  const MY_DIGITS = '၀၁၂၃၄၅၆၇၈၉';
  const toWestern = (s) => s.replace(/[၀-၉]/g, (d) => String(MY_DIGITS.indexOf(d)));

  // Overpass mirrors — **တစ်ပြိုင်နက်** စမ်းသည် (အမြန်ဆုံး အောင်မြင်သည့် တစ်ခုကို ယူ)
  // ⚠️ ဤ host များအားလုံး server ၏ CSP `connect-src` ထဲ **ပါရမည်** —
  //    မပါလျှင် browser က ဖြတ်ပစ်သဖြင့် အိမ်အမှတ်/အကွက်အမှတ် ရှာဖွေမှု production တွင်
  //    အမြဲ မအောင်မြင် (server/test/csp-geocoder.test.js က ကာထားသည်)။
  const OVERPASS_MIRRORS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ];
  /** mirror တစ်ခုချင်းစီ၏ အများဆုံး စောင့်ချိန် — တစ်ခုချင်း အစဉ်လိုက် မစောင့်တော့ပါ (အပြိုင်) */
  const OVERPASS_TIMEOUT_MS = 9000;

  // အိမ်အမှတ် ရှာဖွေမှု — OSM (Overpass) မှ မြင်ကွင်းအနီးရှိ ကိုက်ညီသော addr:housenumber ကို ရှာသည်။
  // ဂဏန်းပုံစံ မဟုတ်လျှင် null ပြန်သည် (Nominatim ဆက်ရှာရန်) · မတွေ့လျှင် [] ပြန်သည်
  const searchHouseNumbers = async (value) => {
    const map = mapRef.current;
    const v = toWestern(value.trim());
    if (!HN_RE.test(v) || !map) return null;
    // မြင်ကွင်း bbox — မြေပုံ အလွန်ကြီးကြည့်နေလျှင် (ဇုမ်းနိမ့်) မြေပုံအလယ် ပတ်လည် ±0.05° (~5km) သာ
    // ရှာသည် (ဆို၊ query ကြီးလွန်း၍ Overpass timeout မဖြစ်စေရန်)
    const b = map.getBounds();
    let south = b.getSouth(), west = b.getWest(), north = b.getNorth(), east = b.getEast();
    if (north - south > 0.3) {
      const c = map.getCenter();
      south = c.lat - 0.05; north = c.lat + 0.05;
      west = c.lng - 0.05; east = c.lng + 0.05;
    }
    const bbox = [south.toFixed(4), west.toFixed(4), north.toFixed(4), east.toFixed(4)].join(',');
    // အတိအကျ ကိုက်ညီမှု (case-insensitive) — "18" ရိုက်လျှင် "18A" မပါ (အတိအကျ သာ)
    const rx = `^${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`;
    const query = `[out:json][timeout:18];(node["addr:housenumber"~"${rx}",i](${bbox});way["addr:housenumber"~"${rx}",i](${bbox}););out tags center 100;`;
    // mirror အားလုံးကို တစ်ပြိုင်နက် တောင်းသည် — ပထမဆုံး အောင်မြင်သည့် အဖြေကို ယူသည်
    // (အရင်က တစ်ခုချင်း ၈ စက္ကန့် စောင့်သဖြင့် mirror များ နှေးလျှင် ၂၄ စက္ကန့်အထိ ကြာ +
    //  CSP ကြောင့် fallback များ ပိတ်ထားခံရလျှင် "ရလဒ် မပေါ်" ဖြစ်ခဲ့သည်)
    const ask = async (url) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), OVERPASS_TIMEOUT_MS);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        const data = await res.json();
        return (data.elements || [])
          .map((e) => {
            const lat = e.lat ?? (e.center && e.center.lat);
            const lon = e.lon ?? (e.center && e.center.lon);
            const tags = e.tags || {};
            const hn = String(tags['addr:housenumber'] || '');
            const street = tags['addr:street'] || '';
            const city = tags['addr:city'] || tags['addr:town'] || '';
            return {
              kind: 'hn',
              lat: String(lat), lon: String(lon),
              hn, street, city,
              display_name: [hn, street, city].filter(Boolean).join('၊ '),
            };
          })
          .filter((x) => x.lat != null && x.lon != null && x.hn);
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      // အလွတ် စာရင်း [] လည် တရားဝင် အဖြေ (ထိုဧရိယာတွင် အိမ်အမှတ် မတွေ့) — ပထမ ပြီးသည့်က အောင်သည်
      return await Promise.any(OVERPASS_MIRRORS.map(ask));
    } catch {
      throw new Error('Overpass unreachable');
    }
  };

  /**
   * 🗺 မြေပုံ ကိုယ်တိုင်၏ ဒေတာ ရှာဖွေမှု — Admin တင်ထားသည့် QGIS layer (အကွက် · ရပ်ကွက်) ထဲက
   * property မည်သည့် တန်ဖိုးမဆို (`Plot_No` / `Ward` …) ကို server မှ ရှာသည်။
   * layer ကို မြေပုံပေါ် ဖွင့်မထားလည် ရသည် · ကျလျှင်/မရလျှင် [] (OSM ရလဒ် ဆက်ပြရန်)။
   * (server bundle မရှိ — dev အဟောင်း — လည်း 404 → [] ဖြစ်သဖြင့် app မကျ)
   */
  const searchQGisData = async (value) => {
    const res = await fetch(`/plots/search?q=${encodeURIComponent(value)}&limit=8`, {
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    return Array.isArray(data && data.results) ? data.results : [];
  };

  /**
   * OSM ရှာဖွေမှု (အိမ်အမှတ် → Overpass · ကျန် → Nominatim) — state မထိ။
   * @returns {Promise<{list:Array, hn:boolean}|null>} null = ကျ/မရ (caller က သတိပေး)
   */
  const searchRemote = async (qq) => {
    // အိမ်/အကွက်အမှတ် (18 / 18B / ၁၈) — Nominatim (နယ်နိမိတ်/နေရာ) မဟုတ်ဘဲ OSM house number ရှာသည်
    const hn = await searchHouseNumbers(qq);
    if (hn !== null) return { list: hn, hn: true };
    // accept-language=my,en — မြန်မာနာမည်နှင့် ရှာလျှင် မြန်မာလို ရလဒ် ဦးစားပေး
    // polygon_geojson=1 — ရလဒ် (ရပ်ကွက်/မြို့နယ် စသည်) ၏ နယ်နိမိတ် polygon ကို ပါ ယူသည် —
    // ရွေးလျှင် Google Maps ကဲ့သို့ နယ်နိမိတ် မျဉ်းကြောင်း ဆွဲပြရန် (ရလဒ် မရှိလျှင် pin သာ)
    // Nominatim — 12s timeout (မရလျှင် ချက်ချင်း အတိအကျ သတိပေး — spinner အဆုံးမရှိ လည်နေခြင်း မဖြစ်စေရ)
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    let j;
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=my,en&polygon_geojson=1&q=${encodeURIComponent(qq)}`,
        { signal: ctrl.signal }
      );
      if (!res.ok) throw new Error(`Nominatim ${res.status}`);
      j = await res.json();
    } finally {
      clearTimeout(timer);
    }
    return { list: Array.isArray(j) ? j : [], hn: false };
  };

  const runSearch = async (value) => {
    const qq = (value == null ? q : value).trim();
    if (!qq) { setResults(null); setLocal([]); setOpen(false); return; }
    // ကိုဩဒိနိတ်/Plus Code ကဲ့သို့ Nominatim မလိုသော input — resolve ဖြင့် တိုက်ရိုက် ဖြေရှင်း
    if (resolve) {
      const c = resolve(qq);
      if (c) {
        pick({ lat: String(c[0]), lon: String(c[1]), display_name: qq });
        return;
      }
    }
    setLoading(true);
    setError('');
    const isHnQuery = HN_RE.test(toWestern(qq.trim())); // error message အတွက် — house-number ရှာဖွေမှုလား
    const seq = ++seqRef.current; // ⚡ အမြန် ရိုက်နေစဉ် ရလဒ် အဟောင်း မလွှမ်းစေရ
    // နှစ်ခု **တစ်ပြိုင်နက်** — မြေပုံ ဒေတာ (အကွက်/ရပ်ကွက်) နှင့် OSM (နေရာ/လိပ်စာ)
    // (အစဉ်လိုက် ဆိုလျှင် မြေပုံ ဒေတာ ရလဒ်သည် OSM ၏ ၁၂ စက္ကန့် timeout ကို စောင့်ရမည်)
    // ⚡ မြေပုံ ဒေတာ (local) သည် server မှ ချက်ချင်း ရသဖြင့် သူ့အလိုလို ပေါ်စေသည် —
    //    OSM (မြန်လျှင် ၉–၁၂ စက္ကန့်) ကို စောင့်နေစရာ မလိုပါ
    const localPromise = searchQGisData(qq)
      .catch(() => [])
      .then((hits) => {
        if (seqRef.current === seq) { setLocal(hits); setOpen(true); }
        return hits;
      });
    const remote = await searchRemote(qq).catch(() => null);
    if (seqRef.current !== seq) return; // ဤ ရလဒ် ခေတ်မမီတော့ — ချန်
    const localHits = await localPromise;
    setLocal(localHits);
    setResults(remote ? remote.list : []);
    // သတိပေးချက် — မြေပုံ ဒေတာ ရလဒ် ရှိလျှင် OSM မတွေ့သည့် စာသား မလို (အကွက်ကို ပြီးပြီ)
    if (!localHits.length) {
      if (!remote) {
        setError(isHnQuery ? t('အိမ်အမှတ် ရှာဖွေမှု မအောင်မြင်ပါ — OSM ဆာဗာ နှေးနေသည်၊ ခဏစောင့်ပြီး ထပ်ကြည့်ပါ') : t('ရှာဖွေရန် မအောင်မြင်ပါ — အင်တာနက်ကို စစ်ပါ'));
      } else if (remote.hn && remote.list.length === 0) {
        setError(t('ဤဧရိယာအတွင်း အိမ်အမှတ် မတွေ့ပါ — ဇုမ်းချဲ့/နီးရာသို့ ရွှေ့ပြီး ထပ်ကြည့်ပါ'));
      }
    }
    setOpen(true);
    setLoading(false);
  };

  const onChange = (v) => {
    setQ(v);
    if (debRef.current) clearTimeout(debRef.current);
    if (!v.trim()) { setResults(null); setLocal([]); setOpen(false); return; }
    setOpen(true);
    debRef.current = setTimeout(() => runSearch(v), 450);
  };

  const onKey = (e) => {
    if (e.key === 'Enter') {
      if (debRef.current) clearTimeout(debRef.current);
      runSearch();
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  // GeoJSON (Polygon/MultiPolygon) → နယ်နိမိတ် မျဉ်းကြောင်း ဆွဲပြရန်
  // (Nominatim ၏ polygon_geojson — ရပ်ကွက်/မြို့နယ် ကဲ့သို့ admin နယ်မြေများတွင် ပါလာသည်)
  const hasUsableBoundary = (gj) => !!gj && (gj.type === 'Polygon' || gj.type === 'MultiPolygon');

  // GeoJSON → [lat, lng] rings (Leaflet L.polygon အတွက်) — polygon တစ်ခုချင်းစီကို
  // သီးခြား ဆွဲသည် (MultiPolygon — တစ်ပိုင်းချင်း လိုင်း မပြတ်စေရန်)
  const gjToLatLngs = (gj) => {
    const polys = gj.type === 'Polygon' ? [gj.coordinates] : gj.coordinates;
    return polys.map((rings) => rings.map((ring) => ring.map(([lng, lat]) => [lat, lng])));
  };

  // နယ်နိမိတ် အလွန်ကြီးသော ရလဒ် (နိုင်ငံ/ပြည်နယ် ကြီးများ) — ဆွဲရန် မသင့် · ထိုအခါ pin သာ
  const boundarySizeOk = (gj) => {
    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    const polys = gj.type === 'Polygon' ? [gj.coordinates] : gj.coordinates;
    for (const rings of polys) {
      for (const ring of rings) {
        for (const [lng, lat] of ring) {
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
        }
      }
    }
    // ~4° (~440km) အတွင်းသာ ဆွဲသည် — ရပ်ကွက်/မြို့နယ်/မြို့ အရွယ်
    return maxLat - minLat <= 4 && maxLng - minLng <= 4;
  };

  /** 🔍 ရှာဖွေမှု ရလဒ် pin (brand အရောင်) — နေရာ/လိပ်စာ ရလဒ်နှင့် 🗺 အကွက် ရလဒ် နှစ်မျိုးလုံး သုံးသည် */
  const searchPinIcon = () => {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#107c2a';
    const svg = `<svg viewBox="0 0 24 34" width="24" height="34" xmlns="http://www.w3.org/2000/svg">
      <path d="M12 0.8C7.6 0.8 4 4.3 4 8.7 4 15.4 12 33.6 12 33.6S20 15.4 20 8.7C20 4.3 16.4 0.8 12 0.8z" fill="${color}" stroke="#ffffff" stroke-width="1.8" />
      <circle cx="12" cy="8.6" r="3.1" fill="#ffffff" opacity="0.95" />
      <circle cx="12" cy="8.6" r="1.7" fill="${color}" />
    </svg>`;
    return L.divIcon({ className: 'map-search-pin', html: svg, iconSize: [30, 42], iconAnchor: [15, 41] });
  };

  /** 🧭 "လမ်းကြောင်းပြ" link (popup ထဲ) — destination = lat,lng
   *  ⚠️ စာသား အတိုသာ (၂၀၂၆-၁၀-၀၈ တောင်းဆိုချက် — “စာအရမ်းရှည်တယ် · လမ်းကြောင်းပြ လောက်ဆိုရပြီ”) —
   *  popup အနံ (230px) အတွင်း ခလုတ် ကျဉ်းကျဉ်း ဝင်ရန် */
  const getDirectionLink = (lat, lng) =>
    `<a class="mm-nav" href="https://www.google.com/maps/dir/?api=1&destination=${Number(lat)},${Number(lng)}" target="_blank" rel="noreferrer">🧭 ${t('လမ်းကြောင်းပြ')}</a>`;

  // ရလဒ် ရွေးလျှင် (OSM နေရာ/လိပ်စာ) — မြေပုံကို ထိုနေရာဆီ ရွှေ့ + brand အရောင် pin ချ။
  // ရလဒ်တွင် နယ်နိမိတ် polygon ပါလျှင် (ဥပမာ ရပ်ကွက်) — pin အစား Google Maps ကဲ့သို့
  // dashed နယ်နိမိတ် မျဉ်းကြောင်း ဆွဲပြီး ထိုနယ်မြေ တစ်ခုလုံး မြင်ရအောင် ချဲ့ပေးသည်။
  // (onPick ပေးထားလျှင် pin/boundary မချဘဲ ပိုင်ရှင် callback ကို ခေါ်သည် — MapDrawer ၏ setLocation ကဲ့သို့)
  /**
   * ⚡ လည်နေဆဲ ရှာဖွေမှုကို **အလကား** ဖြစ်စေ + spinner ရပ်။ ရလဒ် ရွေးလျှင် / ရှင်းလျှင် ခေါ်ရမည် —
   * မဟုတ်လျှင် ထို ရှာဖွေမှု ပြီးချိန် `setOpen(true)` / `setLocal()` က dropdown ကို ပြန်ဖွင့်ပြီး
   * spinner လည်နေသည် (ပြဿနာ ၂၀၂၆-၁၁-၁၆ — “Loading မရပ်ခင် အောက်က ဟာကို ရွေးပြီးသွားရင်လဲ … ပြန်ပြနေတယ်”)။
   * (`runSearch` က ရလဒ် များ မရေးမီ `seqRef.current === seq` ကို စစ်သဖြင့် ဟောင်း ရလဒ် မ လွှမ်းပါ)
   */
  const cancelPendingSearch = () => {
    seqRef.current += 1;
    setLoading(false);
  };

  const pick = (r) => {
    cancelPendingSearch();
    const map = mapRef.current;
    const lat = parseFloat(r.lat);
    const lng = parseFloat(r.lon);
    // အိမ်/အကွက်အမှတ် ရလဒ် — နယ်နိမိတ် မဟုတ်ဘဲ ထို house number ဆီ တိုက်ရိုက် ရောက်သည်
    // (highlight pin ချ + zoom 18 · onPick ရှိလျှင် ပိုင်ရှင်ကို ကိုဩဒိနိတ် ပို့သည် — MapDrawer ကဲ့သို့)
    if (r.kind === 'hn') {
      if (pinRef.current) { try { pinRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } pinRef.current = null; }
      if (boundaryRef.current) { try { boundaryRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } boundaryRef.current = null; }
      if (onPick) {
        onPick({ lat, lng });
      } else if (map) {
        map.flyTo([lat, lng], Math.max(map.getZoom(), 18));
        // အနီရောင် highlight pin — ရွေးထားသော အိမ်အမှတ် အတိအကျ (နယ်နိမိတ် အနီရောင်နှင့် တွဲဖတ်ရ)
        const svg = `<svg viewBox="0 0 24 34" width="26" height="36" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 0.8C7.6 0.8 4 4.3 4 8.7 4 15.4 12 33.6 12 33.6S20 15.4 20 8.7C20 4.3 16.4 0.8 12 0.8z" fill="#ea4335" stroke="#ffffff" stroke-width="1.8" />
          <circle cx="12" cy="8.6" r="3.1" fill="#ffffff" opacity="0.95" />
          <circle cx="12" cy="8.6" r="1.7" fill="#ea4335" />
        </svg>`;
        pinRef.current = L.marker([lat, lng], {
          icon: L.divIcon({ className: 'map-search-pin', html: svg, iconSize: [26, 36], iconAnchor: [13, 35] }),
          keyboard: false,
          zIndexOffset: 950,
        }).addTo(map);
        pinRef.current.bindPopup(
          `<div class="map-marker-popup"><div class="mm-body"><div class="mm-title">${r.hn || ''}</div><div class="mm-sub">${[r.street, r.city].filter(Boolean).join('၊ ') || ''}</div></div></div>`,
          { className: 'map-marker-popup-wrap' }
        );
        pinRef.current.openPopup();
      }
      setQ([r.hn, r.street].filter(Boolean).join(' — ') || q);
      setOpen(false);
      return;
    }
    // 🗺 မြေပုံ ကိုယ်တိုင်၏ ဒေတာ (QGIS အကွက် · ရပ်ကွက်) — ထို အကွက်(များ)ကို
    // dashed ဘောင်ခတ် (ရွေးချယ်မှု အရောင် = layer ၏ `style.selectColor`) ၍
    // ၎င်းတို့ အားလုံး မြင်ရသည့် zoom သို့ ချဲ့သည်။
    // ⚠️ fit zoom ကို `maxZoom` အကြမ်းဖျင်း မယုံရ — QGIS ဒေတာတွင် `maxZoom: 0` ပါလာနိုင်သဖြင့်
    // ထို တန်ဖိုးကို တိုက်ရိုက် ပေးလျှင် မြေပုံ တစ်ကမ္ဘာလုံး ချုံ့သွားမည် (ပြဿနာ 2026-10-06) —
    // `fitMaxZoom` (lib/plots.js) က အကွက်/ရပ်ကွက် အလိုက် လုံခြုံသည့် အတိုင်း ဆုံးဖြတ်သည်
    if (r.kind === 'plot') {
      if (pinRef.current) { try { pinRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } pinRef.current = null; }
      if (boundaryRef.current) { try { boundaryRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } boundaryRef.current = null; }
      const map = mapRef.current;
      const rings = Array.isArray(r.rings) ? r.rings : [];
      // 🎯 fitBounds ၏ အများဆုံး zoom — QGIS ဒေတာ၏ `maxZoom` ကို မယုံ (0 ဖြစ်နိုင်သဖြင့်
      // မြေပုံ တစ်ကမ္ဘာလုံး ချုံ့သွားသည့် ပြဿနာ 2026-10-06) — lib/plots.js ၏ fitMaxZoom က ဆုံးဖြတ်သည်
      const cap = fitMaxZoom(r);
      // 🎨 ရွေးချယ်မှု အရောင် — QGIS တင်သွင်းသည့် panel မှ ချိန်ထားသည့် `selectColor` ·
      // မရှိလျှင် ပုံသေ အနီ (SELECT_COLOR_DEFAULT)
      const sel = selectColorOf(r);
      // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type) — Admin ချိန်ထားသည့် `selectStyle`
      // (မရှိလျှင် `6 4` dashed — ယခင် အသွင်အပြင် အတိုင်း) · solid လျှင် null
      const selDash = selectDashArray(r);
      // 🧭 Get Direction — ရှာတွေ့သည့် အကွက်၏ အလယ် (pin + popup ချမည့် နေရာ · ၂၀၂၆-၁၀-၀၈)
      let focusCenter = null;
      if (map) {
        if (rings.length) {
          // 🔍 တူညီသည့် နံပါတ် အကွက် များစွာ (ဥပမာ NorthDagon မှာ "110" ၃ ကွက်) —
          // **အားလုံး union fit** လုပ်လျှင် မြင်ကွင်း ကျယ်လွန်း၍ အကွက် သေးငယ်စွာ မြင်ရသည်
          // (ပြဿနာ 2026-10-07 — "ရှာရင် zoom-out အဝေးကြီး မြင်ကွင်း ပြနေတာ")။
          // မြေပုံ **လက်ရှိ ဗဟိုအနီးဆုံး** ring ကိုသာ fit လုပ်ပြီး ကျန် match များကိုလည်း
          // dashed ဘောင်အဖြစ် ဆက်ပြထားသည် — အသုံးပြုသူ အနီးဆုံး အကွက် ကြီးကြီး မြင်ရမည်။
          let focusRings = rings;
          if (rings.length > 1) {
            const c = map.getCenter();
            // အဝေးတွက် — lat/lng ကွာခြားမှု တိုက်ရိုက် ပေါင်း (lat ~111km/° · lng ~107km/° ·
            // ဒီ ဒေသတွင်) — map.distance() ထက် ပိုမြန်ပြီး stub map များတွင်လည်း အလုပ်လုပ်သည်
            const ringDist = (ring) => {
              const cc = ringCenter(ring);
              return cc ? Math.abs(cc[0] - c.lat) + 0.95 * Math.abs(cc[1] - c.lng) : Infinity;
            };
            let best = null, bestD = Infinity;
            for (const ring of rings) {
              const d = ringDist(ring);
              if (d < bestD) { bestD = d; best = ring; }
            }
            if (best && bestD < 0.03) focusRings = [best]; // ~3km အတွင်းဆုံး — ဝေးလွန်းလျှင် union fit (ဆက်တောင်းဆိုချက် 2026-10-06)
          }
          const group = L.featureGroup().addTo(map);
          for (const ring of rings) {
            // GeoJSON [lng,lat] → Leaflet [lat,lng]
            L.polygon(ring.map(([lng, lat]) => [lat, lng]), {
              color: sel,
              weight: 3,
              dashArray: selDash,
              fillColor: sel,
              fillOpacity: 0.22,
              interactive: false,
              className: 'map-search-boundary',
            }).addTo(group);
          }
          boundaryRef.current = group;
          if (focusRings.length < rings.length) {
            // focus ring သာ fit — ကျန် dashed ဘောင်များ မြင်ကွင်းအပြင် ရှိနေနိုင် (ဆက်ပြထားသည်)
            const fg = L.featureGroup(focusRings.map((ring) => L.polygon(ring.map(([lng, lat]) => [lat, lng]))));
            const fb = fg.getBounds();
            if (fb.isValid()) map.flyToBounds(fb, { padding: [70, 70], maxZoom: cap });
          } else {
            const b = group.getBounds();
            if (b.isValid()) map.flyToBounds(b, { padding: [70, 70], maxZoom: cap });
          }
          // 🧭 pin အတွက် — fit လုပ်ခဲ့သည့် focus ring ၏ အလယ်
          focusCenter = ringCenter(focusRings[0]);
        } else if (r.center) {
          // ring မပါသော ရလဒ် (အဆင့်နိမ့် ဒေတာ) — ဗဟိုသို့ သာ · လက်ရှိ zoom ပိုနက်နေလျှင် မချုံ့ပါ
          map.flyTo([r.center.lat, r.center.lng], Math.max(map.getZoom(), cap));
          focusCenter = [r.center.lat, r.center.lng];
        }
      }
      // 🧭 Get Direction (၂၀၂၆-၁၀-၀၈ တောင်းဆိုချက် — “အကွက်ရှာရင်လဲ Get Direction ပေါ်စေချင်တယ်”) —
      // ရှာတွေ့သည့် အကွက်၏ အလယ်တွင် pin ချ၍ popup ထဲ Google Maps လမ်းကြောင်းပြ link ကို
      // ချက်ချင်း ဖွင့်ပြသည် (ဖျောက်ရန် — ရှာစာဝင်း clear / ရလဒ် အသစ် ရွေး)
      if (map && focusCenter && Array.isArray(focusCenter)) {
        try {
          pinRef.current = L.marker([focusCenter[0], focusCenter[1]], {
            icon: searchPinIcon(),
            keyboard: false,
            zIndexOffset: 900,
          }).addTo(map);
          pinRef.current.bindPopup(
            `<div class="map-marker-popup"><div class="mm-body"><div class="mm-title">${r.value || t('အကွက်')}</div></div>${getDirectionLink(focusCenter[0], focusCenter[1])}</div>`,
            { className: 'map-marker-popup-wrap' }
          );
          pinRef.current.openPopup();
        } catch { /* မြေပုံ stub/ပုံစံ မမှန် — pin မချနိုင် (ရှာဖွေမှု မကျစေရ) */ }
      }
      setQ(r.value);
      setOpen(false);
      return;
    }
    const gj = r.geojson;
    // ရွေးထားသော နယ်မြေ၏ အဓိက နာမည် (ဥပမာ "ဗဟန်း") — ပိုင်ရှင်မှ နယ်နိမိတ်အတွင်း အတိအကျ
    // မကျသော်လည်း မြို့နယ်/ရပ်ကွက် နာမည် ကိုက်ညီသော marker များကိုပါ ပြနိုင်ရန် အတူ ပို့သည်
    const parts = (r.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
    const primaryName = parts[0] || null;
    if (pinRef.current) { try { pinRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } pinRef.current = null; }
    if (boundaryRef.current) { try { boundaryRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } boundaryRef.current = null; }
    if (map && gj && hasUsableBoundary(gj) && boundarySizeOk(gj)) {
      // နယ်နိမိတ် မျဉ်းကြောင်း — dashed red (Google Maps ၏ ရွေးထားသော နယ်မြေ ပုံစံ) ·
      // fill ဖျော့ဖျော့ — အောက်က မြေပုံ/လမ်းများ မကွယ်စေရန် · interactive မလို
      const polys = gjToLatLngs(gj);
      // getBounds() ရရန် featureGroup သုံးသည် (layerGroup တွင် getBounds မရှိ)
      const group = L.featureGroup().addTo(map);
      for (const rings of polys) {
        L.polygon(rings, {
          color: '#ea4335',
          weight: 2.5,
          dashArray: '6 4',
          fillColor: '#ea4335',
          fillOpacity: 0.06,
          interactive: false,
          className: 'map-search-boundary',
        }).addTo(group);
      }
      boundaryRef.current = group;
      // နယ်မြေ တစ်ခုလုံး မြင်ရအောင် — ဧရိယာ အရမ်းကြီးလျှင် အလွန်ဝေးမချဲ့ရန် maxZoom
      if (map) {
        const b = group.getBounds();
        map.flyToBounds(b.isValid() ? b : L.latLngBounds([[lat, lng], [lat, lng]]), { padding: [50, 50], maxZoom: 16 });
      }
      // နယ်နိမိတ်ရွေးပြီ — ပိုင်ရှင်မှ ထိုနယ်မြေအတွင်း marker များသာ ပြရန် GeoJSON (+ နာမည်) ပို့သည်
      if (onPickBoundary) onPickBoundary(gj, primaryName);
    } else {
      if (map) map.flyTo([lat, lng], Math.max(map.getZoom(), zoom));
      // နယ်နိမိတ်မဟုတ်သော ရလဒ် (နေရာ/လိပ်စာ) — marker filter ကို ပြန်ရှင်း
      if (onPickBoundary) onPickBoundary(null);
      if (onPick) {
        onPick({ lat, lng });
      } else if (map) {
        pinRef.current = L.marker([lat, lng], {
          icon: searchPinIcon(),
          keyboard: false,
          zIndexOffset: 900,
        }).addTo(map);
      }
    }
    setQ(primaryName || q);
    setOpen(false);
  };

  const clear = () => {
    cancelPendingSearch();
    setQ('');
    setResults(null);
    setLocal([]);
    setOpen(false);
    if (pinRef.current) { try { pinRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } pinRef.current = null; }
    if (boundaryRef.current) { try { boundaryRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } boundaryRef.current = null; }
    if (onPickBoundary) onPickBoundary(null);
  };
  // ပိုင်ရှင်မှ ရှာဖွေမှု/နယ်နိမိတ်ကို ရှင်းလိုလျှင် ref.clear() ခေါ်နိုင်သည်
  useImperativeHandle(ref, () => ({ clear }));

  const ph = placeholder || t('နေရာရှာရန်… ဥပမာ မရမ်းကုန်း');

  /** server (plotSearch.js) က ရပ်ကွက် (area polygon) အတွင်း ကျ၍ ထည့်သည့် ကော်လံ အမည် —
   *  အစစ် ကော်လံ မဟုတ်သဖြင့် UI တွင် ဘာသာပြန်၍ ပြသည် */
  const fieldLabel = (f) => (f === AREA_FIELD ? t('ရပ်ကွက်') : f);

  /**
   * 🏘 ရလဒ် တစ်ခု အတွင်း — **ရပ်ကွက် အလိုက်** အကွက် များ (rings + ringWards တွဲနေသည် ·
   * server က point-in-polygon ဖြင့် ချိတ်ထားသည်)။
   *
   * ဘာကြောင့် လိုသလဲ — အကွက် နံပါတ် တူညီသည့် အကွက် များစွာ ရပ်ကွက် မတူ ရှိနိုင်သည်
   * ("103" က 16A · 16B · 16 Ward သုံးခုလုံးတွင် ရှိသည်) — ဤ chip များက လိုချင်သည့်
   * ရပ်ကွက် ထဲက အကွက်ကို တိုက်ရိုက် ချဲ့ပြသည်။
   * @param {object} r ရှာဖွေမှု ရလဒ်
   * @returns {Array<{name:string, rings:Array}>}
   */
  const wardGroupsOf = (r) => {
    const wards = Array.isArray(r.ringWards) ? r.ringWards : [];
    if (!Array.isArray(r.rings) || !wards.length) return [];
    const byWard = new Map();
    r.rings.forEach((ring, i) => {
      const w = wards[i];
      if (!w) return;
      const g = byWard.get(w) || { name: w, rings: [] };
      g.rings.push(ring);
      byWard.set(w, g);
    });
    return [...byWard.values()];
  };

  return (
    <div className="map-search" ref={boxRef}>
      <div className="map-search-input-wrap">
        <svg className="map-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M21 21l-4.35-4.35" />
        </svg>
        <input
          type="search"
          className="map-search-input"
          value={q}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKey}
          placeholder={ph}
          aria-label={t('နေရာရှာရန်')}
          role="combobox"
          aria-expanded={open}
          aria-controls="map-search-results-list"
          aria-autocomplete="list"
        />
        {loading && <span className="map-search-loading" aria-hidden="true" />}
        {q && (
          <button type="button" className="map-search-clear" onClick={clear} aria-label={t('ရှင်းမည်')} title={t('ရှင်းမည်')}>
            ✕
          </button>
        )}
      </div>
      {open && (
        // ♿ WCAG 4.1.3 — ရလဒ် အရေအတွက်/error ကို screen reader က ကြေညာပေးရန် (ရလဒ်မရှိ/error/ရလဒ်ရှိ)
        <div className="map-search-results" id="map-search-results-list" role="listbox" aria-live="polite">
          {/* ရှာနေစဉ် — စာသား ပြသည် (spinner တစ်ခုတည်း ဖြစ်လျှင် "မလုပ်တော့ဘူးလား" ထင်ရသည်) */}
          {!error && loading && !results && !local.length && <div className="map-search-msg">{t('ရှာနေသည်…')}</div>}
          {error && <div className="map-search-msg">{error}</div>}
          {!error && !loading && results && results.length === 0 && !local.length && <div className="map-search-msg">{t('ရှာမတွေ့ပါ')}</div>}
          {/* 🗺 မြေပုံ ကိုယ်တိုင်၏ ဒေတာ (QGIS layer) — OSM ရလဒ် အပေါ်တွင် သီးခြား စု */}
          {/* ခေါင်းစီး — ရပ်ကွက် + အကွက်နံပါတ် တွဲ၍ ရှာနိုင်ကြောင်း ကြိုပြ ("16B 103" · "16,103" · "16 103"
              ငါးမျိုးလုံး တူညီစွာ အလုပ်လုပ်သည် — ကော်မာ/မြန်မာကော်မာ/`/`/`-`/space ရော ရ) */}
          {local.length > 0 && <div className="map-search-head">{t('မြေပုံ ဒေတာ (အကွက် · ရပ်ကွက်) — 16B 103 · 16,103 · 16 103 · 16/103 · 16-103 ကဲ့သို့ တွဲရှာနိုင်')}</div>}
          {local.map((r, i) => {
            // 🏘 ရပ်ကွက် မတူ ၂ ခု အထက် ပါသည့် ရလဒ် ("103" ကဲ့သို့) — ရပ်ကွက် အလိုက်
            // chip များ ထည့်၍ တိုက်ရိုက် ရွေးနိုင်စေရ (၂၀၂၆-၁၀-၀၇)
            const wardGroups = wardGroupsOf(r);
            return (
              <div key={`q-${r.setId}-${r.field}-${r.value}-${i}`} className="map-search-item-wrap">
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  className="map-search-item"
                  onClick={() => pick(r)}
                >
                  <span className="msi-pin" aria-hidden="true">🗺</span>
                  <span className="msi-text">
                    <span className="msi-main">{r.value}</span>
                    <span className="msi-sub">
                      {[
                        fieldLabel(r.field),
                        r.setLabel,
                        r.count > 1 ? `${r.count} ${t('အကွက်')}` : null,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
                {wardGroups.length > 1 && (
                  <div className="map-search-wards">
                    {wardGroups.map((w) => (
                      <button
                        key={w.name}
                        type="button"
                        role="option"
                        aria-selected="false"
                        className="map-search-ward"
                        // ထို ရပ်ကွက် ၏ ring များသာ ပေး — `pick` က fit အလုပ် ဆက် လုပ်သည်
                        onClick={() => pick({ ...r, rings: w.rings })}
                        title={t('ဤ ရပ်ကွက် ထဲက အကွက်သာ ချဲ့ပြရန်')}
                      >
                        <span className="msw-dot" aria-hidden="true" />
                        {w.name}
                        {w.rings.length > 1 && <span className="msw-count">{w.rings.length}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {local.length > 0 && results && results.length > 0 && <div className="map-search-head">{t('နေရာ · လိပ်စာ')}</div>}
          {!error && results && results.length > 0 && results.map((r, i) => {
            const parts = (r.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
            const main = parts[0] || '';
            const sub = parts.slice(1, 3).join('၊ ');
            return (
              <button key={r.osm_id || `${r.lat}-${r.lon}-${i}`} type="button" role="option" aria-selected="false" className="map-search-item" onClick={() => pick(r)}>
                <span className="msi-pin" aria-hidden="true">{r.kind === 'hn' ? '🏠' : '📍'}</span>
                <span className="msi-text">
                  <span className="msi-main">{main}</span>
                  {sub && <span className="msi-sub">{sub}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});

// နယ်နိမိတ် polygon ထဲ မှတ်တစ်ခု ရှိမရှိ — ray casting (Point-in-Polygon)
// GeoJSON Polygon/MultiPolygon (Nominatim ၏ geojson — [lng, lat] order) နှင့် [lat, lng] မှတ်
// ရပ်ကွက်/မြို့နယ် ရွေးပြီးနောက် ထိုနယ်မြေအတွင်း marker များကိုသာ ပြရန် သုံးသည်
export function pointInGeoJSON(lat, lng, gj) {
  if (!gj) return false;
  const polys = gj.type === 'Polygon' ? [gj.coordinates] : gj.type === 'MultiPolygon' ? gj.coordinates : [];
  for (const rings of polys) {
    if (rings.length && rings[0].length >= 3 && pointInRing(lat, lng, rings[0])) return true;
  }
  return false;
}

// GeoJSON (Polygon/MultiPolygon) → lat/lng bounds — နယ်နိမိတ်နှင့် အတွင်းရှိ marker များ
// အကုန် မြင်ရအောင် fitBounds အတွက် သုံးသည် (Nominatim geojson — [lng, lat] order)
export function geoJSONBounds(gj) {
  if (!gj) return null;
  const polys = gj.type === 'Polygon' ? [gj.coordinates] : gj.type === 'MultiPolygon' ? gj.coordinates : [];
  let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
  for (const rings of polys) {
    for (const ring of rings) {
      for (const [lng, lat] of ring) {
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      }
    }
  }
  if (minLat > maxLat) return null;
  return { minLat, maxLat, minLng, maxLng };
}

function pointInRing(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [lngI, latI] = ring[i];
    const [lngJ, latJ] = ring[j];
    if (latI > lat !== latJ > lat && lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI) inside = !inside;
  }
  return inside;
}
