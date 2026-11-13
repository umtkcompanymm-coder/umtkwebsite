import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';
import {
  addPin, formatCoords, loadPins, nextPinLabel, removePin, savePins, updatePinLabel,
} from '../lib/mapPins.js';
import { formatKm, nearbyOf, NEARBY_RADIUS_KM } from '../lib/nearby.js';
import Modal from './Modal.jsx';
import { priceText } from './Labels.jsx';

// 🧷 အသုံးပြုသူ ကိုယ်တိုင် မြေပုံပေါ် မှတ်တိုင် ထိုးခြင်း
// Map route တွင်သာ load ဖြစ်သည် (SiteMap မှ ခေါ်သည်)။ မှတ်တိုင်များကို
// ဤ browser ထဲ (localStorage) သာ သိမ်းသည် — အကောင့်/ဆာဗာ မ လိုပါ။
export default function MapPinTool({ mapRef, mapReady, items = [] }) {
  const { t } = useLang();
  const tRef = useRef(t);
  tRef.current = t;
  const [pins, setPins] = useState(() => loadPins());
  const [mode, setMode] = useState(false);
  // 🔍 အနီးအနား ရှာနေသည့် မှတ်တိုင် (popup မှ ဖွင့်သည်)
  const [nearbyPin, setNearbyPin] = useState(null);
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const layerRef = useRef(null);
  const markersRef = useRef(new Map());
  const openRef = useRef(null);

  // state နှင့် localStorage ကို တစ်နေရာတည်းမှ ပြောင်းရန်
  const apply = useCallback((fn) => {
    setPins((prev) => {
      const next = fn(prev);
      if (next === prev) return prev;
      savePins(next);
      return next;
    });
  }, []);

  // popup — နာမည် ပြင်/ဖျက် · textContent သာ သုံးသည် (user စာသား HTML အဖြစ် မ ဖွင့်စေရ)
  const buildPopup = useCallback((pin) => {
    const wrap = document.createElement('div');
    wrap.className = 'map-pin-popup';
    const lab = document.createElement('label');
    lab.className = 'mp-label';
    lab.textContent = tRef.current('မှတ်တိုင် နာမည်');
    const input = document.createElement('input');
    input.className = 'mp-input';
    input.type = 'text';
    input.maxLength = 60;
    input.value = pin.label;
    const coords = document.createElement('div');
    coords.className = 'mp-coords';
    coords.textContent = formatCoords(pin.lat, pin.lng);
    const row = document.createElement('div');
    row.className = 'mp-actions';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'mp-save';
    save.textContent = tRef.current('သိမ်းရန်');
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mp-del';
    del.textContent = tRef.current('ဖျက်ရန်');
    save.addEventListener('click', () => apply((prev) => updatePinLabel(prev, pin.id, input.value)));
    del.addEventListener('click', () => {
      apply((prev) => removePin(prev, pin.id));
      if (mapRef.current && mapRef.current.closePopup) mapRef.current.closePopup();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      save.click();
    });
    // 🔍 ထို မှတ်တိုင် အနီးရှိ အိမ်ခြံမြေ စာရင်း
    const near = document.createElement('button');
    near.type = 'button';
    near.className = 'mp-nearby';
    near.textContent = tRef.current('အနီးအနား ရှာမည်');
    near.addEventListener('click', () => {
      setNearbyPin(pin);
      if (mapRef.current && mapRef.current.closePopup) mapRef.current.closePopup();
    });
    wrap.append(lab, input, coords, row, near);
    row.append(save, del);
    return wrap;
  }, [apply, mapRef]);

  // မြေပုံ တစ်ခါ ဖန်တီးတိုင်း layer အသစ် + click နားထောင်ခြင်း
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return undefined;
    const group = L.layerGroup().addTo(map);
    layerRef.current = group;
    markersRef.current = new Map();
    const onClick = (e) => {
      if (!modeRef.current) return;
      const label = nextPinLabel(pinsRef.current, tRef.current('မှတ်တိုင်'));
      const next = addPin(pinsRef.current, e.latlng && e.latlng.lat, e.latlng && e.latlng.lng, label);
      if (next === pinsRef.current) return; // ကိုဩဒိနိတ် မမှန်
      openRef.current = next[next.length - 1].id;
      savePins(next);
      setPins(next);
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
      group.remove();
      layerRef.current = null;
      markersRef.current = new Map();
    };
  }, [mapRef, mapReady]);

  // မှတ်တိုင်များ ပြောင်းတိုင်း marker ပြန်ဆွဲ (အသစ် ထည့်လျှင် ၎င်း popup ကို ဖွင့်)
  useEffect(() => {
    const group = layerRef.current;
    if (!group || !mapReady) return;
    group.clearLayers();
    markersRef.current = new Map();
    for (const p of pins) {
      const m = L.marker([p.lat, p.lng], {
        icon: L.divIcon({
          className: 'map-pin-icon',
          html: '📍',
          iconSize: [24, 24],
          iconAnchor: [12, 22],
          popupAnchor: [0, -18],
        }),
        keyboard: false,
        title: p.label,
      }).addTo(group);
      // autoPanPadding — popup ကို မြေပုံ အပေါ်ဘက် ရှာ အကွက် (search box ≈ 52px) နှင့်
      // ထောင့်ခလုတ်များ အောက်တွင် ထားရန် (မဟုတ်လျှင် popup ထိပ် ဖုံးခံရသည်)
      m.bindPopup(buildPopup(p), {
        className: 'map-pin-popup-wrap',
        autoPanPaddingTopLeft: [20, 64],
        autoPanPaddingBottomRight: [20, 24],
      });
      markersRef.current.set(p.id, m);
    }
    const openId = openRef.current;
    if (openId) {
      openRef.current = null;
      const m = markersRef.current.get(openId);
      if (m) m.openPopup();
    }
  }, [pins, mapReady, buildPopup]);

  // pin mode — cursor crosshair + Esc ဖြင့် ပိတ်
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return undefined;
    const el = map.getContainer ? map.getContainer() : null;
    const restore = () => { if (el) el.style.cursor = ''; };
    if (el) el.style.cursor = mode ? 'crosshair' : '';
    if (!mode) return restore;
    const onKey = (ev) => { if (ev.key === 'Escape') setMode(false); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); restore(); };
  }, [mode, mapRef, mapReady]);

  const toggleLabel = mode ? t('မှတ်တိုင် ထိုးခြင်း ပိတ်ရန်') : t('မြေပုံပေါ် မှတ်တိုင် ထိုးရန်');

  return (
    <div className="map-pin-wrap">
      <button
        type="button"
        className={`map-pin-btn${mode ? ' on' : ''}`}
        onClick={() => setMode((m) => !m)}
        aria-pressed={mode}
        title={toggleLabel}
        aria-label={toggleLabel}
      >
        <span aria-hidden="true">📍</span>
        {pins.length > 0 && <span className="map-pin-count">{pins.length}</span>}
      </button>
      <Modal
        open={!!nearbyPin}
        onClose={() => setNearbyPin(null)}
        title={t('မှတ်တိုင်အနီး အိမ်ခြံမြေ')}
        size="md"
      >
        {nearbyPin && (() => {
          const res = nearbyOf(nearbyPin, items, { radiusKm: NEARBY_RADIUS_KM });
          return (
            <>
              <p className="nearby-meta">
                <span aria-hidden="true">📍 </span>
                {nearbyPin.label} · {t('အကွာအဝေး')} {NEARBY_RADIUS_KM} km · {t('တွေ့သည်')} {res.total}
              </p>
              {res.items.length ? (
                <ul className="nearby-list">
                  {res.items.map(({ p, km }) => (
                    <li key={p.id}>
                      <a className="nearby-item" href={`/properties/${p.id}`}>
                        <span className="nearby-title">{p.title || '—'}</span>
                        <span className="nearby-sub">
                          {[p.township, p.ward_village].filter(Boolean).join(' · ')}
                        </span>
                        <span className="nearby-price">{priceText(p)}</span>
                        <span className="nearby-km">{formatKm(km)}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="nearby-empty">{t('အနီးအနားတွင် အိမ်ခြံမြေ မ တွေ့ပါ — ကိုဩဒိနိတ် ရှိသည့် ကြော်ငြာများသာ ပါသည်')}</p>
              )}
            </>
          );
        })()}
      </Modal>
      {pins.length > 0 && (
        <button
          type="button"
          className="map-pin-clear"
          onClick={() => apply(() => [])}
          title={t('မှတ်တိုင်အားလုံး ဖျက်ရန်')}
          aria-label={t('မှတ်တိုင်အားလုံး ဖျက်ရန်')}
        >
          ✕
        </button>
      )}
    </div>
  );
}
