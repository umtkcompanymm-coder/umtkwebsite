import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDateTime } from '../api.js';
import { useLang } from '../context/LangContext.jsx';
import { useConfirm } from './ConfirmDialog.jsx';
import { isPlotKey, labelWeightOf, normalizeLot, SELECT_COLOR_DEFAULT, selectColorOf, SELECT_STYLES, selectStyleOf, SIZE_KEYS, splitColor } from '../lib/plots.js';
import { FILL_PATTERNS, isFillPattern, patternLabel, patternSwatchCss } from '../lib/plotPatterns.js';
import { compareExports } from '../lib/exportDiff.js';
import {
  buildManifest, cancelImportSession, commitImportSession, fetchSession, forgetSession,
  openImportSession, pushParts, recallSession, rememberSession,
} from '../lib/resumableImport.js';
import TableMoreHint from './TableMoreHint.jsx';
import UploadProgress from './UploadProgress.jsx';
import QgisFolderModal from './QgisFolderModal.jsx';

/** ဖိုင် အရွယ်အစား ဖတ်ရလွယ်စွာ — MediaUploader နှင့် တူညီသည့် ပုံစံ */
const fmtMB = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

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
  // ပိုပြီး ပေါ့ပါးအောင် — မလိုအပ်သော ဖိုင်များကို ဖယ်ရှား
  const skipExt = /\.(png|jpg|jpeg|gif|svg|webp|bmp|ico|woff|woff2|ttf|otf|eot|mp4|webm|avi|pdf|doc|docx|txt|md|map)$/i;
  const skipDir = /(^|\/)(images?|img|icons?|assets|fonts?|webfonts|markers?|legend|plugins?|css|js\/libs?|vendor|node_modules|__pycache__)/i;
  let filtered = parts.filter((p) => {
    const rel = p[2] || p[1]?.name || '';
    if (skipExt.test(rel)) return false;
    if (skipDir.test(rel)) return false;
    return true;
  });
  // ⚠️ `filtered` မှ မယူရ — skipDir တွင် `css` ပါသဖြင့် qgis2web.css သည် အရင် ဖယ်ခံရပြီးသား
  // ဖြစ်သည်။ ထို css ကို မြေပုံ style အတွက် လိုအပ်သဖြင့် **မူလ parts** ထဲမှ တိုက်ရိုက် ရွေးသည်
  const want = parts.filter((p) => /(^|\/)(layers|data|styles)\/[^/]+\.(js|json|geojson)$/i.test(p[2] || p[1]?.name || '')
    || /(^|\/)index\.html$/i.test(p[2] || p[1]?.name || '')
    || /(^|\/)qgis2web\.css$/i.test(p[2] || p[1]?.name || ''));
  if (want.length) return want;
  return filtered.filter((p) => /\.(js|geojson|json|css|html)$/i.test(p[1].name)
    && !/(^|\/)(js|css|images|legend|markers|webfonts|plugins|fonts)\//i.test(p[2]));
}

/**
 * 🎨 **Ward (ရပ်ကွက်) ↔ အကွက် (Plot) ခွဲထားသည့်** အသင့် ပုံစံများ —
 * `PATCH /api/plots/style` သို့ scope အလိုက် တိုက်ရိုက် ပို့သည် (checkbox မလို)။
 *
 *  · `plot` — အနီ solid (နံပါတ် မြင်ရန်) · နယ်နိမိတ် အဖြူ ပါးပါး
 *  · `area` — အပြာ solid ဖျော့ဖျော့ · နယ်နိမိတ် **အပြာ လင်း** (ထူ 3)
 *
 *  🌍 ဂြိုဟ်တု မြေပုံပေါ်တွင် စမ်းကြည့်၍ ညှိထားသည့် တန်ဖိုးများ —
 *    · ဖျော့မှု **30%** — ဂြိုဟ်တု အရောင်/အရိပ် (တောင်၊ လမ်း၊ အဆောက်အအုံ) ကို
 *      ဖုံးမသွားဘဲ ရပ်ကွက် နယ်မြေကို ရှင်းရှင်းလင်းလင်း မြင်ရသည် (0.6+ လျှင် ဂြိုဟ်တု ပျောက်သည်)
 *    · နယ်နိမိတ် **#0ea5e9** (ယခင် #0b5fa5) — အနက် ရောင် အပြာ သည် ဂြိုဟ်တု၏
 *      အစိမ်းရင့်/တောင်/အရိပ် ပေါ်တွင် လုံးဝ မမြင်ရသလောက် ဖြစ်ခဲ့သည်; အလင်း အပြာဖြင့်
 *      နယ်နိမိတ် ထင်ရှားစေသည် (မြေပုံ အဖြူ/မီးခိုး street base ပေါ်တွင်လည်း မြင်ရဆဲ)
 *    · အထူ **3** — ဂြိုဟ်တု၏ အသေးစိတ် အရောင်များထဲတွင် 2px သည် ရောသွားသဖြင့် ၃
 *    ⚠️ hatch/dense ပုံစံ (မျဉ်းစောင်း · အစက်) သုံးလျှင် Ward အတွင်း အကွက် ဘောင်လို
 *    block/hatch များ မြင်ရသဖြင့် ("အကွက်ဘောင်ပြနေတယ်" ထင်ရသည်) — solid သာ သုံးသည်။
 *
 * အဘယ်ကြောင့် လိုသည်: အရောင် ချိန်သည့်အခါ scope = "layer အားလုံး" ဖြစ်နေလျှင်
 * ရပ်ကွက် (Ward) layer များပါ အနီ ဖြစ်သွား၍ Ward နှင့် အကွက် မခွဲနိုင်တော့ပါ —
 * ဤ preset ဖြင့် တစ်ချက် နှိပ်၍ ပြန်ခွဲနိုင်သည် (ရပ်ကွက် = အပြာ မျဉ်းစောင်း · အကွက် = အနီ)။
 */
export const STYLE_PRESETS = {
  plot: { fill: '#ff0000', fillStyle: 'solid', fillOpacity: 0.66, stroke: '#ffffff', weight: 1 },
  area: { fill: '#1b9bff', fillStyle: 'solid', fillOpacity: 0.3, stroke: '#0ea5e9', weight: 3 },
};

/**
 * 🎨 layer (set) ၏ **လက်ရှိ** style → ဖောင် တန်ဖိုးများ (layer တစ်ခုချင်း ဖောင်နှင့်
 * အုပ်စု ဖောင် နှစ်ခုလုံး ဤတစ်နေရာတည်းမှ ယူသည် — တန်ဖိုး မကိုက်ညီမှု မဖြစ်စေရ)။
 * QGIS ၏ `rgba()` ကို hex + alpha အဖြစ် ခွဲသည် — သို့မဟုတ် ဖျော့မှု (alpha) ပျောက်၍
 * နံပါတ် တစ်ခုတည်း ချိန်ရုံဖြင့်ပင် အရောင် တောင်းတင်း ဖြစ်သွားမည်။
 * @param {object} s layer set (`GET /api/plots` ၏ sets[i])
 */
export function styleOfSet(s) {
  const fill = splitColor(s?.style?.fill || '#00ff06');
  const stroke = splitColor(s?.style?.stroke || '#159615');
  const label = splitColor(s?.style?.labelColor || '#323232');
  return {
    fill: fill.hex || '#00ff06',
    // ဖျော့မှု — Admin သတ်မှတ်ထားလျှင် ထို တန်ဖိုး · မဟုတ်လျှင် fill ထဲက alpha (ရှိလျှင်)
    fillOpacity: s?.style?.fillOpacity != null ? Number(s.style.fillOpacity) : (fill.alpha ?? 1),
    // 🖌 အဖြည့် ပုံစံ (QGIS Fill style) — မရှိ/မမှန်လျှင် 'solid'
    fillStyle: isFillPattern(s?.style?.fillStyle) ? s.style.fillStyle : 'solid',
    stroke: stroke.hex || '#159615',
    weight: s?.style?.weight != null ? Number(s.style.weight) : 1,
    labelColor: label.hex || '#323232',
    labelPx: s?.style?.labelPx != null ? Number(s.style.labelPx) : 13,
    // 🖋 နံပါတ် အထူ (font-weight) — မရှိ = '' (CSS ၏ မူလ အတိုင်း — select ၏ value သည် string ဖြစ်ရမည်)
    labelWeight: labelWeightOf(s?.style?.labelWeight) ?? '',
    haloColor: s?.style?.haloColor || '',
    haloWidth: s?.style?.haloWidth != null ? Number(s.style.haloWidth) : (s?.style?.haloColor ? 1 : 0),
    // 🎨 ရွေးချယ်မှု အရောင် — ရှာဖွေရေးတွင် အကွက်ကို ဘောင်ခတ်သည့် အရောင် (`<input type="color">`
    // အတွက် #rrggbb လိုသဖြင့် selectColorOf က rgba → hex ပြောင်းပြီး၊ မရှိလျှင် ပုံသေ)
    selectColor: selectColorOf(s),
    // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — မရှိလျှင် 'dash' (ယခင် အတိုင်း)
    selectStyle: selectStyleOf(s),
  };
}

/** styleOfSet ၏ ထည့်စဉ်းစားရမည့် field များ (အုပ်စု ဖောင် အတွက်) */
const BULK_VALUE_FIELDS = ['fill', 'fillOpacity', 'stroke', 'weight', 'labelColor', 'labelPx', 'labelWeight', 'haloWidth', 'selectColor', 'selectStyle'];

/**
 * 🖋 နံပါတ် အထူ — font-weight အဆင့်များ (UI တွင် အမည်ဖြင့် ပြရန် · တန်ဖိုးသည်
 * `lib/plots.js` ၏ LABEL_WEIGHTS / server ၏ plotStylePatch LABEL_WEIGHTS နှင့် တူရမည်)။
 * နံပါတ်များသည် အင်္ဂလိပ် ဂဏန်း ဖြစ်သဖြင့် font-weight က အထူကို တကယ် ပြောင်းသည်
 * (Open Sans ကဲ့သို့ font တွင် 300–800 အထိ ရှိသည်)။
 * ⚠️ `''` = မသတ်မှတ် — CSS မူလ (`.plot-label` 600 · `.plot-label-area` 800) အတိုင်း ထားသည်။
 */
export const LABEL_WEIGHT_OPTIONS = [
  { value: '', label: 'မူလ (အတိုင်း)' },
  { value: 400, label: 'ပါးလွှာ' },
  { value: 500, label: 'အလယ်အလတ်' },
  { value: 600, label: 'ထူ' },
  { value: 700, label: 'အလွန်ထူ' },
  { value: 800, label: 'အထူဆုံး' },
];

/**
 * 🎨 scope (`plot` | `area` | `all`) အတွက် **လက်ရှိ** layer များ၏ တန်ဖိုးများကို
 * အုပ်စု ဖောင် (bulk) အဖြစ် ပြန်သည်။
 *
 * ⚠️ မူလ အခြေအနေ (bug): အုပ်စု ဖောင်တွင် `#22c55e` ကဲ့သို့ ပုံသေ (default) အရောင်များသာ
 * ပြသဖြင့် — လက်ရှိ အရောင်နှင့် တူသည့် တန်ဖိုးကို ချိန်လိုလျှင်ပင် အရောင်/ဖျော့မှု/နယ်နိမိတ်
 * အားလုံးကို ပြန်ရွေးနေရသည် ("တစ်ခု ချိန်ရန် အကုန် ပြန်ရွေး")။
 * @param {string} scope `plot` | `area` | `all`
 * @param {Array<object>} list `GET /api/plots` ၏ sets
 * @returns {object|null} `{ fill, fillOpacity(%), stroke, weight, labelColor, labelPx, haloColor,
 *                         haloWidth, mixed:[field] }` · layer မရှိလျှင် null
 */
export function bulkFromScopeStyle(scope, list) {
  const use = (list || []).filter((s) => scope === 'all' || s.kind === scope);
  if (!use.length) return null;
  const styles = use.map(styleOfSet);
  const first = styles[0];
  return {
    fill: first.fill,
    fillOpacity: Math.round(first.fillOpacity * 100),
    stroke: first.stroke,
    weight: first.weight,
    labelColor: first.labelColor,
    labelPx: first.labelPx,
    labelWeight: first.labelWeight,
    haloColor: first.haloColor || '#ffffff',
    haloWidth: first.haloWidth,
    selectColor: first.selectColor,
    // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ — “ထိ” checkbox ထားမှ ပို့ (မထားလျှင် လက်ရှိ ကျန်)
    selectStyle: first.selectStyle,
    // ရွေးထားသည့် layer များ၏ တန်ဖိုး မတူသည့် field များ (scope = အားလုံး တွင် Ward/အကွက် မတူသည်မှာ ပုံမှန်)
    mixed: BULK_VALUE_FIELDS.filter((k) => styles.some((x) => String(x[k]) !== String(first[k]))),
  };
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
  // 🖋 နံပါတ် အထူ — 'ထိ' ထားမှ ပို့ · '' (မူလ) လျှင် `null` = ဖျက် (CSS မူလ ပြန်ရောက်)
  if (b.labelWeightOn) body.labelWeight = b.labelWeight === '' || b.labelWeight == null ? null : Number(b.labelWeight);
  // halo — အရောင် ဗလာ (သို့) အထူ 0 → server က ဖျက် (နားလိုက် မပြ = '0')
  if (b.haloOn) {
    body.haloColor = Number(b.haloWidth) > 0 ? (b.haloColor || '#ffffff') : '';
    body.haloWidth = Number(b.haloWidth) || 0;
  }  // 🎨 ရွေးချယ်မှု အရောင် — ရှာဖွေရေး တွင် အကွက် ဘောင်ခတ်သည့် အရောင်
  if (b.selectColorOn) body.selectColor = b.selectColor;
  // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type) — '' = ဖျက် (မူလ dash ပြန်ရောက်)
  if (b.selectStyleOn) body.selectStyle = b.selectStyle || '';
  return body;
}

export default function QgisImportPanel({ onImported }) {
  const { t } = useLang();
  const confirm = useConfirm();
  const zipRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  // 📂 ဖိုဒါ ရွေးချယ်မှု popup — browser dialog မဟုတ်ဘဲ အက်ပ်၏ modern popup (2026-11-12)
  const [folderModal, setFolderModal] = useState(false); // drop zone ပေါ်တွင် ဖိုင် ဆွဲနေသည့် အခြေ
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(null); // 📤 { phase: 'upload'|'parse'|'save', pct, loaded, total, n }
  const [logs, setLogs] = useState([]); // 🗺 import မှတ်တမ်း (rollback ရနိုင်သည့် snapshot များ)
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
    labelWeight: '', labelWeightOn: false,
    haloColor: '#ffffff', haloWidth: 2, haloOn: false,
    // 🎨 ရွေးချယ်မှု အရောင် — ရှာဖွေရေး ရလဒ်ကို ဘောင်ခတ်သည့် အရောင် (ပုံသေ အနီ)
    selectColor: SELECT_COLOR_DEFAULT, selectColorOn: false,
    // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style)
    selectStyle: 'dash', selectStyleOn: false,
  });
  const [bulkMsg, setBulkMsg] = useState(null);
  const bulkMsgRef = useRef(null);
  // ⚠️ အုပ်စု ချိန်ညှိမှု၏ အမှား/အောင်မြင်မှု ပေါ်လာလျှင် မြင်ရသည့် နေရာသို့ ဆွဲချ
  // (ဖောင်သည် ရှည်သဖြင့် ခလုတ် နှိပ်ပြီး ရလဒ်ကို လွတ်မသွားစေရ — 2026-10-06 တိုင်ချက်)
  useEffect(() => {
    // ⚠️ `scrollIntoView` မရသော ပတ်ဝန်းကျင် (jsdom — test) တွင် ချော်၍ မကျစေရ (optional call)
    if (bulkMsg) bulkMsgRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [bulkMsg]);
  const [editMsg, setEditMsg] = useState(null); // ✏️ layer တစ်ခုချင်း သိမ်းမှု အမှား (ဖောင် အတွင်းမှာတင် ပြရန်)
  // 🎨 အရောင် ရွေးချယ်မှု — အသစ် တင်လျှင် APP မှာ ချိန်ထားသည့် အရောင် ဆက်သုံး ('app' · ပုံသေ)
  // (သို့) QGIS export ထဲက အရောင် အတိုင်း ပြောင်း ('qgis') — အကြိုပြ ကဒ်တွင် ရွေးသည်
  const [styleFrom, setStyleFrom] = useState('app');
  // 🔍 zoom ရွေးချယ်မှု — အသစ် တင်လျှင် APP မှာ ချိန်ထားသည့် zoom ဆက်သုံး ('app' · ပုံသေ)
  // (သို့) QGIS export zoom အတိုင်း ပြောင်း ('qgis') — အကြိုပြ ကဒ်တွင် ရွေးသည် (styleFrom နှင့် အလားတူ)
  const [zoomFrom, setZoomFrom] = useState('app');

  const load = async () => {
    try {
      const res = await api.get('/api/plots');
      setSets(res.sets || []);
    } catch { /* ခွင့်မရှိ/cold start — စာရင်း မပြ */ }
    try {
      const lg = await api.get('/api/plots/import-log');
      setLogs(lg.items || []);
    } catch { /* ဇယား မရှိသေး — မှတ်တမ်း မပြ */ }
  };
  useEffect(() => { load(); }, []);

  /** 🎨 scope ရွေး/ပြောင်း (သို့) layer စာရင်း refresh တိုင်း — ထို layer များ၏ **လက်ရှိ**
   *  အရောင်/ဖျော့မှု/နယ်နိမိတ် ကို အုပ်စု ဖောင် ထဲ ဖြည့်သည်။ "ထိ" checkbox များကို
   *  မထိပါ — စစ်ထားသည့် field သာ ပြောင်းမည် (တစ်ခု ချိန်ရန် ကျန်တာ ပြန်ရွေးစရာ မလို) */
  useEffect(() => {
    const pref = bulkFromScopeStyle(bulk.scope, sets);
    if (pref) setBulk((cur) => ({ ...cur, ...pref }));
  }, [sets, bulk.scope]);

/** preview သည် ဒေတာမပြောင်းလဲပါ — password အတည်ပြုချက် မလို (Properties import နှင့် တူ)
 *  📤 XHR upload progress — ဖိုဒါ ကြီး (ဖိုင် ရာထောင်) များ တင်နေစဉ် % အမှန်တကယ် ပြရန် */
  const post = async (parts, dry, onProgress, over = {}) => {
    const form = new FormData();
    // parts = [[field, File, filename?]] — filename သည် folder upload ၏ နှိုင်းရ path (layers/…js)
    for (const [k, v, fname] of parts) form.append(k, v, fname);
    if (dry) form.append('dry', '1');
    // 🎨 အရောင် ရွေးချယ်မှု — preview နှင့် အမှန် တင်ခြင်း နှစ်ခုလုံးတွင် ပို့ (server က preview
    // အတွင်း **တကယ် သိမ်းမည့် style** ပြနေဖို့လိုသည် — styleFrom='app' ဖြစ်လျှင် ယခင် style)
    form.append('styleFrom', over.styleFrom || styleFrom);
    form.append('zoomFrom', over.zoomFrom || zoomFrom); // 🔍 zoom ရွေးချယ်မှု — styleFrom နှင့် အလားတူ (2026-10-07)
    return api.uploadProgress('/api/plots/import', form, onProgress, dry ? { skipGuard: true } : {});
  };

  // ---------------- 📡 ပြန်စနိုင်သည့် တင်ပို့မှု (resumable) ----------------
  //  · session — ဆာဗာပေါ်တွင် အပိုင်းလိုက် သိမ်းထားသည့် တင်ပို့မှု တစ်ခု ({ id, manifest })
  //  · resume — အင်တာနက် ပြတ်ကျ၍ ရပ်လိုက်ရသည့် အခြေအနေ (UI တွင် "ပြန်စမည်" ပြ)
  const [session, setSession] = useState(null);
  const [resume, setResume] = useState(null);
  // ဆာဗာ အဟောင်း (session API မရှိ) ဖြစ်လျှင် မူလ multipart လမ်းသို့ တစ်ခါတည်း ပြောင်း
  const [legacyUpload, setLegacyUpload] = useState(false);
  const pendingRef = useRef(null); // နောက်ဆုံး ရွေးထားသည့် ဖိုင် အစိတ်အပိုင်းများ (resume/apply အတွက်)
  // 🎨 လက်ရှိ အကြိုပြ ဇယား သည် မည်သည့် ရွေးချယ်မှု (styleFrom|zoomFrom) ဖြင့် တွက်ထားသည်
  const previewKeyRef = useRef('');

  /** session ရွေး — localStorage မှတ်ထားသည့် session ကို ဆက်ရှိသေး (hash တူ) လျှင် ပြန်သုံး */
  const ensureSession = async (parts) => {
    const manifest = buildManifest(parts);
    const stored = recallSession(manifest);
    if (stored) {
      const alive = await fetchSession(stored.id).catch(() => null);
      if (alive && alive.hash === manifest.hash) return { manifest, sess: alive };
      forgetSession();
    }
    const fresh = await openImportSession(manifest);
    rememberSession({ id: fresh.id, kind: manifest.kind, name: manifest.name, hash: manifest.hash });
    return { manifest, sess: fresh };
  };

  /**
   * ဖိုင်များ တင် — **ကျန်သည့် အပိုင်းများသာ** (တင်ပြီးသားများကို ကျော်)။
   * ⚠️ အမှား ပစ်မည် မဟုတ် — မအောင်မြင်လျှင် `resume` state ကို ဖြည့်၍ UI မှ ပြန်စနိုင်ရန်။
   */
  const uploadParts = async (parts, { manifest: m, sess } = {}) => {
    if (legacyUpload) {
      const res = await post(parts, true, ({ loaded, total, pct }) => {
        setProg({ phase: pct >= 100 ? 'parse' : 'upload', pct, loaded, total, n: parts.length });
      });
      return { ok: true, result: res, legacy: true };
    }
    let ctx = m && sess ? { manifest: m, sess } : await ensureSession(parts);
    setSession({ id: ctx.sess.id, manifest: ctx.manifest });
    const onProgress = ({ pct, loaded, total, part, parts: n }) => setProg({
      phase: pct >= 100 ? 'parse' : 'upload', pct, loaded, total, n: part, totalParts: n,
    });
    const onAttempt = ({ attempt, attempts, itemIndex }) => setProg((cur) => ({
      ...(cur || {}), phase: 'retry', attempt, attempts, itemIndex,
    }));

    let out = await pushParts({
      sessionId: ctx.sess.id,
      manifest: ctx.manifest,
      received: ctx.sess.received || [],
      onProgress,
      onAttempt,
    });
    // session သက်တမ်းကုန်သွားလျှင် (410) — အပိုင်း အသစ်များဖြင့် အစမှ ပြန်စ (တစ်ခါသာ ကြိုးစား)
    if (!out.ok && out.expired) {
      forgetSession();
      setSession(null);
      try {
        ctx = await ensureSession(parts);
        setSession({ id: ctx.sess.id, manifest: ctx.manifest });
        out = await pushParts({ sessionId: ctx.sess.id, manifest: ctx.manifest, received: [], onProgress, onAttempt });
      } catch (e) {
        setMsg({ kind: 'err', text: e.message });
        return { ok: false };
      }
    }
    if (!out.ok) {
      // 🛑 အင်တာနက် ပြတ် — session နှင့် တင်ပြီးသား အပိုင်းများ ဆာဗာပေါ်တွင် ကျန်နေသည်
      setResume({
        message: out.message || t('ဆက်သွယ်မှု ပြတ်သွားသည် — တင်ပြီးသားများ ဆာဗာပေါ်တွင် သိမ်းထားသည်'),
        received: out.received?.length || 0,
        parts: ctx.manifest.items.length,
      });
      return { ok: false, error: out.error, message: out.message };
    }
    setResume(null);
    return { ok: true, sessionId: ctx.sess.id, manifest: ctx.manifest };
  };

  /** ဖိုင် ရွေးပြီးတိုင်း — အရင် preview (DB မထိ) · 📤 တင်နေစဉ် % ပြ */
  const run = async (parts) => {
    setBusy(true);
    setMsg(null);
    setPreview(null);
    setPending(null);
    setResume(null);
    pendingRef.current = parts;
    setProg({ phase: 'upload', pct: 0, loaded: 0, total: 0, n: parts.length, totalParts: 0 });
    try {
      let res;
      try {
        const up = await uploadParts(parts);
        if (!up.ok) {
          // ပြတ်သွားသည် — အမှား အကွက် မပြတော့ (resume အကွက်က ပို၍ ရှင်းသည် · နှစ်လိုင်း မထပ်စေရ)
          if (!up.message) setMsg({ kind: 'err', text: t('ဆက်သွယ်မှု ပြတ်သွားသည် — ပြန်စနိုင်သည်') });
          return;
        }
        if (up.legacy) { res = up.result; } else {
          setProg((cur) => ({ ...(cur || {}), phase: 'parse', pct: 100 }));
          res = await commitImportSession(up.sessionId, { dry: true, styleFrom, zoomFrom });
        }
      } catch (e) {
        // ဆာဗာ အဟောင်း (session API မရှိ) → မူလ လမ်းသို့ ဆင်း (အသုံးပြုသူ အနှောင့်အယှက် မဖြစ်စေရ)
        if (e?.status === 404 && !legacyUpload) {
          setLegacyUpload(true);
          const retry = await post(parts, true, ({ loaded, total, pct }) => {
            setProg({ phase: pct >= 100 ? 'parse' : 'upload', pct, loaded, total, n: parts.length });
          });
          res = retry;
        } else {
          throw e;
        }
      }
      setPreview(res);
      previewKeyRef.current = `${styleFrom}|${zoomFrom}`; // 🎨 ဤ အကြိုပြ သည် လက်ရှိ ရွေးချယ်မှု အတိုင်း
      setPending(parts);
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
      setProg(null);
    }
  };

  /**
   * 🎨 APP/QGIS (အရောင် · zoom) ခလုတ် ပြောင်းတိုင်း **အကြိုပြ ဇယားကို ပြန်တွက်**သည်။
   * မလုပ်လျှင် ဇယားက ယခင် ရွေးချယ်မှု၏ အရောင်/zoom ကို ပြထားသဖြင့် “APP ရွေးထားပေမယ့် QGIS အရောင်”
   * ဟု ထင်ရသည် (2026-11-12)။ ဖိုင် ပြန်မတင်ဘဲ session မှ dry preview ကို ပြန်ခေါ်သည်။
   */
  const refreshPreview = async (next = {}) => {
    const nextStyle = next.styleFrom || styleFrom;
    const nextZoom = next.zoomFrom || zoomFrom;
    if (!preview || busy) return;
    const key = `${nextStyle}|${nextZoom}`;
    if (previewKeyRef.current === key) return;
    setBusy(true);
    try {
      let res = null;
      if (session?.id) {
        try {
          res = await commitImportSession(session.id, { dry: true, styleFrom: nextStyle, zoomFrom: nextZoom });
        } catch (e) {
          // session သက်တမ်းကုန်/မရှိတော့ → အောက်က (ဖိုင် ပြန်တင်) လမ်းသို့ ကျ
          if (e?.status !== 404 && e?.status !== 410) throw e;
        }
      }
      if (!res && pendingRef.current) {
        res = await post(pendingRef.current, true, null, { styleFrom: nextStyle, zoomFrom: nextZoom });
      }
      if (res) {
        previewKeyRef.current = key;
        setPreview(res);
      }
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  /** 🔁 ပြန်စမည် — ကျန်သည့် အပိုင်းများသာ တင် (ဖိုင် ပြန်ရွေးစရာ မ လို) */
  const resumeUpload = async () => {
    const parts = pendingRef.current;
    if (!parts || busy) return;
    setResume(null);
    await run(parts);
  };

  /** 🗑 အစမှ ပြန်စမည် — session ကို ပယ်၍ ဖိုင်များကို အစမှ တင် */
  const restartUpload = async (e) => {
    e?.stopPropagation?.();
    const parts = pendingRef.current;
    if (!parts || busy) return;
    const id = session?.id;
    forgetSession();
    setSession(null);
    await cancelImportSession(id);
    setResume(null);
    await run(parts);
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
    if (busy) return false;
    let all = [];
    let readFail = false;
    try { all = await partsFromDrop(e.dataTransfer?.items); } catch { readFail = true; all = []; }
    // ⚠️ ဖတ်၍ မရလျှင် တိတ်ဆိတ်စွာ မရပ်ရ — အကြောင်းရင်း ပြမည် (popup ထဲတွင်လည်း ပြသည်)
    if (!all.length) {
      setMsg({ kind: 'err', text: t(readFail
        ? 'ဆွဲထည့်လိုက်သည့် ဖိုဒါ/ဖိုင်ကို ဖတ်၍ မရပါ — 📂 ဖိုဒါ ရွေးရန် ခလုတ်ကို သုံးပါ (သို့) zip လုပ်၍ တင်ပါ'
        : 'ဖိုင် မတွေ့ပါ — QGIS export ဖိုဒါ (သို့) zip ဖိုင်ကို ဆွဲထည့်ပါ') });
      return false;
    }
    if (all.length === 1 && /\.zip$/i.test(all[0][2])) { await run([['file', all[0][1]]]); return true; }
    const use = filterParts(all);
    if (!use.length) {
      setMsg({ kind: 'err', text: t('QGIS export ဖိုဒါကို ရွေးပါ — layers/styles ဖိုင် မတွေ့ပါ') });
      return false;
    }
    await run(use);
    return true;
  };

  /**
   * 📂 `webkitdirectory` input မှ ရွေးလိုက်သည့် ဖိုဒါ ဖိုင်များ → parts အဖြစ် ပြောင်း၍ တိုက်ရိုက် တင်
   * (ဖိုဒါ ရွေးချယ်မှု — ဆွဲထည့်ရုံသာ ရှိခဲ့သဖြင့် “ဖိုဒါ ရွေးလို့ မ ရ” ဖြစ်ခဲ့သည် · 2026-11-16)
   * @returns {Promise<boolean>} အောင်မြင်လျှင် true (popup ကို ပိတ်ရန်)
   */
  const handleFolderFiles = async (fileList) => {
    if (busy) return false;
    const files = [...(fileList || [])];
    if (!files.length) return false;
    const parts = files.map((f) => ['files', f, f.webkitRelativePath || f.name]);
    const use = filterParts(parts);
    if (!use.length) {
      setMsg({ kind: 'err', text: t('QGIS export ဖိုဒါကို ရွေးပါ — layers/styles ဖိုင် မတွေ့ပါ') });
      return false;
    }
    await run(use);
    return true;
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

  const apply = async () => {
    if (!pending) return;
    setBusy(true);
    setMsg(null);
    setResume(null);
    setProg({ phase: 'upload', pct: 0, loaded: 0, total: 0, n: pending.length, totalParts: 0 });
    try {
      // 📡 session လမ်း — တင်ပြီးသား အပိုင်းများကို ဆာဗာမှ စု၍ သွင်းသည် (**ဖိုင် ပြန်မတင်**)
      // မူလက payload ကို အကြိုပြ/သွင်း နှစ်ကြိမ် တင်ရသဖြင့် ဒုတိယအကြိမ်တွင်လည်း အင်တာနက်
      // ပြတ်လျှင် အလုပ်ဆုံးရှုံးသည် — ထို အခြေအနေကို ဤလမ်းက မဖြစ်စေရ။
      let res = null;
      if (!legacyUpload && session?.id) {
        setProg((cur) => ({ ...(cur || {}), phase: 'save', pct: 100 }));
        try {
          res = await commitImportSession(session.id, { dry: false, styleFrom, zoomFrom });
          forgetSession();
          setSession(null);
        } catch (e) {
          // ⚠️ session သက်တမ်းကုန်/မရှိတော့ (404/410) — အပိုင်းများ ပြန်တင်၍ ထပ်စမ်း (ဒုတိယ အလွှာ)
          if (e?.status !== 404 && e?.status !== 410) throw e;
          setSession(null);
          forgetSession();
        }
      }
      if (!res) {
        res = await post(pending, false, ({ loaded, total, pct }) => {
          setProg({ phase: pct >= 100 ? 'save' : 'upload', pct, loaded, total, n: pending.length });
        });
      }
      setMsg({ kind: 'ok', text: `${t('တင်သွင်းပြီး')} — ${t('အရေအတွက်')} ${res.plots} · layer ${res.sets.length}` });
      setPreview(null);
      setPending(null);
      pendingRef.current = null;
      await load();
      if (onImported) onImported(res);
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
      setProg(null);
    }
  };

  /** 🔙 rollback — snapshot တစ်ခု၏ အချိန်သို့ ဇယား အလုံးစုံ ပြန် (အခြား admin ၏ နောက် import များလည်း ပြန်ထွက်သည်) */
  const rollback = async (log) => {
    const when = fmtDateTime(log.snapshotAt);
    const ok = await confirm({
      title: t('Import မတိုင်မီ အခြေအနေ ပြန်ရန်'),
      message: `${t('ဒီ snapshot အတိုင်း layer များ ပြန်ထားမည်လား?')}
${t('တင်ထားသည့်')} ${when} · ${t('ပြန်ရမည့်')} ${log.snapshotLayers || 0} ${t('layer')} · ${log.snapshotPlots || 0} ${t('အကွက်')}
${t('⚠️ snapshot သည် တစ်ခါသုံးသာ — ပြန်ပြီးပါက ပြန်ခေါက်လို့ မရတော့ပါ')}`,
      okText: t('ပြန်မည်'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.post(`/api/plots/import-log/${log.id}/rollback`, {});
      setMsg({ kind: 'ok', text: `${t('ပြန်ပြီး')} — layer ${r.restored}` });
      await load();
      if (onImported) onImported(null);
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  /** 🗑 import မှတ်တမ်း တစ်ခု ဖျက် — snapshot ပါ ပျက်သွားမည် (ဇယားကို မ ထိ) */
  const delLog = async (log) => {
    const ok = await confirm({
      title: t('Import မှတ်တမ်း ဖျက်ရန်'),
      message: `${fmtDateTime(log.snapshotAt)} · ${log.exportRoot || '—'}
${t('ဤ မှတ်တမ်း ကို ဖျက်မည်လား? — ပြန်ရနိုင်သည့် snapshot ပါ ပျက်သွားမည်')}`,
      okText: t('ဖျက်မည်'),
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.del(`/api/plots/import-log/${log.id}`);
      await load();
      setMsg({ kind: 'ok', text: t('မှတ်တမ်း ဖျက်ပြီး') });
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
  const editRowRef = useRef(null);
  // "ချိန်ညှိရန်" နှိပ်၍ ဖောင် ပေါ်လာလျှင် ထို layer ကို မြင်ရအောင် (ဖောင် ရှည်လျှင် row သည်
  // မျက်နှာပြင် အပေါ်သို့ ကျော်မသွားစေရ — ဖောင် သည် row ၏ အောက်တွင် တိုက်ရိုက် ပေါ်သည်)
  useEffect(() => { editRowRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [edit?.id]);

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
    setEditMsg(null); // ဖောင် အသစ် ဖွင့်တိုင်း ယခင် အမှား မလာစေရ
    setEdit({
      id: s.id,
      label: s.label,
      fields: Array.isArray(s.fields) ? s.fields : [],
      labelFields: Array.isArray(s.labelFields) && s.labelFields.length
        ? s.labelFields
        : (s.labelField ? [s.labelField] : []),
      ...styleOfSet(s),
      minZoom: s.minZoom ?? '',
      maxZoom: s.maxZoom ?? '',
    });
  };
  const saveEdit = async () => {
    if (!edit) return;
    // 🏷 layer အမည် ဗလာ မ ရ — server သို့ မပို့မီ ဤနေရာတင် ရပ် (ချက်ချင်း အသိပေး)
    if (!String(edit.label ?? '').trim()) {
      setEditMsg({ kind: 'err', text: t('layer အမည် ဗလာ ဖြစ်နေသည်') });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const body = {
        // 🏷 layer အမည် (legend/စာရင်းတွင် ပြသည်) — QGIS မှ ပါလာသည့် အမည်ကို ပြောင်းနိုင်
        label: String(edit.label ?? '').trim(),
        fill: edit.fill,
        fillOpacity: Number(edit.fillOpacity),
        // 🖌 အဖြည့် ပုံစံ — 'solid' ပို့လျှင် server က ဖျက် (အရောင် တစ်မျိုးတည်း)
        fillStyle: edit.fillStyle || 'solid',
        stroke: edit.stroke,
        weight: Number(edit.weight),
        labelColor: edit.labelColor,
        labelPx: Number(edit.labelPx),
        // 🖋 နံပါတ် အထူ — '' (မူလ) လျှင် null ပို့ → server က ဖျက် (CSS မူလ အတိုင်း ပြန်ရောက်)
        labelWeight: edit.labelWeight === '' || edit.labelWeight == null ? null : Number(edit.labelWeight),
        // halo — အရောင် ဗလာ (သို့) အထူ 0 → server က ဖျက်မည် (နားလိုက် မပြ)
        haloColor: edit.haloWidth > 0 ? (edit.haloColor || '#ffffff') : '',
        haloWidth: Number(edit.haloWidth) || 0,
        // 🎨 ရွေးချယ်မှု အရောင် — ရှာရင် အကွက် ဘောင်ခတ်သည့် အရောင် (MapSearchBox က သုံး)
        selectColor: edit.selectColor,
        // ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ — solid/dash/dot/dashdot (မရှိလျှင် 'dash')
        selectStyle: edit.selectStyle || 'dash',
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
      // ⚠️ အမှားကို **ဖောင် အတွင်းမှာတင်** ပြသည် (မူလက စာမျက်နှာ ထိပ်က ကတ်တွင် သာ
      // ပေါ်သဖြင့် အောက်ဘက် ဖောင်မှ မမြင်ရ — 2026-10-06 တိုင်ချက်)
      setEditMsg({ kind: 'err', text: e.message });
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

  /** layer အမျိုးအစား — 🟦 ရပ်ကွက် (Ward) · 🟥 အကွက် (Plot) — နှစ်ခုကို ချက်ချင်း ခွဲသိရန် */
  const kindText = (k) => (k === 'area' ? `🟦 ${t('ရပ်ကွက် (Ward)')}` : `🟥 ${t('အကွက်')}`);

  /** လက်ရှိ ရွေးထားသည့် scope တွင် တကယ် သက်ရောက်မည့် layer များ (အမည် ပြရန်) */
  const scopeSets = sets.filter((s) => bulk.scope === 'all' || s.kind === bulk.scope);
  /** ⚠️ scope = အားလုံး + အရောင်/ပုံစံ ထိသည့်အခါ — ရပ်ကွက် များပါ ပြောင်းမည် ဖြစ်သဖြင့် သတိပေး */
  const wardWarn = bulk.scope === 'all' && scopeCount('area') > 0
    && (bulk.fillOn || bulk.strokeOn || !!bulk.fillStyle);

  /**
   * 🎨 Ward/အကွက် ခွဲထားသည့် အသင့် ပုံစံကို scope အလိုက် တိုက်ရိုက် သုံး (checkbox မလို)။
   * `plot` → အနီ solid · `area` → အပြာ မျဉ်းစောင်း — ဤနှစ်ခုကို တစ်ချက်စီ နှိပ်၍ ခွဲထားသည်။
   */
  const applyPreset = async (kind) => {
    const preset = STYLE_PRESETS[kind];
    if (!preset || !scopeCount(kind)) return;
    setBusy(true);
    setBulkMsg(null);
    try {
      const r = await api.patch('/api/plots/style', { scope: kind, ...preset }, { skipGuard: true });
      await load();
      setBulkMsg({
        kind: 'ok',
        text: `${kind === 'area' ? t('ရပ်ကွက် (Ward)') : t('အကွက်')} — ${t('ခွဲထားသည့် ပုံစံ ပြန်သတ်မှတ်ပြီး')} (${r?.updated ?? 0})`,
      });
      if (onImported) onImported(null);
    } catch (e) {
      setBulkMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy(false);
    }
  };

  /**
   * ✏️ layer တစ်ခုချင်း ချိန်ညှိမှု ဖောင် — **နှိပ်လိုက်သည့် layer ၏ အောက်တွင် တိုက်ရိုက်**
   * ပေါ်စေရန် layer ဇယား အတွင်း inline row အဖြစ် ခေါ်သည်။ (မူလက သီးသန့် ကတ် ဖြစ်သဖြင့်
   * "ချိန်ညှိရန်" နှိပ်ပြီးတိုင်း ထို layer ကို ဇယား ထဲ/အပေါ် ပြန်ရှာရသည်။)
   */
  const renderEditForm = () => {
    if (!edit) return null;
    return (
    <>
          <div className="card-title">{t('Layer ချိန်ညှိရန်')} — {edit.label || edit.id}</div>

          {/* 🏷 layer အမည် — QGIS မှ ပါလာသည့် `DagonSeikkan_2` ကဲ့သို့ အမည်ကို လိုသလို ပြောင်းနိုင်
              (မြေပုံ legend · ရှာဖွေမှု · layer စာရင်း အားလုံးတွင် ဤ အမည် ပေါ်မည်) */}
          <div style={{ marginTop: 12 }}>
            <label className="text-sm bold" style={{ display: 'block' }}>
              {t('Layer အမည် (မြေပုံ စာရင်းတွင် ပြမည်)')}
              <input
                className="input"
                type="text"
                value={edit.label || ''}
                maxLength={80}
                placeholder={edit.id}
                onChange={(e) => setEdit({ ...edit, label: e.target.value })}
                style={{ marginTop: 6 }}
              />
            </label>
            <p className="text-xs muted" style={{ marginTop: 4 }}>
              {t('QGIS မှ ပါလာသည့် အမည်ကို လိုသလို ပြောင်းနိုင်သည် — အကွက် ဒေတာ မ ပျက်ပါ')}
            </p>
          </div>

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
              {/* step 0.01 — QGIS မှ လာသည့် တန်ဖိုး (ဥပမာ 0.66) သည် slider step နှင့် မကိုက်လျှင်
                  browser က အနီးစပ်ဆုံး step သို့ ချိန်၍ ပြသဖြင့် တကယ့် တန်ဖိုးနှင့် ကွာဟမှု မဖြစ်စေရ */}
              <input type="range" min="0" max="1" step="0.01" value={edit.fillOpacity} onChange={(e) => setEdit({ ...edit, fillOpacity: Number(e.target.value) })} style={{ width: '100%' }} />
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
            {/* 🖋 နံပါတ် အထူ — QGIS export ထဲ မပါသဖြင့် app မှ ချိန်သည် (2026-10-08 တောင်းဆိုချက်) */}
            <label className="text-sm">
              {t('နံပါတ် အထူ')}
              <select className="input" value={edit.labelWeight} onChange={(e) => setEdit({ ...edit, labelWeight: e.target.value })}>
                {LABEL_WEIGHT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
              </select>
            </label>
            <label className="text-sm">
              {t('နံပါတ် အနားလိုက် အရောင် (halo)')}
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(edit.haloColor) ? edit.haloColor : '#ffffff'} onChange={(e) => setEdit({ ...edit, haloColor: e.target.value })} style={{ width: '100%', height: 36, padding: 2 }} />
            </label>
            <label className="text-sm">
              {t('နံပါတ် အနားလိုက် အထူ (0 = ပိတ်)')}
              <input type="number" className="input" min="0" max="8" step="0.5" value={edit.haloWidth} onChange={(e) => setEdit({ ...edit, haloWidth: e.target.value })} />
            </label>
            {/* 🎨 ရွေးချယ်မှု အရောင် — QGIS တင်သွင်းသည့် ဤနေရာမှ ချိန်သည် (QGIS export ထဲ
                selection color မပါသဖြင့် app ဘက်မှ ချိန်ရသည်) · ရှာဖွေရေးတွင် အကွက် ဘောင်ခတ်ရန် */}
            <label className="text-sm">
              {t('ရွေးချယ်မှု အရောင် (ရှာရင် ဘောင်ခတ်သည့်အရောင်)')}
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(edit.selectColor) ? edit.selectColor : SELECT_COLOR_DEFAULT} onChange={(e) => setEdit({ ...edit, selectColor: e.target.value })} style={{ width: '100%', height: 36, padding: 2 }} />
            </label>
            {/* ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — ရှာတွေ့သည့် အကွက်၏ ဘောင်
                (solid · မျဉ်းပြတ် · အစက် · မျဉ်းပြတ်+အစက်) — 2026-10-13 တောင်းဆိုချက် */}
            <label className="text-sm">
              {t('ရွေးချယ်မှု အမျိုးအစား (Selection Type — Line Style)')}
              <select className="input" value={edit.selectStyle || 'dash'} onChange={(e) => setEdit({ ...edit, selectStyle: e.target.value })}>
                {SELECT_STYLES.map((o) => <option key={o.key} value={o.key}>{t(o.label)}</option>)}
              </select>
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
          {editMsg && (
            <div
              role="alert"
              style={{
                marginTop: 12, padding: '10px 12px', borderRadius: 8, fontSize: 13.5, lineHeight: 1.7,
                fontWeight: 600,
                border: '1px solid var(--danger, #dc2626)',
                background: 'rgba(220, 38, 38, 0.08)',
                color: 'var(--danger, #dc2626)',
              }}
            >
              <span aria-hidden="true">⚠️ </span>
              {editMsg.text}
            </div>
          )}
          <div className="row" style={{ gap: 8, marginTop: 12 }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveEdit}>{t('သိမ်းမည်')}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setEdit(null)}>{t('မလုပ်တော့ပါ')}</button>
          </div>
    </>
    );
  };

  return (
    <div className="grid" style={{ gap: 16 }}>
      <QgisFolderModal
        open={folderModal}
        busy={busy}
        onClose={() => setFolderModal(false)}
        onDrop={handleDrop}
        onFolderFiles={handleFolderFiles}
        onUseZip={() => { setFolderModal(false); zipRef.current?.click(); }}
      />
      <div className="card card-pad">
        <div className="card-title">{t('QGIS မြေပုံ တင်သွင်းရန်')}</div>
        <p className="text-sm muted" style={{ marginTop: 4 }}>
          {t('QGIS တွင် Export → Export to web map (qgis2web) ဖြင့် ထုတ်ပြီး၊ zip ဖိုင် (သို့) export ဖိုဒါကို အောက်က နေရာထဲ ဆွဲထည့်ပါ — zip ဖိုင်ဖြင့် ဆွဲထည့်ခြင်းက အတိုဆုံး လမ်း ဖြစ်သည်။ ဖိုင် ပေါ့ပါးစေရန် qgis2web တွင် images/fonts မထည့်ဘဲ export လုပ်ပါ။')}
        </p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <input ref={zipRef} type="file" accept=".zip" style={{ display: 'none' }} onChange={pickZip} />
          {/* 🖱 **အဓိက လမ်း** — zip / drag & drop။ ဖိုဒါ/zip ကို ဒီမှာ ဆွဲထည့်လျှင် OS dialog နှင့်
              browser ၏ dialog (“Upload N files?” / “Allow this site to view and copy files?”) **လုံးဝ မ ပေါ်ပါ** —
              browser ဖိုဒါ ရွေးချယ်မှု လမ်း နှစ်ခုလုံးကို မထည့်ထားပါ (2026-11-12)။
              နေရာတစ်ခုလုံး နှိပ်လျှင်လည်း zip ရွေးသည့် dialog ဖွင့်သည် (keyboard အတွက် အောက်က
              ခလုတ်များ ရှိသည်)။ */}
          <div
            className={`qgis-dropzone${dragging ? ' dragging' : ''}`}
            role="group"
            aria-label={t('QGIS export ဖိုဒါ/zip ဆွဲထည့်ရန် နေရာ')}
            onClick={() => zipRef.current?.click()}
            onDragEnter={(e) => e.preventDefault()}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={handleDrop}
          >
            <span className="qgis-dropzone-icon" aria-hidden="true">📦</span>
            <span className="qgis-dropzone-main">{t('zip ဖိုင် (သို့) QGIS export ဖိုဒါကို ဒီမှာ ဆွဲထည့်ပါ')}</span>
            <span className="qgis-dropzone-sub">{t('ဆွဲထည့်လျှင် ခွင့်ပြုချက် မေးမည် မဟုတ်ပါ · zip ဖိုင်ဖြင့် အမြန်ဆုံး · လိုအပ်သော ဖိုင်များသာ တင်သွင်းမည်')}</span>
            <button
              type="button"
              className="btn btn-primary btn-lg qgis-dropzone-pick"
              disabled={busy}
              onClick={(e) => { e.stopPropagation(); zipRef.current?.click(); }}
            >
              📦 {t('zip ဖိုင် တင်ရန်')}
            </button>
          </div>
          {/* 📂 ဖိုဒါ တိုက်ရိုက် ရွေးခြင်း — **အရန် လမ်း** ဖြစ်သဖြင့် သေးငယ်သော စာသား ခလုတ် အဖြစ်
              ထားသည် (မူလက btn-outline အကြီးအဖြစ် zip ခလုတ်နှင့် တန်းတူ ပေါ်သဖြင့် မည်သည့်
              လမ်းက အဓိက ဖြစ်သည်ကို ခွဲခြားမရ — 2026-10-07 တောင်းဆိုချက်) */}
          <div className="qgis-folder-line">
            <span className="muted text-xs">{t('zip မလုပ်လိုလျှင် —')}</span>
            <button
              type="button"
              className="qgis-folder-mini"
              disabled={busy}
              title={t('ဖိုဒါ ရွေးချယ်ခြင်း / ဆွဲထည့်ခြင်း လမ်းညွှန်')}
              onClick={() => setFolderModal(true)}
            >
              📂 {t('ဖိုဒါ ရွေးရန်')}
            </button>
            {busy && !prog && <span className="muted text-sm">{t('လုပ်ဆောင်နေသည်')}</span>}
          </div>
          {busy && prog && (
            <UploadProgress
              pct={prog.pct}
              label={
                // 📡 ပြတ်ကျပြီး အလိုအလျောက် ပြန်စမ်းနေသည် — user က အခြေအနေ သိရန်
                prog.phase === 'retry' ? `${t('ဆက်သွယ်မှု ပြတ်ခဲ့သည် — ထပ်စမ်းနေသည်')} (${prog.attempt}/${prog.attempts})`
                  : prog.phase === 'upload' ? t('QGIS ဖိုင်များ တင်နေသည်…')
                    : prog.phase === 'parse' ? t('ဆာဗာမှ layer များ ဖတ်နေသည်…')
                      : t('ဒေတာဘေ့စ် သိမ်းနေသည်…')
              }
              sub={prog.totalParts
                ? `${t('အပိုင်း')} ${prog.n || 1}/${prog.totalParts}${prog.total ? ` · ${fmtMB(prog.loaded)} / ${fmtMB(prog.total)}` : ''}`
                : `${t('ဖိုင်')} ${prog.n}${prog.total ? ` · ${fmtMB(prog.loaded)} / ${fmtMB(prog.total)}` : ''}`}
            />
          )}
        </div>
        {/* 🛑 အင်တာနက် ပြတ်ကျသွားလျှင် — တင်ပြီးသား အပိုင်းများကို ဆာဗာပေါ်တွင် သိမ်းထားသည်။
            ဖိုင်ကို ပြန်ရွေးစရာ မလိုဘဲ **ကျန်သည့် အပိုင်းများသာ** ဆက်တင်နိုင်သည်
            (2026-10-07 တောင်းဆိုချက် — "အင်တာနက် ပြတ်ကျသွားလျှင် တင်သွင်းမှုကို ပြန်စနိုင်ရမည်") */}
        {resume && (
          <div
            role="alert"
            style={{
              marginTop: 12, padding: '11px 13px', borderRadius: 8, fontSize: 13.5, lineHeight: 1.75,
              border: '1px solid var(--warning, #d97706)',
              background: 'rgba(217, 119, 6, 0.10)',
            }}
          >
            <div style={{ fontWeight: 700 }}>
              <span aria-hidden="true">📡 </span>
              {t('အင်တာနက် ပြတ်ကျသွားသည် — တင်ပြီးသားများ ဆာဗာပေါ်တွင် သိမ်းထားသည်')}
            </div>
            <div className="text-sm" style={{ marginTop: 2 }}>
              {/* ⚠️ တစ်ကြောင်းတည်း (text node တစ်ခု) အဖြစ် ပြသည် — စာသား ခွဲထွက်နေလျှင်
                  test/getByText ဖြင့် ရှာရ ခက်ပြီး ဖတ်ရလည်း ရှုပ်သည် */}
              {`${t('အပိုင်း')} ${resume.received}/${resume.parts} ${t('တင်ပြီး')} — ${t('ဖိုင်ကို ပြန်ရွေးစရာ မလိုပါ')}${resume.message ? ` · ${resume.message}` : ''}`}
            </div>
            <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={resumeUpload}>
                🔁 {t('ပြန်စမည် (ကျန်သည့် အပိုင်းများသာ)')}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy}
                title={t('တင်ပြီးသား အပိုင်းများကို ဖျက်၍ ဖိုင်ကို အစမှ တင်မည်')}
                onClick={restartUpload}
              >
                🗑 {t('အစမှ ပြန်စမည်')}
              </button>
              {/* ⏳ ဆာဗာသည် session ကို ၃၀ မိနစ် သိမ်းထားသည် — အချိန် ကုန်လျှင် အလိုအလျောက် ဖျက်သည် */}
              <span className="muted text-xs">
                {t('⏳ session ကို ၃၀ မိနစ် အထိ သိမ်းထားသည် — အချိန်ကုန်လျှင် အစမှ ပြန်ရမည်')}
              </span>
            </div>
          </div>
        )}
        {/* ⚠️/✅ တင်သွင်းမှု ရလဒ် — အုပ်စု (bulkMsg) · layer ချင်း (editMsg) တို့နှင့် **တူညီသော**
            ထင်ရှားသည့် အကွက်။ မူလက `text-sm` အရောင် စာသားလေးသာ ဖြစ်သဖြင့် အမှား ဖြစ်နေသည်ကို
            လွတ်သွားနိုင်သည် ("ဆိုပြနေတယ် · မမြင်ရဘူး" — 2026-10-06 အသုံးပြုသူ တိုင်ချက်) */}
        {msg && (
          <div
            role={msg.kind === 'ok' ? 'status' : 'alert'}
            style={{
              marginTop: 12, padding: '10px 12px', borderRadius: 8, fontSize: 13.5, lineHeight: 1.7,
              fontWeight: 600,
              border: `1px solid ${msg.kind === 'ok' ? 'var(--brand-600, #16a34a)' : 'var(--danger, #dc2626)'}`,
              background: msg.kind === 'ok' ? 'rgba(22, 163, 74, 0.10)' : 'rgba(220, 38, 38, 0.08)',
              color: msg.kind === 'ok' ? 'var(--brand-700, #15803d)' : 'var(--danger, #dc2626)',
            }}
          >
            <span aria-hidden="true">{msg.kind === 'ok' ? '✅ ' : '⚠️ '}</span>
            {msg.text}
          </div>
        )}
      </div>

      {preview && (
        <div className="card card-pad">
          <div className="card-title">{t('အကြိုပြ — သွင်းမည့် layer များ')}</div>
          <p className="text-sm muted" style={{ marginTop: 4 }}>
            export: <b>{preview.export || '—'}</b> · layer {preview.sets.length} · {t('အရေအတွက်')} {preview.plots}
          </p>
          {/* 🎨 အရောင် ရွေးချယ်မှု — အသစ် တင်လျှင် APP မှာ ချိန်ထားသည့် အရောင် ဆက်သုံးမည် (သို့)
              QGIS export ထဲက အရောင် အတိုင်း ပြောင်းမည် (2026-10-06 တောင်းဆိုချက် —
              "QGIS က အနီ ဆွဲထားတယ် · APP မှာ အပြာ ဆို အပြာအတိုင်း ဆက်ထားချင်တယ်") */}
          <div style={{ marginTop: 12 }} role="radiogroup" aria-label={t('အရောင် ရွေးချယ်မှု')}>
            <div className="text-sm bold">🎨 {t('အရောင် ရွေးချယ်မှု — အသစ် တင်လျှင်')}</div>
            <div
              className="row"
              style={{
                gap: 0, marginTop: 8, display: 'inline-flex', padding: 4, borderRadius: 10,
                background: 'rgba(127,127,127,0.12)', border: '1px solid var(--border, rgba(127,127,127,0.3))',
              }}
            >
              {[
                { v: 'app', icon: '🎨', label: t('APP ချိန်ထားသည့် အရောင် ဆက်သုံးမည်') },
                { v: 'qgis', icon: '🗺️', label: t('QGIS အရောင် အသုံးပြုမည်') },
              ].map((o) => (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={styleFrom === o.v}
                  className={`btn ${styleFrom === o.v ? 'btn-primary' : 'btn-outline'}`}
                  style={{ borderRadius: 7, fontSize: 13 }}
                  onClick={() => { setStyleFrom(o.v); refreshPreview({ styleFrom: o.v }); }}
                >
                  {o.icon} {o.label}
                </button>
              ))}
            </div>
            <p className="text-xs muted" style={{ marginTop: 6 }}>
              {styleFrom === 'app'
                ? t('APP မှာ ချိန်ပြီးသည့် အရောင်/ပုံစံ မပျက်စေရ · layer အသစ်များက QGIS အရောင် အတိုင်း ပါလာမည်')
                : t('QGIS export ထဲက အရောင်/ပုံစံ အတိုင်း ပြောင်းမည် · APP ချိန်ထားသည့် အရောင် အစားထိုးမည်')}
            </p>
          </div>
          {/* 🎨 zoom ရွေးချယ်မှု — styleFrom ၏ အစိတ်အပိုင်း — App (အားလုံး) ၏ zoom ဆက်သုံးမည် */}
          <div style={{ marginTop: 12 }} role="radiogroup" aria-label={t('Zoom ရွေးချယ်မှု')}>
            <div className="text-sm bold">🔍 {t('Zoom ရွေးချယ်မှု — အသစ် တင်လျှင်')}</div>
            <div
              className="row"
              style={{
                gap: 0, marginTop: 8, display: 'inline-flex', padding: 4, borderRadius: 10,
                background: 'rgba(127,127,127,0.12)', border: '1px solid var(--border, rgba(127,127,127,0.3))',
              }}
            >
              {[
                { v: 'app', icon: '🔍', label: t('APP ချိန်ထားသည့် Zoom ဆက်သုံးမည်') },
                { v: 'qgis', icon: '🗺️', label: t('QGIS Zoom အသုံးပြုမည်') },
              ].map((o) => (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={zoomFrom === o.v}
                  className={`btn ${zoomFrom === o.v ? 'btn-primary' : 'btn-outline'}`}
                  style={{ borderRadius: 7, fontSize: 13 }}
                  onClick={() => { setZoomFrom(o.v); refreshPreview({ zoomFrom: o.v }); }}
                >
                  {o.icon} {o.label}
                </button>
              ))}
            </div>
            <p className="text-xs muted" style={{ marginTop: 6 }}>
              {zoomFrom === 'app'
                ? t('Layer အားလုံးကို မြင်ရသည့် zoom ချိန်ထားချက် ဆက်သုံးမည် · layer အသစ်များက QGIS zoom အားလုံး ပါလာမည်')
                : t('QGIS export ထဲက zoom အားလုံး အသုံးပြုမည် · APP ချိန်ထားသည့် zoom ပျက်မည်')}
            </p>
          </div>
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
                      <td>{kindText(s.kind)}</td>
                      <td>{s.count}</td>
                      <td>
                        <span style={{ display: 'inline-block', width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border)', verticalAlign: 'middle', marginRight: 6, ...patternSwatchCss({ fill: s.style?.fill || 'transparent', fillStyle: s.style?.fillStyle }) }} />
                        <span className="muted text-xs">{s.style?.fill || '—'}</span>
                        {/* 🎨 styleFrom='app' — ဤ layer ၏ အရောင်ကို APP မှ ချိန်ထားသည့်အတိုင်း ဆက်သုံးမည် */}
                        {s.styleKept && (
                          <span
                            className="text-xs"
                            style={{ marginLeft: 6, padding: '1px 8px', borderRadius: 99, border: '1px solid var(--brand-600, #16a34a)', color: 'var(--brand-700, #15803d)', fontWeight: 600, verticalAlign: 'middle' }}
                          >
                            <span aria-hidden="true">🎨 </span>{t('APP အရောင်')}
                          </span>
                        )}
                        {/* 🔍 zoomFrom='app' — ဤ layer ၏ zoom ကို APP မှ ချိန်ထားသည့်အတိုင်း ဆက်သုံးမည် */}
                        {s.zoomKept && (
                          <span
                            className="text-xs"
                            style={{ marginLeft: 6, padding: '1px 8px', borderRadius: 99, border: '1px solid var(--brand-600, #16a34a)', color: 'var(--brand-700, #15803d)', fontWeight: 600, verticalAlign: 'middle' }}
                          >
                            <span aria-hidden="true">🔍 </span>{t('APP Zoom')}
                          </span>
                        )}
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
          {/* 🎨 အရောင် နှိုင်းယှဉ်ချက် — သွင်းမည့် export နှင့် လက်ရှိ (ယခင် တင်ထားသည့်) export
              (2026-11-12 တောင်းဆိုချက် — "export တစ်ခုနဲ့ တစ်ခု နှိုင်းယှဉ်ပြပေးတဲ့ စစ်ဆေးချက်") */}
          {(() => {
            const { rows, counts } = compareExports(sets, preview.sets, styleOfSet);
            const diffRows = rows.filter((r) => r.status !== 'same');
            const val = (c, v) => (c.kind === 'color' && v ? (
              <>
                <span
                  aria-hidden="true"
                  style={{ display: 'inline-block', width: 11, height: 11, borderRadius: 3, border: '1px solid var(--border)', verticalAlign: 'middle', marginRight: 4, background: v }}
                />
                {v}
              </>
            ) : (v === '' || v == null ? '—' : String(v)));
            return (
              <div
                style={{
                  marginTop: 12, padding: '10px 12px', borderRadius: 10,
                  border: '1px solid var(--border, rgba(127,127,127,0.3))',
                  background: 'rgba(127,127,127,0.06)',
                }}
              >
                <div className="text-sm bold">🎨 {t('Export အရောင် နှိုင်းယှဉ်ချက် — ယခင် တင်ထားသည့် export နှင့်')}</div>
                <p className="text-xs muted" style={{ marginTop: 4 }}>
                  {t('ကိုက်ညီ')} {counts.same} · {t('ပြောင်းလဲ')} {counts.changed} · {t('အသစ်')} {counts.added} · {t('မပါတော့')} {counts.removed}
                  {counts.changedFields > 0 && <> · {t('ပြောင်းသည့် အချက်')} {counts.changedFields}</>}
                </p>
                {diffRows.length ? (
                  <div className="table-scroll" style={{ marginTop: 8 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>layer</th>
                          <th>{t('အခြေအနေ')}</th>
                          <th>{t('အရောင် သတိမှတ်ချက်')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diffRows.map((r) => (
                          <tr key={r.id}>
                            <td className="bold">{r.label}</td>
                            <td className="text-xs">
                              {r.status === 'changed' && <span>🎨 {t('ပြောင်းလဲ')}</span>}
                              {r.status === 'added' && <span>➕ {t('အသစ်')}</span>}
                              {r.status === 'removed' && <span>➖ {t('မပါတော့')}</span>}
                            </td>
                            <td className="text-xs">
                              {r.status === 'changed' && r.changes.map((c) => (
                                <div key={c.key}>
                                  <b>{t(c.label)}</b>: <span className="muted">{val(c, c.from)}</span> → <b>{val(c, c.to)}</b>
                                </div>
                              ))}
                              {r.status === 'added' && <span className="muted">{t('အရောင် သတိမှတ်ချက် အသစ် (နှိုင်းယှဉ်ရန် ယခင် layer မရှိ)')}</span>}
                              {r.status === 'removed' && <span className="muted">{t('ဤ export တွင် မ ပါတော့ပါ (သွင်းလျှင် ဖျက်ခံရမည်)')}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <TableMoreHint />
                  </div>
                ) : (
                  <p className="text-xs muted" style={{ marginTop: 6 }}>✓ {t('အရောင် သတိမှတ်ချက် အားလုံး တူညီသည် — ပြောင်းလဲမှု မရှိ')}</p>
                )}
              </div>
            );
          })()}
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
                <option value="plot">{`🟥 ${t('အကွက် layer များ')} (${scopeCount('plot')})`}</option>
                <option value="area">{`🟦 ${t('ရပ်ကွက် (Ward) layer များ')} (${scopeCount('area')})`}</option>
                <option value="all">{`${t('layer အားလုံး')} (${scopeCount('all')})`}</option>
              </select>
              {/* မည်သည့် layer တွေ တကယ် ပြောင်းမည်ကို အမည် + **လက်ရှိ အရောင်** ဖြင့် ပြ —
                  Ward/အကွက် မှားမချိန်ရန် + ဖောင် ထဲ ဖြည့်ထားသည့် တန်ဖိုး ဘယ်ကလာ လာသည်ကို သိရန် */}
              <span className="text-xs muted" style={{ display: 'block', marginTop: 6 }}>
                {t('သက်ရောက်မည့်')}: {scopeSets.length
                  ? scopeSets.map((s) => `${s.kind === 'area' ? '🟦' : '🟥'} ${s.label} (${colorText(s)})`).join(' · ')
                  : '—'}
              </span>
              {/* ဖောင် ၏ တန်ဖိုးများသည် ရွေးထားသည့် layer ၏ **လက်ရှိ** တန်ဖိုး ဖြစ်သည် —
                  scope = အားလုံး တွင် Ward/အကွက် အရောင် မတူသည်မှာ ပုံမှန် ဖြစ်သဖြင့် သတိပေး */}
              {scopeSets.length > 0 && (bulk.mixed?.length ? (
                <span className="text-xs" style={{ display: 'block', marginTop: 4, color: 'var(--warning, #b45309)' }}>
                  ⚠️ {t('ရွေးထားသည့် layer များ၏ လက်ရှိ တန်ဖိုး မတူပါ — ချိန်လျှင် အားလုံး ပြထားသည့် တန်ဖိုး ဖြစ်မည်')}
                </span>
              ) : (
                <span className="text-xs muted" style={{ display: 'block', marginTop: 4 }}>
                  ✓ {t('လက်ရှိ တန်ဖိုးများ ဖြည့်ထားသည်')}
                </span>
              ))}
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
              // step 1 — layer ၏ လက်ရှိ ဖျော့မှု (ဖောင် ထဲ ဖြည့်ထားသည့် တန်ဖိုး) နှင့်
              // slider ပြသည့် တန်ဖိုး တိတိကျကျ တူရန် (step 5 ဖြစ်လျှင် 32% → 30% ဟု ပြ)
              <input type="range" min="0" max="100" step="1" value={bulk.fillOpacity} onChange={(e) => setBulk({ ...bulk, fillOpacity: e.target.value })} style={{ width: '100%' }} />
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

            {/* 🖋 နံပါတ် အထူ — အကွက်/ရပ်ကွက် layer အားလုံးကို တစ်ကြိမ်တည်း (checkbox မထားလျှင် မပြောင်း) */}
            {bulkField('labelWeight', t('နံပါတ် အထူ'), (
              <select className="input" value={bulk.labelWeight} onChange={(e) => setBulk({ ...bulk, labelWeight: e.target.value })}>
                {LABEL_WEIGHT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
              </select>
            ))}

            {bulkField('halo', t('နံပါတ် အနားလိုက် (halo)'), (
              <span className="row" style={{ gap: 8, alignItems: 'center' }}>
                <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(bulk.haloColor) ? bulk.haloColor : '#ffffff'} onChange={(e) => setBulk({ ...bulk, haloColor: e.target.value })} style={{ width: '60%', height: 34, padding: 2 }} />
                <input type="number" className="input" min="0" max="8" step="0.5" title={t('နံပါတ် အနားလိုက် အထူ (0 = ပိတ်)')} value={bulk.haloWidth} onChange={(e) => setBulk({ ...bulk, haloWidth: e.target.value })} style={{ width: '38%' }} />
              </span>
            ))}
          </div>

          {/* ✏️ ရွေးချယ်မှု (Selection) — ရှာဖွေရေး ရလဒ်ကို ဘောင်ခတ်သည့် **အရောင် + မျဉ်းပုံစံ**။
              ⚠️ ဤ field နှစ်ခုသည် အရင် style grid ၏ **အလယ်** (fill ↔ fillStyle အကြား) တွင်
              ရှိနေသဖြင့် သတ်မှတ်ချက်များ ကွဲသွားကာ ဖတ်ရ ခက်ခဲခဲ့သည် (2026-10-13 တိုင်ချက် —
              “ရွေးချယ်မှု အရောင် က ကြားထဲ ရောက်နေတယ်”) → ဤသို့ သီးခြား group ဖြင့် အောက်တွင် ထားသည် */}
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginTop: 14 }}>
            <div className="text-sm bold" style={{ gridColumn: '1 / -1' }}>
              ✏️ {t('ရွေးချယ်မှု (Selection) — ရှာရင် ဘောင်ခတ်သည့် အရောင်/မျဉ်း')}
            </div>
            {/* 🎨 ရွေးချယ်မှု အရောင် — ရှာဖွေရေး ရလဒ်ကို ဤအရောင်ဖြင့် ဘောင်ခတ်သည် (MapSearchBox) */}
            {bulkField('selectColor', t('ရွေးချယ်မှု အရောင် (ရှာရင် ဘောင်ခတ်သည့်အရောင်)'), (
              <input type="color" className="input" value={/^#[0-9a-f]{6}$/i.test(bulk.selectColor) ? bulk.selectColor : SELECT_COLOR_DEFAULT} onChange={(e) => setBulk({ ...bulk, selectColor: e.target.value })} style={{ width: '100%', height: 34, padding: 2 }} />
            ))}
            {/* ✏️ ရွေးချယ်မှု မျဉ်းပုံစံ (Selection Type — Line Style) — ရှာတွေ့သည့် အကွက်၏ ဘောင် */}
            {bulkField('selectStyle', t('ရွေးချယ်မှု အမျိုးအစား (Selection Type — Line Style)'), (
              <select className="input" value={bulk.selectStyle} onChange={(e) => setBulk({ ...bulk, selectStyle: e.target.value })}>
                {SELECT_STYLES.map((o) => <option key={o.key} value={o.key}>{t(o.label)}</option>)}
              </select>
            ))}
          </div>
          {wardWarn && (
            <p className="text-sm" role="alert" style={{ marginTop: 10, color: 'var(--warning, #b45309)' }}>
              ⚠️ {t('ဤအရောင်/ပုံစံသည် ရပ်ကွက် (Ward) layer များကိုပါ ပြောင်းလဲမည် — ခွဲထားလိုလျှင် အောက်က 🟥 အကွက် / 🟦 ရပ်ကွက် ကို သီးသန့် သုံးပါ')}
            </p>
          )}
          {/* 🎨 တစ်ချက် နှိပ်ရုံဖြင့် Ward (ရပ်ကွက်) နှင့် အကွက် ကို အရောင်/ပုံစံ ခွဲထားသည် */}
          <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="text-sm">{t('Ward နှင့် အကွက် ခွဲထားရန် (တစ်ချက်)')}:</span>
            <button type="button" className="btn btn-outline" disabled={busy || !scopeCount('plot')} onClick={() => applyPreset('plot')}>
              🟥 {t('အကွက် — အနီ (Solid)')}
            </button>
            <button type="button" className="btn btn-outline" disabled={busy || !scopeCount('area')} onClick={() => applyPreset('area')}>
              🟦 {t('ရပ်ကွက် — အပြာ (ဖျော့)')}
            </button>
          </div>
          {/* ⚠️/✅ ရလဒ် — **ခလုတ် အပေါ်**တွင် ထင်ရှားသည့် အကွက်ဖြင့် ပြသည်။
              မူလက ခလုတ် **အောက်** စာသားလေး ဖြစ်သဖြင့် အမှား ဖြစ်နေသည်ကို သတိမမူမိ
              ("ဆိုပြနေတယ် · မမြင်ရဘူး" — 2026-10-06 အသုံးပြုသူ တိုင်ချက်) */}
          {bulkMsg && (
            <div
              ref={bulkMsgRef}
              role={bulkMsg.kind === 'err' ? 'alert' : 'status'}
              style={{
                marginTop: 12, padding: '10px 12px', borderRadius: 8, fontSize: 13.5, lineHeight: 1.7,
                fontWeight: 600,
                border: `1px solid ${bulkMsg.kind === 'err' ? 'var(--danger, #dc2626)' : 'var(--brand-600, #16a34a)'}`,
                background: bulkMsg.kind === 'err' ? 'rgba(220, 38, 38, 0.08)' : 'rgba(22, 163, 74, 0.10)',
                color: bulkMsg.kind === 'err' ? 'var(--danger, #dc2626)' : 'var(--brand-700, #15803d)',
              }}
            >
              {/* icon ကို သီးခြား span — စာသား ရှာသည့် test နှင့် screen reader အပေါ် မထိခိုက်စေရ */}
              <span aria-hidden="true">{bulkMsg.kind === 'err' ? '⚠️ ' : '✅ '}</span>
              {bulkMsg.text}
            </div>
          )}
          <div className="row" style={{ gap: 8, marginTop: 12, alignItems: 'center' }}>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={saveBulk}>{t('အားလုံး ချိန်ညှိမည်')}</button>
            <span className="text-xs muted">{t('checkbox မထားသည့် အချက်များကို မပြောင်းပါ')}</span>
          </div>
        </div>
      )}

      {logs.length > 0 && (
        <div className="card card-pad">
          <div className="card-title">{t('Import မှတ်တမ်း — ပြန်ရနိုင်သည့် snapshot များ')}</div>
          <p className="text-sm muted" style={{ marginTop: 4 }}>
            {t('တင်မည့်အခါတိုင်း အရင်အခြေအနေကို အလိုအလျောက် သိမ်းထားသည် — မှားတင်မိလျှင် နှိပ်၍ ပြန်ရ')}
          </p>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('အချိန်')}</th>
                    <th>{t('တင်သူ')}</th>
                    <th>{t('Export')}</th>
                    <th>{t('Layer များ')}</th>
                    <th>{t('လုပ်ဆောင်ချက်')}</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((lg) => (
                    <tr key={lg.id}>
                      <td className="text-xs muted">{fmtDateTime(lg.snapshotAt)}</td>
                      <td>{lg.username || '—'}</td>
                      <td className="text-xs muted" style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lg.exportRoot || '—'}</td>
                      <td>
                        <span className="text-xs">{t('layer')} {lg.layerCount} · {t('အကွက်')} {lg.plotCount}</span>
                        <div className="text-xs muted" style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {(lg.layerIds || []).join(' · ') || '—'}
                        </div>
                      </td>
                      <td>
                        <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                        {lg.hasSnapshot ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy}
                            title={t('ဤ snapshot အချိန် (import မလုပ်မီ) သို့ ဇယား အလုံးစုံ ပြန်မည်')}
                            onClick={() => rollback(lg)}
                          >
                            🔙 {t('ပြန်ရန်')}
                          </button>
                        ) : (
                          <span className="text-xs muted">{t('snapshot ကုန်ပြီ')}</span>
                        )}
                          {/* 🗑 မှတ်တမ်း တစ်ခုချင်း ဖျက် — ဇယားကို မ ထိ (2026-11-12) */}
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy}
                            title={t('ဤ မှတ်တမ်း ကို ဖျက်မည် (ဇယားကို မ ထိပါ)')}
                            onClick={() => delLog(lg)}
                          >
                            🗑 {t('ဖျက်')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <TableMoreHint />
            </div>
          </div>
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
                    <Fragment key={s.id}>
                    {/* `qgis-layer-row` — ဤဇယား၏ ခလုတ်များသည် စာသားပါ (icon သက်သက် မဟုတ်) ဖြစ်သဖြင့်
                        base.css ၏ "hover မှ ခလုတ် ပေါ်လာသည်" (opacity 0.35) rule ကို ပိတ်ရန်
                        (မဟုတ်လျှင် hover မလုပ်ထားသည့် row များ၏ ခလုတ် မှိန်၍ disabled သလို ထင်ရသည်) */}
                    <tr className={`qgis-layer-row${edit?.id === s.id ? ' qgis-row-editing' : ''}`}>
                      <td className="bold">
                        {s.label}
                        <div className="text-xs muted">{s.id}</div>
                        <div className="text-xs muted">🏷 {labelColsText(s)}</div>
                      </td>
                      <td>{kindText(s.kind)}</td>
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
                          {/* ဖောင် ဖွင့်ထားလျှင် ထပ်နှိပ်၍ ပိတ်နိုင်သည် (toggle) — ဇယား ရှည်လျှင်
                              "မလုပ်တော့ပါ" ကို ရှာရ မလိုစေရ */}
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={busy}
                            aria-expanded={edit?.id === s.id}
                            onClick={() => (edit?.id === s.id ? setEdit(null) : openEdit(s))}
                          >{t('ချိန်ညှိရန်')}</button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => del(s.id)}>{t('ဖျက်ရန်')}</button>
                        </div>
                      </td>
                    </tr>
                    {/* ✏️ ဤ layer ၏ ချိန်ညှိမှု ဖောင် — မူလက သီးသန့် ကတ် ဖြစ်သဖြင့်
                        စာမျက်နှာ အောက်တွင် ပေါ်၍ မည်သည့် layer ချိန်နေသည်ကို ရှာရသည်။
                        ယခု နှိပ်လိုက်သည့် layer ၏ **အောက်တွင် တိုက်ရိုက်** ပေါ်သည် */}
                    {edit?.id === s.id && (
                      <tr className="qgis-edit-row">
                        <td colSpan={7}>
                          <div className="qgis-edit-inline" ref={editRowRef}>{renderEditForm()}</div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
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
