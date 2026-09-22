import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';
import { adminLevelForZoom, fetchBoundaryLines, boundsKey, ADMIN_LABELS } from '../lib/mapBoundaries.js';

// မြို့နယ်/ခရိုင်/တိုင်း နယ်နိမိတ်မျဉ်းများ — Overpass API မှ ရယူ၍ မြေပုံပေါ်တွင် ပြသည်
// (Google Maps ၏ admin boundary ပုံစံ) · ခလုတ်နှိပ်၍ ဖွင့်/ပိတ်နိုင်သည်
// .map-box (position: relative) အတွင်းတွင် ထည့်သုံးပါ — mapRef လိုအပ်သည်
export default function MapBoundaryToggle({ mapRef }) {
  const { t } = useLang();
  const [on, setOn] = useState(false);
  const [showLegend, setShowLegend] = useState(false); // အရောင် popup — ခလုတ် နှိပ်မှ ပေါ် · ထပ်နှိပ်/အပြင် နှိပ်လျှင် ပိတ်
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef(null);
  const [info, setInfo] = useState(''); // လက်ရှိ admin level နာမည် (မြို့နယ်/ခရိုင်...)
  const [level, setLevel] = useState(null); // လက်ရှိ admin level နံပါတ် (4/6/7) — legend တွင် မည့်သည့်အရောင် သက်ရောက်နေသည်ကို ခွဲခြားပြရန်
  const layerRef = useRef(null);
  const timerRef = useRef(null);
  const cacheRef = useRef(new Map());
  const onRef = useRef(false);
  useEffect(() => { onRef.current = on; }, [on]);

  // အပြင်ဘက် (မြေပုံ) နှိပ်လျှင် အရောင် popup ပိတ်ရန်
  useEffect(() => {
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setShowLegend(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // ဖွင့်/ပိတ် — နှိပ်တိုင်း အရောင် popup ကိုလည်း ဖွင့်/ပိတ် ပြောင်း
  const toggle = () => {
    const map = mapRef.current;
    if (!map) return;
    setShowLegend((s) => !s);
    if (on) {
      if (layerRef.current) { map.removeLayer(layerRef.current); layerRef.current = null; }
      setOn(false);
      setInfo('');
      setLevel(null);
    } else {
      setOn(true);
      refresh(map);
    }
  };

  // မြေပုံ ရွှေ့/ချုံ့ချဲ့တိုင်း boundary ကို ပြန်ရယူရန် (debounce — Overpass rate limit ရှောင်ရန်)
  // mapRef.current သည် SiteMap/MapPage ၏ မြေပုံဖန်တီးပြီးမှ ရှိလာသည် — effect ကို render တိုင်း
  // စစ်ပြီး listener မတပ်ရသေးလျှင်သာ တပ်သည် (map သည် component သက်တမ်းတစ်လျှောက် တစ်ခုတည်း)
  const attachedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || attachedRef.current) return;
    attachedRef.current = true;
    // legend အမြဲပြချိန်တွင်လည်း စတင်သည့် zoom ၏ အဆင့်ကို ခွဲခြားပြရန်
    setLevel(adminLevelForZoom(map.getZoom()));
    const onMove = () => {
      // legend အမြဲပြချိန်တွင်လည်း လက်ရှိ zoom အဆင့် (တိုင်း/ခရိုင်/မြို့နယ်) ကို ခွဲခြားပြရန်
      setLevel(adminLevelForZoom(map.getZoom()));
      if (!onRef.current) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => refresh(map), 600);
    };
    map.on('moveend zoomend', onMove);
    const m = map;
    // မှတ်ချက်: ဤ effect သည် deps မပါသဖြင့် render တိုင်း cleanup→re-run ဖြစ်သည် —
    // ထို cleanup တွင် debounce timer ကို clear လုပ်ပါက setLevel က ဖြစ်စေသော re-render က
    // စီစဉ်ထားသော refresh ကို ဖျက်ပစ်ပြီး — ဇုမ်းချဲ့/ရွှေ့တိုင်း boundary ပြန်မရယူတော့ပါ
    // (အရင် bug)။ ထို့ကြောင့် timer clear ကို unmount-effect တွင်သာ လုပ်သည် (အောက်တွင်)။
    return () => {
      m.off('moveend zoomend', onMove);
      attachedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });

  async function refresh(map) {
    if (!map) return;
    const zoom = map.getZoom();
    const bounds = map.getBounds();
    const level = adminLevelForZoom(zoom);
    setLevel(level);
    const key = boundsKey(bounds, level);
    setLoading(true);
    try {
      const cached = cacheRef.current.get(key);
      if (cached) {
        renderLines(map, cached, level);
        return;
      }
      setInfo(`· ${ADMIN_LABELS[level] || ''}`);
      const items = await fetchBoundaryLines(bounds, level);
      cacheRef.current.set(key, items);
      if (!onRef.current) return; // ပိတ်လိုက်ပြီးမှ ရောက်လာလျှင် မပြ
      renderLines(map, items, level);
    } catch (e) {
      // abort — မြေပုံ ရွှေ့လိုက်လို့ (နောက် fetch က လွှမ်းမိုးမည်)
      if (e && e.name === 'AbortError') return;
      // network error — silent (toggle ဆက်ဖွင့်ထားရုံ)
    } finally {
      setLoading(false);
    }
  }

  function renderLines(map, items, level) {
    // ယခင် layer ဖယ်
    if (layerRef.current) { map.removeLayer(layerRef.current); layerRef.current = null; }
    const group = L.layerGroup().addTo(map);
    for (const item of items) {
      for (const line of item.lines) {
        L.polyline(line, {
          color: levelColor(level),
          weight: zoomWeight(level),
          opacity: 0.9,
          fill: false,
          interactive: false,
          className: 'map-boundary-line',
        }).addTo(group);
      }
    }
    layerRef.current = group;
    setInfo(`· ${ADMIN_LABELS[level] || ''}${items.length ? ` (${items.length})` : ''}`);
  }

  // zoom အလိုက် အရောင် — တိုင်း/ပြည်နယ် (အကြီးဆုံး) က ခရမ်း · ခရိုင် က အပြာ ·
  // မြို့နယ် (အသေးဆုံး) က အစိမ်း — ဇုမ်းပြောင်းတိုင်း ဘယ်အဆင့် မြင်နေလဲ ခွဲခြားလို့ရအောင်
  function levelColor(level) {
    return level >= 7 ? '#059669' : level === 6 ? '#2563eb' : level === 2 ? '#b91c1c' : '#7c3aed';
  }

  function zoomWeight(level) {
    return level >= 7 ? 1.6 : level === 6 ? 2 : level === 2 ? 3 : 2.6;
  }

  // unmount — layer နှင့် timer ရှင်း (pending refresh က unmount ပြီးမှ မလည်စေရန်)
  useEffect(() => () => {
    const map = mapRef.current;
    if (timerRef.current) clearTimeout(timerRef.current);
    if (map && layerRef.current) { try { map.removeLayer(layerRef.current); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
    layerRef.current = null;
  }, [mapRef]);

  return (
    <div className={`map-boundary-wrap${showLegend ? ' show-legend' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className={`map-boundary-btn${on ? ' active' : ''}${loading ? ' loading' : ''}`}
        onClick={toggle}
        aria-expanded={showLegend}
        title={t('မြို့နယ်/ခရိုင် နယ်နိမိတ်မျဉ်းများ ဖွင့်/ပိတ်ရန်')}
        aria-pressed={on}
        aria-label={t('နယ်နိမိတ်မျဉ်းများ')}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 12c3-2 5 2 8 0s5-2 8 0" />
          <path d="M3 18c3-2 5 2 8 0s5-2 8 0" />
          <path d="M3 6c3-2 5 2 8 0s5-2 8 0" />
        </svg>
        <span>{t('နယ်နိမိတ်')}</span>
        {info && <span className="map-boundary-info">{info}</span>}
      </button>
      {/* အရောင်ဖော်ပြချက် — ခလုတ် နှိပ်မှသာ အပေါ်တွင် popup ပြသည်
          (CSS — .map-boundary-wrap.show-legend) · လက်ရှိအဆင့် (level) ကို ထင်ရှားသည် */}
      <div className="map-boundary-legend" role="tooltip" aria-label={t('နယ်နိမိတ် အရောင်')}>
        <div className="ml-title">{t('နယ်နိမိတ် အရောင်')}</div>
        {[2, 4, 6, 7].map((lv) => (
          <div key={lv} className={`ml-item${level === lv ? ' active' : ''}`}>
            <span className="ml-dot" style={{ background: levelColor(lv) }} />
            {/* 🌐 admin-level label (နိုင်ငံ/တိုင်း/ခရိုင်/မြို့နယ်) — မြန်မာ default တွင် မူရင်းအတိုင်း */}
            <span className="ml-label">{t(ADMIN_LABELS[lv]) || lv}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
