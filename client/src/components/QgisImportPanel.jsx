import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDateTime } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { isPlotKey, normalizeLot, SIZE_KEYS, splitColor } from '../lib/plots.js';
import { FILL_PATTERNS, isFillPattern, patternLabel, patternSwatchCss } from '../lib/plotPatterns.js';
import TableMoreHint from './TableMoreHint.jsx';

// ============================================================
//  🗺 QGIS export → App မြေပုံ (Admin တိုက်ရိုက် တင်သွင်းရန်)
//
//  QGIS တွင် Export → Export to web map (qgis2web) ဖြင့် ထုတ်ထားသည့် ဖိုဒါကို
//  zip လုပ်၍ (သို့) ဖိုဒါကို တိုက်ရိုက် ရွေး၍ တင်သည်။ Server က layer များကို
//  QGIS ၏ အရောင် · label · zoom အပိုင်းအခြား အတိုင်း ဖတ်ပြီး DB ထဲ သိမ်းသည် —
//  ပြီးလျှင် မြေပုံပေါ်ရှိ "အကွက်" ခလုတ်တွင် ချက်ချင်း ပေါ်လာသည်
//  (deploy/CLI မလို · ဆာဗာ restart လည် မပျောက်)။
//
//  · `dry=1` — သွင်းမီ အကြိုပြ (ဘယ် layer ဘယ်နှကွက် · အရောင်) — DB မထိ
//  · တင်ထားသည့် layer များကို တစ်ခုချင်း/အားလုံး ဖျက်နိုင်သည်
//    (အားလုံး ဖျက်လျှင် build-time bundle သို့ ပြန်ရောက်သည်)
//  · 🎨 **အုပ်စု တစ်ပြိုင်နက်** — အကွက်/ရပ်ကွက် layer အားလုံးကို တစ်နေရာတည်းမှ ချိန်နိုင်သည်
//    (`PATCH /api/plots/style` · ဖွင့်ထားသူများတွင် ၁ မိနစ်အတွင်း အလိုအလျောက် ပြောင်း)
// ============================================================

/**
 * 🖱 Drag & drop — ဖိုဒါ (သို့) ဖိုင် drop လုပ်သည့် အခါ DataTransfer ထဲက entry များကို
 *    တိုက်ရိုက် ဖိုင် အဖြစ် ဖတ်၍ upload parts အဖြစ် ပြောင်းသည်။ `webkitdirectory` input
 *    ကဲ့သို့ OS dialog/browser "Upload N files?" ခွင့်ပြုချက် မပေါ်စေရန် —
 *    folder တစ်ခုလုံး ဆွဲထည့်လျှင် recursive traversal (webkitGetAsEntry) ဖြင့်
 *    အတွင်းက ဖိုင် အားလုံး (ရိုင်း path အပါ) ရယူသည်။ Promise အားလုံး ပြီးမှ တစ်ပြိုင်နက်
 *    upload စတင်သည် (settle မလုပ် — တစ်ခု fail လျှင် အားလုံး မပို့)။
 * @param {DataTransferItemList} items drop event ၏ dataTransfer.items
 * @returns {Promise<Array<[string, File, string]>>} parts — `[field, File, relativePath]`
 */
export async function partsFromDrop(items) {
  const entries = [];
  const plain = [];
  for (const it of items || []) {
    const entry = it.webkitGetAsEntry && it.webkitGetAsEntry();
    if (entry) entries.push(entry);
    else { const f = it.getAsFile && it.getAsFile(); if (f) plain.push(f); }
  }
  const parts = [];
  const walk = (entry, path) => new Promise((resolve, reject) => {
    if (entry.isFile) {
      entry.file((f) => { parts.push(['files', f, path || f.name]); resolve(); }, reject);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      // readEntries သည် တစ်ကြိမ်လျှင် 100 သာ ပြန်တတ်သဖြင့် ဗလာ ဖြစ်သည်အထိ ထပ်ဖတ်ရမည်
      const readBatch = () => {
        reader.readEntries(async (batch) => {
          if (!batch.length) return resolve();
          try {
            await Promise.all(batch.map((e) => walk(e, `${path}/${e.name}`)));
            readBatch();
          } catch (err) { reject(err); }
        }, reject);
      };
      readBatch();
    } else resolve();
  });
  await Promise.all(entries.map((e) => walk(e, e.name)));
  // entry မရှိ browser (လွန်ခဲ့သည့် Safari) — ဖိုင် ရိုးရိုး အဖြစ် ကုစား
  for (const f of plain) parts.push(['files', f, f.webkitRelativePath || f.name]);
  return parts;
}

/**
 * 📂 QGIS export ထဲက **လိုသည့် ဖိုင်များသာ** စစ်သည် (ပုံ/webfont များ ချန် — payload သေးစေရ)
 *   · `layers/` — OpenLayers data + layers.js   · `data/` — Leaflet data
 *   · `styles/` — OL style          · `index.html` — Leaflet style/label/zoom အားလုံး
 *  Leaflet export — label ဘောင် (halo) သည် `css/qgis2web.css` ထဲသာ ရှိသည်။
 *  စစ်ထုတ်ပြီး ဗလာ လျှင် js/geojson/json (js/css/img ဖိုဒါ အပြင်ဘက်) ကို အစား ယူသည်။
 * @param {Array<[string, File, string]>} parts `[field, File, relativePath]` စာရင်း
 * @returns {Array<[string, File, string]>} စစ်ထုတ်ပြီး parts (ဗလာလည်း ဖြစ်နိုင်)
 */
export function filterParts(parts) {
  const want = parts.filter((p) => /(^|\/)(layers|data|styles)\/[^/]+\.(js|json|geojson)$/i.test(p[2])
    || /(^|\/)index\.html$/i.test(p[2])
    || /(^|\/)qgis2web\.css$/i.test(p[2]));
  if (want.length) return want;
  return parts.filter((p) => /\.(js|geojson|json)$/i.test(p[1].name)
    && !/(^|\/)(js|css|images|legend|markers|webfonts|plugins|fonts)\//i.test(p[2]));
}

/**
 * 🎨 အုပ်စု ချိန်ညှိမှု form state → server body (`PATCH /api/plots/style`)။
 * ⚠️ "ထိ" checkbox မထားသည့် field များကို **မပို့ပါ** — မပို့လျှင် ထို layer များ၏ လက်ရှိ တန်ဖိုး
 *    ကျန်ရစ်သဖြင့် အရောင် ချိန်ရုံဖြင့် နံပါတ် အရွယ် မပျက်ပါ။
 * @param {object} b bulk form state
 * @returns {object} body — `{ scope }` အပြင် ထိသည့် field များသာ
 */
export function buildBulkBody(b) {
  const body = { scope: b.scope };
  if (b.fillOn) body.fill = b.fill;
  if (b.fillStyle) body.fillStyle = b.fillStyle; // '' = မထိ
  if (b.fillOpacityOn) body.fillOpacity = Number(b.fillOpacity) / 100;
  if (b.strokeOn) body.stroke = b.stroke;
  if (b.weightOn) body.weight = Number(b.weight);
  if (b.labelColorOn) body.labelColor = b.labelColor;
  if (b.labelPxOn) body.labelPx = Number(b.labelPx);
  // halo — အရောင် ဗလာ (သို့) အထူ 0 → server က ဖျက် (နားလိုက် မပြ = '0')
  if (b.haloOn) {
    body.haloColor = Number(b.haloWidth) > 0 ? (b.haloColor || '#ffffff') : '';
    body.haloWidth = Number(b.haloWidth) || 0;
  }
  return body;
}

export default function QgisImportPanel({ onImported }) {
  const { t } = useLang();
  const zipRef = useRef(null);
  const dirRef = useRef(null);
  const [dragging, setDragging] = useState(false); // drop zone ပေါ်တွင် ဖိုင် ဆွဲနေသည့် အခြေ
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null); // dry=1 ၏ အဖြေ
  const [pending, setPending] = useState(null); // တင်ရန် စောင့်နေသည့် ဖိုင် အစိတ်အပိုင်းများ
  const [sets, setSets] = useState([]);
  const [msg, setMsg] = useState(null); // { kind: 'ok'|'err', text } · layer တစ်ခုချင်း ချိန်ညှိမှု
  // 🎨 အုပ်စု တစ်ပြိုင်နက် — `On` = ထို field ကို ပြောင်းမည် (မထားလျှင် မပို့)
  const [bulk, setBulk] = useState({
    scope: 'all',
    fill: '#22c55e', fillOn: false,
    fillStyle: '',
    fillOpacity: 60, fillOpacityOn: false,
    stroke: '#15803d', strokeOn: false,
    weight: 1, weightOn: false,
    labelColor: '#323232', labelColorOn: false,
    labelPx: 14, labelPxOn: false,
    haloColor: '#ffffff', haloWidth: 2, haloOn: false,
  });
  const [bulkMsg, setBulkMsg] = useState(null);

  const load = async () => {
    try {
      const res = await api.get('/api/plots');
      setSets(res.sets || []);
    } catch { /* ခွင့်မရှိ/cold start — စာရင်း မပြ */ }
  };
  useEffect(() => { load(); }, []);

/** preview သည် ဒေတာမပြောင်းလဲပါ — password အတည်ပြုချက် မလို (Properties import နှင့် တူ) */
  const post = async (parts, dry) => {
    const form = new FormData();
    // parts = [[field, File, filename?]] — filename သည် folder upload ၏ နှိုင်းရ path (layers/…js)
    for (const [k, v, fname] of parts) form.append(k, v, fname);
    if (dry) form.append('dry', '1');
    return api.upload('/api/plots/import', form, dry ? { skipGuard: true } : {});
  };

  /** ဖိုင် ရွေးပြီးတိုင်း — အရင် preview (DB မထိ) */
  const run = async (parts) => {
    setBusy(true);
    setMsg(null);
    setPreview(null);
    setPending(null);
    try {
      const res = await post(parts, true);
      setPreview(res);
      setPending(parts);
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const pickZip = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) run([['file', f]]);
  };

  /** drop လုပ်ပြီး — zip ဖိုင် တစ်ခုတည်း ဆွဲထည့်လျှင် zip path · အခြားများ folder ဖိုင် path */
  const handleDrop = async (e) => {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    let all = [];
    try { all = await partsFromDrop(e.dataTransfer?.items); } catch { all = []; }
    if (!all.length) return;
    if (all.length === 1 && /\.zip$/i.test(all[0][2])) return run([['file', all[0][1]]]);
    const use = filterParts(all);
    if (!use.length) {
      setMsg({ kind: 'err', text: t('QGIS export ဖိုဒါကို ရွေးပါ — layers/styles ဖိုင် မတွေ့ပါ') });
      return;
    }
    return run(use);
  };

  /** drop zone — dragover တိုင်း true ထား၍ (child element ဝင်/ထွက် flicker ရှောင်ရန်) leave/drop တွင် ဖျောက် */
  const onDragOver = (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };
  const onDragLeave = (e) => {
    e.preventDefault();
    if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false);
  };

  const pickDir = (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    const parts = files.map((f) => ['files', f, f.webkitRelativePath || f.name]);
    const use = filterParts(parts);
    if (!use.length) {
      setMsg({ kind: 'err', text: t('QGIS export ဖိုဒါကို ရွေးပါ — layers/styles ဖိုင် မတွေ့ပါ') });
      return;
    }
    run(use);
  };

  const apply = async () => {
    if (!pending) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await post(pending, false);
      setMsg({ kind: 'ok', text: `${t('တင်သွင်းပြီး')} — ${t('အရေအတွက်')} ${res.plots} · layer ${res.sets.length}` });
      setPreview(null);
      setPending(null);
      await load();
      if (onImported) onImported(res);
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const del = async (id) => {
    setBusy(true);
    setMsg(null);
    try {
      await api.del(`/api/plots/${encodeURIComponent(id)}`);
      await load();
      setMsg({ kind: 'ok', text: t('ဖျက်ပြီး') });
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.del('/api/plots');
      await load();
      setMsg({ kind: 'ok', text: `${t('ဖျက်ပြီး')} — ${res.removed} layer` });
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const zoomText = (s) => {
    const parts = [];
    if (s.minZoom != null) parts.push(`zoom ≥ ${s.minZoom}`);
    if (s.maxZoom != null) parts.push(`zoom ≤ ${s.maxZoom}`);
    return parts.length ? parts.join(' · ') : t('zoom အားလုံး');
  };

  // ---- ချိန်ညှိရန် (style/label/zoom) — layer တစ်ခုချင်းစီ ----
  // { id, fields, labelFields, fill, fillOpacity, stroke, weight, labelColor, labelPx, minZoom, maxZoom }
  const [edit, setEdit] = useState(null);

  /** အကျယ် (Size) — QGIS export တွင် ကော်လံ မပါလျှင် polygon မှ client က တွက်၍ ပြသည် */
  const sizeOptions = [
    { key: '__area_sqft', name: t('အကျယ် (စတုရန်းပေ)') },
    { key: '__area_sqm', name: t('အကျယ် (စတုရန်းမီတာ)') },
    { key: '__area_acre', name: t('အကျယ် (ဧက)') },
  ];

  /** ကော်လံ နာမည် ပြရန် စာသား — အကွက်/ရပ်ကွက်/အကျယ် ကော်လံများကို မြန်မာလို ဖော်ပြသည် */
  const fieldName = (k) => {
    if (k === '__area_sqft') return t('အကျယ် (စတုရန်းပေ)');
    if (k === '__area_sqm') return t('အကျယ် (စတုရန်းမီတာ)');
    if (k === '__area_acre') return t('အကျယ် (ဧက)');
    if (isPlotKey(k)) return `${k} — ${t('အကွက်အမှတ်')}`;
    if (/ward/i.test(k)) return `${k} — ${t('ရပ်ကွက်')}`;
    return k;
  };

  /** ဇယားထဲတွင် ပြသည့် အရောင် — `#hex · 45%` (QGIS ၏ rgba ရှည်လွန်းသဖြင့် ရွေးစရာ တန်ဖိုးသာ)
   *  🖌 အဖြည့် ပုံစံ ရှိလျှင် အမည်ကိုပါ တွဲပြ (Horizontal · Dense 3 …) */
  const colorText = (s) => {
    const { hex, alpha } = splitColor(s.style?.fill);
    const a = s.style?.fillOpacity != null ? Number(s.style.fillOpacity) : (alpha ?? 1);
    const pat = isFillPattern(s.style?.fillStyle) && s.style.fillStyle !== 'solid'
      ? ` · ${patternLabel(s.style.fillStyle)}` : '';
    if (!hex) return (s.style?.fill || '—') + pat;
    return (a < 1 ? `${hex} · ${Math.round(a * 100)}%` : hex) + pat;
  };

  /** ဇယားထဲတွင် ပြသည့် label ကော်လံများ (မြန်မာ အမည်ဖြင့်) */
  const labelColsText = (s) => {
    const keys = Array.isArray(s.labelFields) && s.labelFields.length
      ? s.labelFields
      : (s.labelField ? [s.labelField] : []);
    return keys.length ? keys.map((k) => fieldName(k)).join(' · ') : '—';
  };

  /** label အကြိုပြ — ရွေးထားသည့် ကော်လံများကို နမူနာ တန်ဖိုးဖြင့် ဆက်ပြ */
  const labelPreview = (e) => {
    const parts = [];
    for (const k of e.labelFields) {
      if (k === '__area_sqm') { parts.push('115 m²'); continue; }
      if (k === '__area_acre') { parts.push('0.028 acre'); continue; }
      if (k === '__area_sqft') { parts.push('1,240 sq ft'); continue; }
      const hit = e.fields.find((f) => f.key === k);
      const v = hit && hit.sample ? hit.sample : k;
      parts.push(isPlotKey(k) ? normalizeLot(v) : v);
    }
    return parts.join(' · ');
  };

  const toggleField = (key, on) => setEdit((e) => {
    if (!e) return e;
    const next = on ? [...e.labelFields, key] : e.labelFields.filter((k) => k !== key);
    // အစီအစဉ်ကို ကော်လံ စာရင်း (Plot No → Ward → အကျယ်) အတိုင်း ပြန်စီ — နံပါတ် ရှေးဆုံး ဖြစ်စေရ
    const order = [...e.fields.map((f) => f.key), ...SIZE_KEYS];
    return { ...e, labelFields: [...new Set(next)].sort((a, b) => order.indexOf(a) - order.indexOf(b)) };
  });

  const openEdit = (s) => {
    // QGIS ၏ rgba() ကို hex + alpha အဖြစ် ခွဲသည် — သို့မဟုတ် ကော်လံ တစ်ခုတည်း
    // ချိန်ရုံဖြင့်ပင် ဖျော့မှု (alpha) ပျောက်၍ အရောင် တောင်းတင်း ဖြစ်သွားမည်
    const fill = splitColor(s.style?.fill || '#00ff06');
    const stroke = splitColor(s.style?.stroke || '#159615');
    const label = splitColor(s.style?.labelColor || '#323232');
    return setEdit({
      id: s.id,
      fields: Array.isArray(s.fields) ? s.fields : [],
      labelFields: Array.isArray(s.labelFields) && s.labelFields.length
        ? s.labelFields
        : (s.labelField ? [s.labelField] : []),
      fill: fill.hex || '#00ff06',
      // ဖျော့မှု — Admin သတ်မှတ်ထားလျှင် ထိုတန်ဖိုး · မဟုတ်လျှင် fill ထဲက alpha (ရှိလျှင်)
      fillOpacity: s.style?.fillOpacity != null ? Number(s.style.fillOpacity) : (fill.alpha ?? 1),
      stroke: stroke.hex || '#159615',
      weight: s.style?.weight != null ? Number(s.style.weight) : 1,
      // 🖌 အဖြည့် ပုံစံ (QGIS Fill style) — မရှိ/မမှန်လျှင် 'solid'
      fillStyle: isFillPattern(s.style?.fillStyle) ? s.style.fillStyle : 'solid',
      labelColor: label.hex || '#323232',
      labelPx: s.style?.labelPx != null ? Number(s.style.labelPx) : 13,
      haloColor: s.style?.haloColor || '',
      haloWidth: s.style?.haloWidth != null ? Number(s.style.haloWidth) : (s.style?.haloColor ? 1 : 0),
      minZoom: s.minZoom ?? '',
      maxZoom: s.maxZoom ?? '',
    });
  };
  const saveEdit = async () => {
    if (!edit) return;
    setBusy(true);
    setMsg(null);
    try {
      const body = {
        fill: edit.fill,
        fillOpacity: Number(edit.fillOpacity),
        // 🖌 အဖြည့် ပုံစံ — 'solid' ပို့လျှင် server က ဖျက် (အရောင် တစ်မျိုးတည်း)
        fillStyle: edit.fillStyle || 'solid',
        stroke: edit.stroke,
        weight: Number(edit.weight),
        labelColor: edit.labelColor,
        labelPx: Number(edit.labelPx),
        // halo — အရောင် ဗလာ (သို့) အထူ 0 → server က ဖျက်မည် (နားလိုက် မပြ)
        haloColor: edit.haloWidth > 0 ? (edit.haloColor || '#ffffff') : '',
        haloWidth: Number(edit.haloWidth) || 0,
        // ကော်လံ အလုံး ဖြုတ်ထားလျှင် null (= import ချိန် ကော်လံ တစ်ခုတည်း ပြန်ပြ)
        labelFields: edit.labelFields.length ? edit.labelFields : null,
        minZoom: edit.minZoom === '' ? null : Number(edit.minZoom),
        maxZoom: edit.maxZoom === '' ? null : Number(edit.maxZoom),
      };
      await api.patch(`/api/plots/${encodeURIComponent(edit.id)}/style`, body, { skipGuard: true });
      setEdit(null);
      await load();
      setMsg({ kind: 'ok', text: t('ချိန်ညှိပြီး — မြေပုံ ဖွင့်ထားသူများ ၁ မိနစ်အတွင်း ပြောင်းသည်') });
      if (onImported) onImported(null);
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  /** 🎨 အုပ်စု form ၏ field တစ်ခု — "ထိ" checkbox + control (မထားလျှင် လက်ရှိ တန်ဖိုး ကျန်) */
  const bulkField = (key, label, control) => (
    <label className="text-sm" style={{ display: 'block' }}>
      <span className="row" style={{ gap: 6, alignItems: 'center', marginBottom: 4 }}>
        <input
          type="checkbox"
          checked={!!bulk[`${key}On`]}
          onChange={(e) => setBulk({ ...bulk, [`${key}On`]: e.target.checked })}
        />
        <span>{label}</span>
      </span>
      {control}
    </label>
  );

  /** 🎨 အုပ်စု ချိန်ညှိမှုကို server သို့ ပို့ (အကွက်/ရပ်ကွက် layer အားလုံး တစ်ကြိမ်တည်း) */
  const saveBulk = async () => {
    const body = buildBulkBody(bulk);
    if (Object.keys(body).length < 2) {
      setBulkMsg({ kind: 'err', text: t('အနည်းဆုံး တစ်ခု ရွေးပါ') });
      return;
    }
    setBusy(true);
    setBulkMsg(null);
    try {
      const r = await api.patch('/api/plots/style', body, { skipGuard: true });
      await load();
      setBulkMsg({ kind: 'ok', text: `${t('ချိန်ညှိပြီး — မြေပုံ ဖွင့်ထားသူများ ၁ မိနစ်အတွင်း ပြောင်းသည်')} (${r?.updated ?? 0})` });
      if (onImported) onImported(null);
    } catch (e) {
      setBulkMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  const scopeCount = (k) => (k === 'plot' ? sets.filter((s) => s.kind === 'plot').length
    : k === 'area' ? sets.filter((s) => s.kind === 'area').length : sets.length);

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card card-pad">
        <div className="card-title">{t('QGIS မြေပုံ တင်သွင်းရန်')}</div>
        <p className="text-sm muted" style={{ marginTop: 4 }}>
          {t('QGIS တွင် Export → Export to web map (qgis2web) ဖြင့် ထုတ်ပြီး၊ ထို ဖိုဒါကို zip လုပ်၍ (သို့) ဖိုဒါကို တိုက်ရိုက် ရွေး၍ တင်ပါ — QGIS ၏ အရောင်၊ နံပါတ်၊ zoom အတိုင်း မြေပုံပေါ် ချက်ချင်း ပေါ်လာမည်')}
        </p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <input ref={zipRef} type="file" accept=".zip" style={{ display: 'none' }} onChange={pickZip} />
          <input ref={dirRef} type="file" webkitdirectory="" directory="" multiple style={{ display: 'none' }} onChange={pickDir} />
          {/* 🖱 Modern drop zone — ဖိုဒါ/ဖိုင် ဒီမှာ ဆွဲထည့်လျှင် OS dialog/browser "Upload N files?"
              ခွင့်ပြုချက် **မပေါ်ပါ** (webkitdirectory picker ကသာ မေးသည်)။ နှိပ်လျှင် zip ရွေးမည်။ */}
          <div
            className={`qgis-dropzone${dragging ? ' dragging' : ''}`}
            role="button"
            tabIndex={0}
            aria-label={t('QGIS export ဖိုဒါ/zip ကို ဒီမှာ ဆွဲထည့်ပါ — နှိပ်လျှင် zip ရွေးမည်')}
            onClick={() => zipRef.current?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zipRef.current?.click(); } }}
            onDragEnter={(e) => e.preventDefault()}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={handleDrop}
          >
            <span className="qgis-dropzone-icon" aria-hidden="true">🗂️</span>
            <span className="qgis-dropzone-main">{t('QGIS export ဖိုဒါကို ဒီမှာ ဆွဲထည့်ပါ')}</span>
            <span className="qgis-dropzone-sub">{t('ဖိုဒါ (သို့) zip — ဆွဲထည့်လျှင် ခွင့်ပြုချက် မေးမည် မဟုတ်ပါ · နှိပ်လျှင် zip ရွေး')}</span>
          </div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => zipRef.current?.click()}>
              📦 {t('zip ဖိုင် တင်ရန်')}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              title={t('Chrome သည် ဖိုဒါ ရွေးပြီးပါက အတည်ပြုချက် မေးနိုင်သည် — ဆွဲထည့်ခြင်း သုံးလျှင် မမေးပါ')}
              onClick={() => dirRef.current?.click()}
            >
              📂 {t('QGIS export ဖိုဒါ ရွေးရန်')}
            </button>
            {busy && <span className="muted text-sm">{t('လုပ်ဆောင်နေသည်')}</span>}
          </div>
        </div>
        {msg && (
          <div className="text-sm" role={msg.kind === 'ok' ? 'status' : 'alert'} style={{ marginTop: 10, color: msg.kind === 'ok' ? 'var(--brand-600)' : 'var(--danger, #dc2626)' }}>
            {msg.kind === 'ok' ? '✅ ' : '⚠️ '}{msg.text}
          </div>
        )}
      </div>

      {preview && (
        <div className="card card-pad">
          <div className="card-title">{t('အကြိုပြ — သွင်းမည့် layer များ')}</div>
          <p className="text-sm muted" style={{ marginTop: 4 }}>
            export: <b>{preview.export || '—'}</b> · layer {preview.sets.length} · {t('အရေအတွက်')} {preview.plots}
          </p>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>layer</th>
                    <th>{t('အမျိုးအစား')}</th>
                    <th>{t('အရေအတွက်')}</th>
                    <th>{t('အရောင်')}</th>
                    <th>zoom</th>
                    <th>label</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.sets.map((s) => (
                    <tr key={s.id}>
                      <td className="bold">{s.label}</td>
                      <td>{s.kind === 'plot' ? t('အကွက်') : t('နယ်နိမိတ်')}</td>
                      <td>{s.count}</td>
                      <td>
                        <span style={{ display: 'inline-block', width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border)', verticalAlign: 'middle', marginRight: 6, ...patternSwatchCss({ fill: s.style?.fill || 'transparent', fillStyle: s.style?.fillStyle }) }} />
                        <span className="muted text-xs">{s.style?.fill || '—'}</span>
                      </td>
                      <td className="text-xs muted">{zoomText(s)}</td>
                      <td className="text-xs muted">{s.labelField || '—'}{s.sampleLabel ? ` (${s.sampleLabel})` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
          </div>
          {!!(preview.warnings || []).length && (
            <ul className="text-xs muted" style={{ marginTop: 8 }}>
              {preview.warnings.map((w, i) => <li key={i}>⚠️ {w}</li>)}
            </ul>
          )}
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={apply}>{t('မြေပုံပေါ် သွင်းမည်')}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setPreview(null); setPending(null); }}>{t('မလုပ်တော့ပါ')}</button>
          </div>
        </div>
      )}

      {edit && (
        <div className="card card-pad">
          <div className="card-title">{t('Layer ချိန်ညှိရန်')} — {edit.id}</div>

          {/* နံပါတ် (label) တွင် ပြမည့် ကော်လံများ — Plot No · Ward · အကျယ် (Size) */}
          <div style={{ marginTop: 12 }}>
            <div className="text-sm bold">{t('အကွက်ပေါ်တွင် ပြမည့် ကော်လံများ')}</div>
            <div className="row" style={{ gap: 14, flexWrap: 'wrap', marginTop: 8 }}>
              {edit.fields.map((f) => (
                <label key={f.key} className="row text-sm" style={{ gap: 6, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={edit.labelFields.includes(f.key)}
                    onChange={(e) => toggleField(f.key, e.target.checked)}
                  />
                  <span>{fieldName(f.key)}</span>
                  {f.sample ? <span className="text-xs muted">({f.sample})</span> : null}
                </label>
              ))}
              {sizeOptions.map((o) => (
                <label key={o.key} className="row text-sm" style={{ gap: 6, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={edit.labelFields.includes(o.key)}
                    onChange={(e) => toggleField(o.key, e.target.checked)}
                  />
                  <span>{o.name}</span>
                  <span className="text-xs muted">({t('အကွက် polygon မှ တွက်')})</span>
                </label>
              ))}
            </div>
            <div className="text-sm" style={{ marginTop: 8 }}>
              {t('အကြိုပြ')}: <b>{labelPreview(edit) || t('ဗလာ — နံပါတ် မပြပါ')}</b>
              <span className="text-xs muted"> · {t('အကွက် နံပါတ် ရှေးဆုံး ပြရန် ရွေးထားသည့် အစီအစဉ်အတိုင်း')}</span>
            </div>
          </div>

          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginTop: 12 }}>
            <label className="text-sm">
              {t('အကွက် အရောင် (fill)')}
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(edit.fill) ? edit.fill : '#00ff06'} onChange={(e) => setEdit({ ...edit, fill: e.target.value })} style={{ width: '100%', height: 36, padding: 2 }} />
            </label>
            <label className="text-sm">
              {t('အဖြည့် ပုံစံ (QGIS Fill style)')}
              <span className="row" style={{ gap: 8, alignItems: 'center' }}>
                {/* အကြိုပြ — QGIS ကဲ့သို့ hatch/dense ပုံစံကို လေးထောင့်ကွက်ဖြင့် ပြ */}
                <span
                  aria-hidden="true"
                  style={{
                    flex: 'none', width: 34, height: 26, borderRadius: 6,
                    border: '1px solid var(--border)',
                    ...patternSwatchCss({ fill: edit.fill, fillStyle: edit.fillStyle }),
                  }}
                />
                <select className="input" value={edit.fillStyle} onChange={(e) => setEdit({ ...edit, fillStyle: e.target.value })}>
                  {FILL_PATTERNS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
              </span>
            </label>
            <label className="text-sm">
              {t('ဖျော့မှု (ဂြိုဟ်တု မြင်ရန်)')} — {Math.round(edit.fillOpacity * 100)}%
              <input type="range" min="0" max="1" step="0.05" value={edit.fillOpacity} onChange={(e) => setEdit({ ...edit, fillOpacity: Number(e.target.value) })} style={{ width: '100%' }} />
            </label>
            <label className="text-sm">
              {t('နယ်နိမိတ် အရောင် (stroke)')}
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(edit.stroke) ? edit.stroke : '#159615'} onChange={(e) => setEdit({ ...edit, stroke: e.target.value })} style={{ width: '100%', height: 36, padding: 2 }} />
            </label>
            <label className="text-sm">
              {t('နယ်နိမိတ် အထူ')}
              <input type="number" className="input" min="0.5" max="8" step="0.5" value={edit.weight} onChange={(e) => setEdit({ ...edit, weight: e.target.value })} />
            </label>
            <label className="text-sm">
              {t('နံပါတ် အရောင် (Plot No / Ward)')}
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(edit.labelColor) ? edit.labelColor : '#323232'} onChange={(e) => setEdit({ ...edit, labelColor: e.target.value })} style={{ width: '100%', height: 36, padding: 2 }} />
            </label>
            <label className="text-sm">
              {t('နံပါတ် အရွယ် (px)')}
              <input type="number" className="input" min="8" max="64" value={edit.labelPx} onChange={(e) => setEdit({ ...edit, labelPx: e.target.value })} />
            </label>
            <label className="text-sm">
              {t('နံပါတ် အနားလိုက် အရောင် (halo)')}
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(edit.haloColor) ? edit.haloColor : '#ffffff'} onChange={(e) => setEdit({ ...edit, haloColor: e.target.value })} style={{ width: '100%', height: 36, padding: 2 }} />
            </label>
            <label className="text-sm">
              {t('နံပါတ် အနားလိုက် အထူ (0 = ပိတ်)')}
              <input type="number" className="input" min="0" max="8" step="0.5" value={edit.haloWidth} onChange={(e) => setEdit({ ...edit, haloWidth: e.target.value })} />
            </label>
            <label className="text-sm">
              {t('Zoom အနိမ့်ဆုံး (ဗလာ = အကန့်အသတ်မရှိ)')}
              <input type="number" className="input" min="0" max="22" value={edit.minZoom} onChange={(e) => setEdit({ ...edit, minZoom: e.target.value })} placeholder="—" />
            </label>
            <label className="text-sm">
              {t('Zoom အမြင့်ဆုံး (ဗလာ = အကန့်အသတ်မရှိ)')}
              <input type="number" className="input" min="0" max="22" value={edit.maxZoom} onChange={(e) => setEdit({ ...edit, maxZoom: e.target.value })} placeholder="—" />
            </label>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveEdit}>{t('သိမ်းမည်')}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setEdit(null)}>{t('မလုပ်တော့ပါ')}</button>
          </div>
        </div>
      )}

      {/* 🎨 အုပ်စု တစ်ပြိုင်နက် — အကွက်/ရပ်ကွက် layer အားလုံးကို တစ်နေရာတည်းမှ ချိန်
          (layer တစ်ခုချင်း ဖွင့်၍ ချိန်ရသည့် အလုပ်ကို layer ၁၀ ခုအတွက် ၁၀ ကြိမ် လုပ်စရာ မလို) */}
      {sets.length > 0 && (
        <div className="card card-pad">
          <div className="card-title">{t('အားလုံးကို တစ်နေရာတည်းမှ ချိန်ညှိရန်')}</div>
          <p className="text-sm muted" style={{ marginTop: 4 }}>
            {t('layer တစ်ခုချင်း မဖွင့်ဘဲ — အကွက်/ရပ်ကွက် layer အားလုံးကို တစ်ကြိမ်တည်း အရောင်/ပုံစံ/နံပါတ် ချိန်နိုင်သည် (zoom မထိ)')}
          </p>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginTop: 10 }}>
            <label className="text-sm">
              {t('သက်ရောက်မည့် layer')}
              <select className="input" value={bulk.scope} onChange={(e) => setBulk({ ...bulk, scope: e.target.value })}>
                <option value="all">{`${t('layer အားလုံး')} (${scopeCount('all')})`}</option>
                <option value="plot">{`${t('အကွက် layer များ')} (${scopeCount('plot')})`}</option>
                <option value="area">{`${t('ရပ်ကွက် layer များ')} (${scopeCount('area')})`}</option>
              </select>
            </label>

            {bulkField('fill', t('အကွက် အရောင် (fill)'), (
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(bulk.fill) ? bulk.fill : '#22c55e'} onChange={(e) => setBulk({ ...bulk, fill: e.target.value })} style={{ width: '100%', height: 34, padding: 2 }} />
            ))}

            <label className="text-sm">
              {t('အဖြည့် ပုံစံ (QGIS Fill style)')}
              <span className="row" style={{ gap: 8, alignItems: 'center' }}>
                <span
                  aria-hidden="true"
                  style={{
                    flex: 'none', width: 34, height: 26, borderRadius: 6,
                    border: '1px solid var(--border)',
                    ...patternSwatchCss({ fill: bulk.fill, fillStyle: bulk.fillStyle || 'solid' }),
                  }}
                />
                <select className="input" value={bulk.fillStyle} onChange={(e) => setBulk({ ...bulk, fillStyle: e.target.value })}>
                  <option value="">{t('— မထိ (မပြောင်း) —')}</option>
                  {FILL_PATTERNS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                </select>
              </span>
            </label>

            {bulkField('fillOpacity', `${t('ဖျော့မှု (ဂြိုဟ်တု မြင်ရန်)')} — ${bulk.fillOpacity}%`, (
              <input type="range" min="0" max="100" step="5" value={bulk.fillOpacity} onChange={(e) => setBulk({ ...bulk, fillOpacity: e.target.value })} style={{ width: '100%' }} />
            ))}

            {bulkField('stroke', t('နယ်နိမိတ် အရောင် (stroke)'), (
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(bulk.stroke) ? bulk.stroke : '#15803d'} onChange={(e) => setBulk({ ...bulk, stroke: e.target.value })} style={{ width: '100%', height: 34, padding: 2 }} />
            ))}

            {bulkField('weight', t('နယ်နိမိတ် အထူ'), (
              <input type="number" className="input" min="0.5" max="8" step="0.5" value={bulk.weight} onChange={(e) => setBulk({ ...bulk, weight: e.target.value })} />
            ))}

            {bulkField('labelColor', t('နံပါတ် အရောင် (Plot No / Ward)'), (
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(bulk.labelColor) ? bulk.labelColor : '#323232'} onChange={(e) => setBulk({ ...bulk, labelColor: e.target.value })} style={{ width: '100%', height: 34, padding: 2 }} />
            ))}

            {bulkField('labelPx', t('နံပါတ် အရွယ် (px)'), (
              <input type="number" className="input" min="8" max="64" value={bulk.labelPx} onChange={(e) => setBulk({ ...bulk, labelPx: e.target.value })} />
            ))}

            {bulkField('halo', t('နံပါတ် အနားလိုက် (halo)'), (
              <span className="row" style={{ gap: 8, alignItems: 'center' }}>
                <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(bulk.haloColor) ? bulk.haloColor : '#ffffff'} onChange={(e) => setBulk({ ...bulk, haloColor: e.target.value })} style={{ width: '60%', height: 34, padding: 2 }} />
                <input type="number" className="input" min="0" max="8" step="0.5" title={t('နံပါတ် အနားလိုက် အထူ (0 = ပိတ်)')} value={bulk.haloWidth} onChange={(e) => setBulk({ ...bulk, haloWidth: e.target.value })} style={{ width: '38%' }} />
              </span>
            ))}
          </div>
          <div className="row" style={{ gap: 8, marginTop: 12, alignItems: 'center' }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveBulk}>{t('အားလုံး ချိန်ညှိမည်')}</button>
            <span className="text-xs muted">{t('checkbox မထားသည့် အချက်များကို မပြောင်းပါ')}</span>
          </div>
          {bulkMsg && (
            <p className="text-sm" style={{ marginTop: 8, color: bulkMsg.kind === 'err' ? 'var(--danger)' : 'var(--brand)' }}>
              {bulkMsg.text}
            </p>
          )}
        </div>
      )}

      <div className="card card-pad">
        <div className="row-between">
          <div className="card-title">{t('တင်ထားသည့် QGIS layer များ')}</div>
          {sets.length > 0 && (
            <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={clearAll}>{t('အားလုံး ဖျက်ရန်')}</button>
          )}
        </div>
        {!sets.length ? (
          <p className="text-sm muted" style={{ marginTop: 4 }}>
            {t('တင်ထားသည့် layer မရှိပါ — မြေပုံပေါ်တွင် build-time bundle (ရှိလျှင်) ကိုသာ ပြသည်')}
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>layer</th>
                    <th>{t('အမျိုးအစား')}</th>
                    <th>{t('အရေအတွက်')}</th>
                    <th>{t('အရောင်')}</th>
                    <th>zoom</th>
                    <th>{t('ရင်းမြစ်')}</th>
                    <th>{t('လုပ်ဆောင်ချက်')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sets.map((s) => (
                    <tr key={s.id}>
                      <td className="bold">
                        {s.label}
                        <div className="text-xs muted">{s.id}</div>
                        <div className="text-xs muted">🏷 {labelColsText(s)}</div>
                      </td>
                      <td>{s.kind === 'plot' ? t('အကွက်') : t('နယ်နိမိတ်')}</td>
                      <td>{s.count}</td>
                      <td>
                        <span style={{ display: 'inline-block', width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border)', opacity: s.style?.fillOpacity != null ? Number(s.style.fillOpacity) : 1, verticalAlign: 'middle', marginRight: 6, ...patternSwatchCss({ fill: s.style?.fill || 'transparent', fillStyle: s.style?.fillStyle }) }} />
                        <span className="text-xs muted" style={{ verticalAlign: 'middle' }}>{colorText(s)}</span>
                      </td>
                      <td className="text-xs muted">{zoomText(s)}</td>
                      <td className="text-xs muted">
                        {s.source?.export || '—'}{s.source?.by ? ` · ${s.source.by}` : ''}
                        {s.updatedAt ? <div>{fmtDateTime(s.updatedAt)}</div> : null}
                      </td>
                      <td>
                        <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => openEdit(s)}>{t('ချိန်ညှိရန်')}</button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => del(s.id)}>{t('ဖျက်ရန်')}</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
