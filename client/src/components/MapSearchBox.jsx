import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';

// Google Maps ပုံစံ နေရာရှာဖွေရေး — မြေပုံအပေါ်တွင် ရှာစကားဝင်း + ရလဒ်စာရင်း dropdown
// "မရမ်းကုန်း" စသည့် မြို့နယ်/နေရာ အမည်ကို ရိုက်လျှင် Nominatim (OpenStreetMap — အခမဲ့၊ API key မလို) မှ
// ကိုဩဒိနိတ် ရှာ၍ မြေပုံကို ထိုနေရာဆီ ရွှေ့ပေးသည် (450ms debounce — ရိုက်နေရင်း ရှာသည်)။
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
  const [results, setResults] = useState(null); // null = မရှာရသေးသည် · [] = ရှာမတွေ့
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const boxRef = useRef(null);
  const debRef = useRef(null);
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

  // Overpass mirrors — တစ်ခုခု နှေး/မကျလျှင် နောက်တစ်ခုသို့ ပြောင်းသည် (rate limit/timeout ခံနိုင်)
  const OVERPASS_MIRRORS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ];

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
    // mirror တစ်ခုချင်းစီ — client-side 12s timeout (AbortController) · အကုန် မကျလျှင် error
    let lastErr = null;
    for (const url of OVERPASS_MIRRORS) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `data=${encodeURIComponent(query)}`,
          signal: ctrl.signal,
        });
        clearTimeout(timer);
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
      } catch (e) {
        clearTimeout(timer);
        lastErr = e;
        // abort/error — နောက် mirror သို့ ဆက်စမ်းသည်
      }
    }
    throw lastErr || new Error('Overpass unreachable');
  };

  const runSearch = async (value) => {
    const qq = (value == null ? q : value).trim();
    if (!qq) { setResults(null); setOpen(false); return; }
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
    let isHnQuery = HN_RE.test(toWestern(qq.trim())); // error message အတွက် — house-number ရှာဖွေမှုလား
    try {
      // အိမ်/အကွက်အမှတ် (18 / 18B / ၁၈) — Nominatim (နယ်နိမိတ်/နေရာ) မဟုတ်ဘဲ OSM house number ရှာသည်
      const hn = await searchHouseNumbers(qq);
      if (hn !== null) {
        if (hn.length === 0) setError(t('ဤဧရိယာအတွင်း အိမ်အမှတ် မတွေ့ပါ — ဇုမ်းချဲ့/နီးရာသို့ ရွှေ့ပြီး ထပ်ကြည့်ပါ'));
        setResults(hn);
        setOpen(true);
        return;
      }
      // accept-language=my,en — မြန်မာနာမည်နှင့် ရှာလျှင် မြန်မာလို ရလဒ် ဦးစားပေး
      // polygon_geojson=1 — ရလဒ် (ရပ်ကွက်/မြို့နယ် စသည်) ၏ နယ်နိမိတ် polygon ကို ပါ ယူသည် —
      // ရွေးလျှင် Google Maps ကဲ့သို့ နယ်နိမိတ် မျဉ်းကြောင်း ဆွဲပြရန် (ရလဒ် မရှိလျှင် pin သာ)
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=my,en&polygon_geojson=1&q=${encodeURIComponent(qq)}`
      );
      const j = await res.json();
      setResults(Array.isArray(j) ? j : []);
      setOpen(true);
    } catch {
      setError(isHnQuery ? t('အိမ်အမှတ် ရှာဖွေမှု မအောင်မြင်ပါ — OSM ဆာဗာ နှေးနေသည်၊ ခဏစောင့်ပြီး ထပ်ကြည့်ပါ') : t('ရှာဖွေရန် မအောင်မြင်ပါ — အင်တာနက်ကို စစ်ပါ'));
      setResults([]);
      setOpen(true);
    } finally {
      setLoading(false);
    }
  };

  const onChange = (v) => {
    setQ(v);
    if (debRef.current) clearTimeout(debRef.current);
    if (!v.trim()) { setResults(null); setOpen(false); return; }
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

  // ရလဒ် ရွေးလျှင် — မြေပုံကို ထိုနေရာဆီ ရွှေ့ + brand အရောင် pin ချ။
  // ရလဒ်တွင် နယ်နိမိတ် polygon ပါလျှင် (ဥပမာ ရပ်ကွက်) — pin အစား Google Maps ကဲ့သို့
  // dashed နယ်နိမိတ် မျဉ်းကြောင်း ဆွဲပြီး ထိုနယ်မြေ တစ်ခုလုံး မြင်ရအောင် ချဲ့ပေးသည်။
  // (onPick ပေးထားလျှင် pin/boundary မချဘဲ ပိုင်ရှင် callback ကို ခေါ်သည် — MapDrawer ၏ setLocation ကဲ့သို့)
  const pick = (r) => {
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
        const color = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#0284c7';
        const svg = `<svg viewBox="0 0 24 34" width="24" height="34" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 0.8C7.6 0.8 4 4.3 4 8.7 4 15.4 12 33.6 12 33.6S20 15.4 20 8.7C20 4.3 16.4 0.8 12 0.8z" fill="${color}" stroke="#ffffff" stroke-width="1.8" />
          <circle cx="12" cy="8.6" r="3.1" fill="#ffffff" opacity="0.95" />
          <circle cx="12" cy="8.6" r="1.7" fill="${color}" />
        </svg>`;
        pinRef.current = L.marker([lat, lng], {
          icon: L.divIcon({ className: 'map-search-pin', html: svg, iconSize: [30, 42], iconAnchor: [15, 41] }),
          keyboard: false,
          zIndexOffset: 900,
        }).addTo(map);
      }
    }
    setQ(primaryName || q);
    setOpen(false);
  };

  const clear = () => {
    setQ('');
    setResults(null);
    setOpen(false);
    if (pinRef.current) { try { pinRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } pinRef.current = null; }
    if (boundaryRef.current) { try { boundaryRef.current.remove(); } catch { /* ဖယ်ပြီးသား */ } boundaryRef.current = null; }
    if (onPickBoundary) onPickBoundary(null);
  };
  // ပိုင်ရှင်မှ ရှာဖွေမှု/နယ်နိမိတ်ကို ရှင်းလိုလျှင် ref.clear() ခေါ်နိုင်သည်
  useImperativeHandle(ref, () => ({ clear }));

  const ph = placeholder || t('နေရာရှာရန်… ဥပမာ မရမ်းကုန်း');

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
        />
        {loading && <span className="map-search-loading" aria-hidden="true" />}
        {q && (
          <button type="button" className="map-search-clear" onClick={clear} aria-label={t('ရှင်းမည်')} title={t('ရှင်းမည်')}>
            ✕
          </button>
        )}
      </div>
      {open && (
        <div className="map-search-results">
          {error && <div className="map-search-msg">{error}</div>}
          {!error && results && results.length === 0 && <div className="map-search-msg">{t('ရှာမတွေ့ပါ')}</div>}
          {!error && results && results.length > 0 && results.map((r, i) => {
            const parts = (r.display_name || '').split(',').map((s) => s.trim()).filter(Boolean);
            const main = parts[0] || '';
            const sub = parts.slice(1, 3).join('၊ ');
            return (
              <button key={r.osm_id || `${r.lat}-${r.lon}-${i}`} type="button" className="map-search-item" onClick={() => pick(r)}>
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
