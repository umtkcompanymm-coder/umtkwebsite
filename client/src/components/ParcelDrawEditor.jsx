import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet-draw';
import { api } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { MAX_PARCELS, fromLayerSet, nextAutoLot, toApiParcels } from '../lib/parcelDraw.js';

// ============================================================
//  ✍️ ParcelDrawEditor — ကွက်တစ်ကွက်ချင်း ကိုယ့်ဘာသာ ဆွဲ/ရွှေ့/ညှိ၍ နံပါတ် ထည့်သည်
//
//  အလုပ်လုပ်ပုံ — leaflet-draw ၏ **L.Draw.Polygon handler ကို တိုက်ရိုက် သုံးသည်**
//  (MapDrawer ကဲ့သို့ toolbar icon မဟုတ်ဘဲ အောက်ဘက် panel ခလုတ်များဖြင့် ထိန်းသည် —
//   တစ်မြေပုံလုံး toolbar နှစ်ခု မရောစေရန်)။ ဆွဲပြီးတိုင်း parcel စာရင်းထဲ ထည့်၍
//  နံပါတ် (Plot_No) ကို input ဖြင့် တည်းဖြတ်သည် · ရွှေ့/ထောင့်ညှိလည်း ရသည်။
//  သိမ်းလျှင် POST /api/plots/manual — QGIS layer တူတူ (plot_layers ဇယား) ဖြစ်သွား၍
//  "အကွက်" ခလုတ် · ချိန်ညှိရန် ဇယားတွင် ချက်ချင်း ပေါ်လာသည်။
// ============================================================

const STYLE = { color: '#c2410c', weight: 1.5, fillColor: '#f97316', fillOpacity: 0.25, opacity: 1 };
const STYLE_ACTIVE = { ...STYLE, fillOpacity: 0.4, weight: 2.5 };

export default function ParcelDrawEditor({ map }) {
  const { t } = useLang();
  const [parcels, setParcels] = useState([]); // { id, lot, ring: [[lat,lng]…] } (Leaflet lat/lng)
  const [drawing, setDrawing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null); // { kind, text }
  const [name, setName] = useState('');
  const [ward, setWard] = useState('');

  const groupRef = useRef(null); // L.FeatureGroup — parcel polygons
  const handlerRef = useRef(null); // L.Draw.Polygon
  const idRef = useRef(1);
  const seqRef = useRef(new Set()); // နံပါတ် အသုံးပြုပြီးသား — nextAutoLot အတွက်

  const parcelsRef = useRef(parcels);
  useEffect(() => { parcelsRef.current = parcels; }, [parcels]);

  /** parcel state → Leaflet polygon (ring မမှန်လျှင် null) */
  const toLayer = useCallback((p) => {
    if (!map || !p?.ring || p.ring.length < 3) return null;
    try {
      return L.polygon(p.ring.map(([lat, lng]) => [lat, lng]), STYLE);
    } catch { return null; }
  }, [map]);

  // ---- မြေပုံ setup — feature group + draw handler (map instance တစ်ခုအတွက် တစ်ကြိမ်) ----
  useEffect(() => {
    if (!map) return undefined;
    const group = new L.FeatureGroup().addTo(map);
    groupRef.current = group;
    const handler = new L.Draw.Polygon(map, {
      allowIntersection: true, // ကွက်များ ထိခိုက်နိုင်သည် (လမ်းကြား ကွက် ဆက်ဆွဲနိုင်ရန်)
      showArea: true,
      showLength: true,
      shapeOptions: STYLE,
      repeatMode: false,
    });
    handlerRef.current = handler;

    const onCreated = (e) => {
      const ring = (e.layer.getLatLngs()[0] || []).map((ll) => [ll.lat, ll.lng]);
      // ⚠️ parcel ကို **local const** ဖြင့် ကိုင်ထားရမည် — ယခင် ကုဒ်က `parcelRef.current` (ref) ကို
      // `setParcels(updater)` အတွင်းမှ ဖတ်ခဲ့သည်။ React သည် updater ကို **render အချိန်မှ** ပြန်ခေါ်သဖြင့်
      // ထိုအချိန်တွင် ဤ event ၏ အဆုံးတွင် null လုပ်ထားသည့် `parcelRef.current` သည် null ဖြစ်နေပြီး
      // "Cannot read properties of null (reading 'id')" error (ErrorBoundary — 'စာမျက်နှာ ဖွင့်၍မရပါ')
      // ဖြင့် ဆွဲပြီးသည်နှင့် စာမျက်နှာ တစ်ခုလုံး ပြိုကျသည်။
      const parcel = { id: idRef.current++, lot: '', ring };
      // ဖျက်/နံပါတ်ပြင်/ရွှေ့ညှိ လုပ်တိုင်း layer ကို ဤ id ဖြင့် ပြန်ချိတ်သည် (မထည့်လျှင် စာရင်းမှ × နှိပ်လည်း မြေပုံပေါ် မပျောက်)
      e.layer.__parcelId = parcel.id;
      // ဆွဲပြီးသည်နှင့် ချက်ချင်း နံပါတ် မေးရန် popup ဖွင့်သည် (save မလုပ်မီ နံပါတ် အားလုံး ညှိနိုင်)
      e.layer.setStyle(STYLE_ACTIVE);
      e.layer.bindPopup(numberPopupHtml(''), { className: 'parcel-number-popup', closeButton: false, maxWidth: 220 });
      e.layer.on('popupopen', () => bindNumberInputs(e.layer, parcel, ({ lot }) => {
        // popup input ဖြင့် ရိုက်တိုင်း စာရင်းထဲ ချက်ချင်း လိုက်ပြောင်း (state အတိအကျ id ဖြင့် ချိတ်)
        setParcels((prev) => prev.map((p) => (p.id === parcel.id ? { ...p, lot } : p)));
      }));
      e.layer.openPopup(e.layer.getBounds().getCenter());
      group.addLayer(e.layer);
      setParcels((prev) => [...prev, parcel]);
      const auto = nextAutoLot([...parcelsRef.current.filter((x) => x !== parcel), parcel]);
      parcel.lot = auto;
      // popup input ကိုလည်း ဖြည့်
      const input = e.layer.getPopup()?.getElement()?.querySelector('input');
      if (input) input.value = auto;
      setParcels((prev) => prev.map((p) => (p.id === parcel.id ? { ...p, lot: auto } : p)));
    };
    map.on(L.Draw.Event.CREATED, onCreated);

    // ရွှေ့/ထောင့်ညှိပြီးတိုင်း — ring ပြန်ဖတ် ( parcel အမှတ်အသား `__parcelId` ဖြင့် ချိတ်)
    const syncFromLayers = () => {
      const group2 = groupRef.current;
      if (!group2) return;
      setParcels((prev) => {
        const byId = new Map(prev.map((p) => [p.id, p]));
        const seen = new Set();
        const next = [];
        group2.eachLayer((l) => {
          const pid = l.__parcelId;
          if (!pid || seen.has(pid)) return;
          seen.add(pid);
          const ring = (l.getLatLngs()[0] || []).map((ll) => [ll.lat, ll.lng]);
          const old = byId.get(pid);
          next.push(old ? { ...old, ring } : { id: pid, lot: '', ring });
        });
        return next;
      });
    };
    map.on(L.Draw.Event.EDITED, syncFromLayers);
    map.on(L.Draw.Event.EDITVERTEX, syncFromLayers);
    map.on(L.Draw.Event.DELETED, () => {
      // leaflet-draw delete သုံး၍ ဖျက်လျှင် — parcel စာရင်းမှလည်း ဖျက် (group ထဲ ကျန်များအတိုင်း)
      const group2 = groupRef.current;
      if (!group2) return;
      const alive = new Set(group2.getLayers().map((l) => l.__parcelId).filter(Boolean));
      setParcels((prev) => prev.filter((p) => alive.has(p.id)));
    });

    return () => {
      map.off(L.Draw.Event.CREATED, onCreated);
      map.off(L.Draw.Event.EDITED, syncFromLayers);
      map.off(L.Draw.Event.EDITVERTEX, syncFromLayers);
      map.off(L.Draw.Event.DELETED);
      if (drawingRef.current) { try { handler.disable(); } catch { /* already off */ } }
      try { map.removeLayer(group); } catch { /* already removed */ }
      groupRef.current = null;
      handlerRef.current = null;
    };
  }, [map]);

  const drawingRef = useRef(false);
  useEffect(() => { drawingRef.current = drawing; }, [drawing]);

  /** ဆွဲခြင်း စ/ရပ် — panel ခလုတ်မှ */
  const toggleDraw = () => {
    const handler = handlerRef.current;
    if (!handler) return;
    if (drawing) { handler.disable(); setDrawing(false); }
    else { handler.enable(); setDrawing(true); }
  };
  useEffect(() => () => { if (drawingRef.current) { try { handlerRef.current?.disable(); } catch { /* map removed */ } } }, []);

  /** ကွက်တစ်ကွက် ဖျက် (စာရင်းမှ ×) */
  const removeParcel = (id) => {
    const group = groupRef.current;
    const layer = group?.getLayers().find((l) => l.__parcelId === id);
    if (layer && map) { try { group.removeLayer(layer); } catch { /* already */ } }
    setParcels((prev) => prev.filter((p) => p.id !== id));
  };

  /** နံပါတ် ပြင် (စာရင်း input) — layer popup ထဲ တန်း ပြန်ဖြည့် */
  const rename = (id, lot) => {
    setParcels((prev) => prev.map((p) => (p.id === id ? { ...p, lot } : p)));
    const layer = groupRef.current?.getLayers().find((l) => l.__parcelId === id);
    const input = layer?.getPopup()?.getElement()?.querySelector('input');
    if (input && input.value !== lot) input.value = lot;
  };

  /** edit mode — အကွက်အားလုံး ထောင့်ဆွဲရွှေ့နိုင်ရန် ဖွင့်/ပိတ် */
  const toggleEdit = () => {
    const group = groupRef.current;
    if (!map || !group) return;
    if (group.editing) { try { group.editing.disable(); } catch { /* already */ } group.editing = null; setEditing(false); return; }
    // အကွက်တိုင်း __parcelId မှတ် (syncFromLayers က ဤ id ဖြင့် ပြန်ချိတ်သည်)
    for (const l of group.getLayers()) {
      if (l.__parcelId == null) l.__parcelId = nextTempId();
    }
    group.editing = new L.EditToolbar.Edit(map, { featureGroup: group, selectedPathOptions: { maintainColor: true } });
    group.editing.enable();
    setEditing(true);
  };
  const [editing, setEditing] = useState(false);
  const tempIdRef = useRef(1000);
  const nextTempId = () => tempIdRef.current++;

  /** သိမ်း — POST /api/plots/manual (dry မလို — မြေပုံပေါ် မြင်နေပြီးဖြစ်သဖြင့်) */
  const save = async () => {
    const list = parcelsRef.current;
    if (!list.length) return;
    setSaving(true);
    setMsg(null);
    try {
      const body = {
        parcels: toApiParcels(list, ward),
        name: name.trim() || undefined,
        ward: ward.trim() || undefined,
      };
      const res = await api.post('/api/plots/manual', body);
      setMsg({ kind: 'ok', text: `${t('သိမ်းပြီး')} — ${res.set?.label || ''} (${res.set?.count ?? 0})` });
      // မြေပုံပေါ် "အကွက်" layer ကို ချက်ချင်း ပြန်ဆွဲရန် (၆၀ စက္ကန့် poll မစောင့်ရ)
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('plots:refresh'));
      // panel ရှင်း — အသစ် ဆက်ဆွဲနိုင်ရန်
      clearLocal();
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const clearLocal = () => {
    const group = groupRef.current;
    if (group?.editing) { try { group.editing.disable(); } catch { /* already */ } group.editing = null; }
    setEditing(false);
    if (group) { try { group.clearLayers(); } catch { /* already */ } }
    if (drawing) { try { handlerRef.current?.disable(); } catch { /* already */ } setDrawing(false); }
    setParcels([]);
    setMsg(null);
  };

  // ---- server မှ layer ပြန်ဖွင့် (ပြင်ရန်) — မသုံးသေး (v2) · ParcelDrawEditor သည် အသစ်ဆွဲသည် ----
  // (ပြင်ချင်လျှင် — QGIS import ဇယားက geojson download ပြီး export အသစ် တင်နိုင်သည်)

  if (!map) {
    return (
      <div className="card card-pad" style={{ marginTop: 16 }}>
        <div className="card-title">{t('ကွက်တစ်ကွက်ချင်း ဆွဲရန်')}</div>
        <p className="text-sm muted mb-0">{t('အထက်ရှိ မြေပုံတွင် ဘောင်တစ်ခု ဆွဲပါ — ပြီးလျှင် ဤနေရာတွင် အကွက်များ ခွဲနိုင်သည်')}</p>
      </div>
    );
  }

  return (
    <div className="card card-pad" style={{ marginTop: 16 }}>
      <div className="card-title">{t('ကွက်တစ်ကွက်ချင်း ဆွဲရန်')}</div>
      <p className="text-sm muted">
        {t('မြေပုံပေါ်တွင် အကွက်တစ်ကွက်ချင်းစီ ကိုယ့်ဘာသာ ဆွဲ၍ နံပါတ် ထည့်သည် — ရွှေ့/ထောင့်ညှိလည်း ရသည်။ သိမ်းလျှင် QGIS layer တူတူ အဖြစ် သိမ်းသည်။')}
      </p>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <button type="button" className={`btn btn-sm ${drawing ? 'btn-primary' : 'btn-outline'}`} onClick={toggleDraw}>
          {drawing ? t('ဆွဲနေသည်… ရပ်ရန် နှိပ်ပါ') : t('အကွက် ဆွဲရန် စတင်')}
        </button>
        <button type="button" className={`btn btn-sm ${editing ? 'btn-primary' : 'btn-outline'}`} onClick={toggleEdit} disabled={!parcels.length}>
          {editing ? t('ညှိနေသည်… ပိတ်ရန် နှိပ်ပါ') : t('ရွှေ့/ထောင့်ညှိရန်')}
        </button>
        <button type="button" className="btn btn-sm btn-outline" onClick={clearLocal} disabled={!parcels.length && !msg}>
          {t('ရှင်းမည်')}
        </button>
        <label className="text-sm">{t('Layer နာမည်')}
          <input className="input" type="text" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="manual-plots" style={{ width: 150, marginLeft: 6 }} />
        </label>
        <label className="text-sm">{t('ရပ်ကွက်/ကျေးရွာ (Ward)')}
          <input className="input" type="text" maxLength={40} value={ward} onChange={(e) => setWard(e.target.value)} style={{ width: 150, marginLeft: 6 }} />
        </label>
        <div className="spacer" />
        <button type="button" className="btn btn-primary" onClick={save} disabled={!parcels.length || saving}>
          {saving ? t('သိမ်းနေသည်…') : `${t('သိမ်းမည်')} (${parcels.length})`}
        </button>
      </div>

      {/* ကွက် စာရင်း — နံပါတ် တည်းဖြတ်ရန် */}
      {parcels.length > 0 && (
        <div className="parcel-list" style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', marginBottom: 10 }}>
          {parcels.map((p, i) => (
            <div key={p.id} className="row-between" style={{ gap: 8, padding: '4px 0', borderBottom: i < parcels.length - 1 ? '1px solid var(--border)' : 'none' }}>
              <span className="text-xs muted" style={{ width: 26 }}>#{i + 1}</span>
              <input
                className="input"
                style={{ width: 120 }}
                value={p.lot}
                maxLength={40}
                placeholder={t('အကွက်အမှတ်')}
                onChange={(e) => rename(p.id, e.target.value)}
              />
              <span className="text-xs muted" style={{ flex: 1, textAlign: 'right' }}>
                {p.ring.length} {t('အမှတ် အရေအတွက်')}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeParcel(p.id)} title={t('ဖျက်မည်')}>✕</button>
            </div>
          ))}
        </div>
      )}

      {msg && (
        <div
          className="text-sm"
          role={msg.kind === 'ok' ? 'status' : 'alert'}
          style={{ marginTop: 4, color: msg.kind === 'ok' ? 'var(--brand-600)' : 'var(--danger, #dc2626)' }}
        >
          {msg.kind === 'ok' ? '✅ ' : '⚠️ '}{msg.text}
        </div>
      )}
      {parcels.length >= MAX_PARCELS && (
        <div className="text-sm" style={{ color: 'var(--danger, #dc2626)' }}>⚠️ {t('အကွက် အများဆုံး ၅၀၀၀ သာ ဆွဲနိုင်သည်')}</div>
      )}
    </div>
  );
}

// ---- popup (ဆွဲပြီးသား အကွက်ပေါ် နံပါတ် ရိုက်ရန်) ----
function numberPopupHtml(lot) {
  return `
    <div style="font:13px/1.4 sans-serif; min-width:170px">
      <label style="display:block; margin-bottom:4px">အကွက်အမှတ်
        <input type="text" value="${String(lot || '').replace(/"/g, '&quot;')}"
          style="width:100%; margin-top:2px; padding:4px 6px; border:1px solid #cbd5e1; border-radius:6px" />
      </label>
      <button type="button" data-ok style="width:100%; padding:4px 0; border:none; border-radius:6px; background:#007a2d; color:#fff; cursor:pointer">OK</button>
    </div>`;
}

/** popup input/button → state (onCreated တွင် ချိတ်သည်) */
function bindNumberInputs(layer, parcel, onChange) {
  const el = layer.getPopup()?.getElement();
  if (!el) return;
  const input = el.querySelector('input');
  const ok = el.querySelector('[data-ok]');
  if (input) {
    const apply = () => onChange({ lot: input.value });
    input.addEventListener('input', apply);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); layer.closePopup(); } });
  }
  if (ok) ok.addEventListener('click', () => layer.closePopup());
}
