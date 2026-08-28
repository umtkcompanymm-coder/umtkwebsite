import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';

// အိမ်/အကွက်အမှတ် (addr:housenumber) layer — OpenStreetMap (Overpass) မှ
// မြင်ကွင်းထဲ မြေပုံဆွဲထားသည့် အကွက်အမှတ်အားလုံးကို ရှာစရာမလိုဘဲ ပြသည်
// (ဥပမာ "(၇၇) ရပ်ကွက်" ထဲက "အိမ်အမှတ် ၁၈" ကဲ့သို့) · ခလုတ်နှိပ်၍ ဖွင့်/ပိတ်နိုင်သည်
// .map-box (position: relative) အတွင်းတွင် ထည့်သုံးပါ — mapRef လိုအပ်သည်
export default function HouseNumberLayer({ mapRef }) {
  const { t } = useLang();
  const [on, setOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState('');
  const layerRef = useRef(null);
  const timerRef = useRef(null);
  const cacheRef = useRef(new Map());
  const onRef = useRef(false);
  useEffect(() => { onRef.current = on; }, [on]);

  const toggle = () => {
    const map = mapRef.current;
    if (!map) return;
    if (on) {
      if (layerRef.current) { map.removeLayer(layerRef.current); layerRef.current = null; }
      setOn(false);
      setInfo('');
    } else {
      setOn(true);
      refresh(map);
    }
  };

  // မြေပုံ ရွှေ့/ချုံ့ချဲ့တိုင်း ပြန်ရယူရန် (debounce — Overpass rate limit ရှောင်ရန်)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onMove = () => {
      if (!onRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => refresh(map), 600);
    };
    map.on('moveend zoomend', onMove);
    return () => {
      map.off('moveend zoomend', onMove);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapRef, on]);

  async function refresh(map) {
    if (!map) return;
    const b = map.getBounds();
    // bbox key — 3 ဒသမ (နီးစပ်သော ရွှေ့မှုများအတွက် cache ပြန်သုံး)
    const key = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map((x) => x.toFixed(3)).join(',');
    setLoading(true);
    try {
      const cached = cacheRef.current.get(key);
      if (cached) {
        render(map, cached);
        return;
      }
      setInfo('…');
      const bbox = [b.getSouth().toFixed(4), b.getWest().toFixed(4), b.getNorth().toFixed(4), b.getEast().toFixed(4)].join(',');
      // node + way နှစ်မျိုးလုံး — out tags center: center မှ way ၏ အလယ်မှတ် · limit 500
      const query = `[out:json][timeout:25];(node["addr:housenumber"](${bbox});way["addr:housenumber"](${bbox}););out tags center 500;`;
      const res = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const data = await res.json();
      const items = (data.elements || [])
        .map((e) => {
          const lat = e.lat ?? (e.center && e.center.lat);
          const lon = e.lon ?? (e.center && e.center.lon);
          const hn = (e.tags && e.tags['addr:housenumber']) || '';
          return { lat, lon, hn: String(hn) };
        })
        .filter((x) => x.lat != null && x.lon != null && x.hn);
      cacheRef.current.set(key, items);
      if (!onRef.current) return; // ပိတ်လိုက်ပြီးမှ ရောက်လာလျှင် မပြ
      render(map, items);
    } catch {
      // network error — silent (toggle ဆက်ဖွင့်ထားရုံ)
    } finally {
      setLoading(false);
    }
  }

  function render(map, items) {
    if (layerRef.current) { map.removeLayer(layerRef.current); layerRef.current = null; }
    const group = L.layerGroup().addTo(map);
    for (const it of items) {
      // ရှည်လွန်းသော အမှတ်စဉ် ("22 , 003") ကို အတိုချုံး ပြသည်
      const label = it.hn.length > 10 ? `${it.hn.slice(0, 10)}…` : it.hn;
      L.marker([it.lat, it.lon], {
        icon: L.divIcon({
          className: 'houseno-marker',
          html: `<span>${label}</span>`,
          iconSize: null,
        }),
        keyboard: false,
        interactive: false,
        zIndexOffset: 800, // property marker (901) အောက်
      }).addTo(group);
    }
    layerRef.current = group;
    setInfo(`· ${items.length}`);
  }

  // unmount — layer/timer ရှင်း
  useEffect(() => () => {
    const map = mapRef.current;
    if (map && layerRef.current) { try { map.removeLayer(layerRef.current); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
    layerRef.current = null;
  }, [mapRef]);

  return (
    <div className="map-houseno-wrap">
      <button
        type="button"
        className={`map-boundary-btn${on ? ' active' : ''}${loading ? ' loading' : ''}`}
        onClick={toggle}
        title={t('OSM မှ အိမ်/အကွက်အမှတ်များ အားလုံး ဖွင့်/ပိတ်ရန်')}
        aria-pressed={on}
        aria-label={t('အကွက်အမှတ်များ')}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 4h7v7H4z" />
          <path d="M13 4h7v7h-7z" />
          <path d="M4 13h7v7H4z" />
          <path d="M13 13h7v7h-7z" />
        </svg>
        <span>{t('အကွက်အမှတ်')}</span>
        {info && <span className="map-boundary-info">{info}</span>}
      </button>
    </div>
  );
}
