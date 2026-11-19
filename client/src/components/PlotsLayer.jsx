import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useLang } from '../context/LangContext.jsx';
import { fillPatternValue } from '../lib/plotPatterns.js';
import {
  PLOTS_INDEX_URL,
  parsePlotsIndex,
  plotsFileUrl,
  normalizeLot,
  areaLabel,
  visibleSets,
  autoShowAtView,
  zoomHintFor,
  fitLabelPx,
  labelFitsOnBox,
  pickLabels,
  pointInRect,
  indexFingerprint,
  labelPointOf,
  labelTextOf,
} from '../lib/plots.js';
import { applyFastLabelPosition, haloStrokeOf, labelCenterSupported } from '../lib/plotLabelDom.js';

// ============================================================
//  🗺 QGIS layer များကို မြေပုံပေါ် **QGIS အတိုင်း** ပြသည်
//
//  · 🏁 **zoom အပိုင်းအခြား → အလိုအလျောက် ပေါ်/ပျောက်** — QGIS ၏ layer scale visibility
//    ကဲ့သို့ပင် zoom ရောက်သည်နှင့် ခလုတ် မနှိပ်ဘဲ ပေါ်လာသည် (ဥပမာ အကွက် z≥17 · ရပ်ကွက် z3–16)။
//    ဖိုင်ကြီး (အကွက် ၃၈၆) ကို အလကား မဆွဲရန် — zoom အတွင်း ရောက်ရုံမက ဒေတာ နေရာသည်
//    လက်ရှိ မြင်ကွင်းနှင့် ထိကြမှသာ ဖွင့်သည် (autoShowAtView)။ ခလုတ်ကို လူကိုယ်တိုင် နှိပ်ပြီးပါက
//    ထို ဆုံးဖြတ်ချက်သာ အတည် (အလိုအလျောက် ပြန်မဖွင့်/မဖျောက်) · `auto={false}` prop ဖြင့် ပိတ်နိုင်သည်။
//  · ခလုတ် — နှိပ်ရုံဖြင့် layer များ ဖွင့်/ပိတ်သည် · **မြေပုံကို လုံးဝ မထိ** (zoom/အလယ်အမှတ် မပြောင်း —
//    အသုံးပြုသူ ထားသည့် အနေအထားအတိုင်း) · လက်ရှိ zoom တွင် အကွက် မမြင်ရသေးလျှင် ခလုတ်ထဲတွင်
//    “🔍 ချဲ့ကြည့်ရန်” သာ ပြသည် (ကိုယ်တိုင် ချဲ့လျှင် အကွက်များ ချက်ချင်း ပေါ်လာသည်) — ၂၀၂၆-၁၀-၁၂ တောင်းဆိုချက်:
//    “အကွက်နှိပ်ရင် ဘာလို့ အကွက်နေရာတွေကို zoom ဖြစ်သွားတာလဲ? ပုံမှန် user ထားတဲ့ zoom မှာပဲ ရှိနေစေချင်တယ်”။
//  · အရောင် (fill/stroke) · label (Plot_No · Ward) · label font/halo/offset
//    အားလုံး QGIS export ၏ style ဖိုင်မှ ယူထားသည် (index.json ထဲ ပါလာသည်)။
//  · Label သည် feature (polygon) အတွင်း အံဝင်မှသာ ပေါ်သည် — zoom အဝေးတွင် အကွက် သည်
//    ဆေးမှုန်ခန့် သေးသွားသည့်အခါ နံပါတ်များ ပေါင်းစုမိနေမည့်အစား ဖျောက်သည် (labelFitsOnBox)။
//  · zoom အပိုင်းအခြား (QGIS min/maxResolution → zoom) ကို **အမြဲ လိုက်နာ** — zoom မည်မျှ
//    ချဲ့ချုံ့လျှင်မဆို layer ပေါ်/ပျောက် အတိအကျ။ (ယခင် ‟လက်ဆင့်ကမ်း“ စည်းမျဉ်း — zoom ≥ 18
//    တွင် ရပ်ကွက် သာ — က zoom ချဲ့လိုက်တိုင်း အကွက် ပျောက်သွားသဖြင့် ဖယ်ရှားပြီ —
//    ပြဿနာ 2026-09-24: ‟zoom အရမ်းဆွဲလျှင် အကွက် မပေါ်တော့ဘူး”)။
//  · 🏠 **Ward ဦးစားပေး** (တောင်းဆိုချက် 2026-09-25: ‟Zoom ဝေး Ward ပေါ်လာရင် အတွင်းက Plot
//    တွေ မပေါ်ချင်တော့ဘူး · Ward ပျောက်မှ Plot ပေါ်လာတာမျိုး”) — ရပ်ကွက်/နယ်နိမိတ် (area)
//    layer မြင်ရနေသည့် zoom တွင် အကွက် (plot) အားလုံး အလိုအလျောက် ဖျောက်သည် (zoom
//    အပိုင်းအခြား ထပ်နေလျှင်ပါ)။ zoom ချဲ့၍ Ward ပျောက်မှ အကွက်များ ပြန်ပေါ်သည် —
//    visibleSets (lib/plots.js) တွင် တစ်နေရာတည်း ဆောင်ရွက်သည်။
//  · 🚫 **အကွက် (plot) သည် အပေါ်ဘက် zoom ကန့်သတ်ကို မလိုက်နာ** — QGIS export ၏ minResolution
//    (ထုတ်လုပ်မှုတွင် DagonSeikkan_0 z ≤ 17 · NorthDagon_1 z ≤ 0) ကြောင့် zoom ချဲ့လာလျှင် အကွက်
//    ပျောက်ခဲ့သည် (ပြဿနာ 2026-09-29: ‟Zoom ဆွဲရင်း နီးလာရင် အကွက် ပျောက်သွားတယ်”)။ အကွက် ဖတ်ရန်
//    ချဲ့ရသဖြင့် ချဲ့လျှင် မဖျောက်ရ — ချုံ့လျှင် (minZoom) မူ မူလအတိုင်း လိုက်နာသည်။
//  · ⚡ စွမ်းဆောင်ရည် (ပြဿနာ 2026-09-24: ‟အကွက် ခလုတ် နှိပ်လျှင် အရမ်းနှေး”) —
//    (၁) layer များကို **မြင်ရသည့် zoom တွင်မှ ဆွဲ** (lazy) — zoom ချုံ့ထားချိန် နှိပ်လျှင်
//    လက်ရှိ zoom (အသုံးပြုသူ ထားသည့် အနေအထား) တွင် မြင်ရသည့် layer သာ ဆွဲသည် (အရင်က မမြင်ရသည့်
//    layer အားလုံး ကြိုဆွဲသည်)။ (၂) Vector များကို canvas renderer တစ်ခုတည်းဖြင့် ဆွဲ
//    (SVG path ထောင်ချီ DOM အစား)။ (၃) permanent tooltip (နံပါတ်) MAX_LABELS လုံးသာ။
//  · အကွက် ပေါ် click → popup (အကွက်အမှတ် + ရပ်ကွက်) — canvas hit-detection ဖြင့် အလုပ်လုပ်သည်
//  · 🧱 **ညာဘက်အောက်ထောင့် ခလုတ်စု** — ယင်း ခလုတ်များ၏ မျက်နှာပြင် ဧရိယာ (ခလုတ် ၂ ခု **ကြားကွက်**
//    အပါ) အောက်တွင် အကွက်နံပါတ် မပေါ်စေရ (2026-10-08 တောင်းဆိုချက်: ‟အကွက် နဲ့ နယ်နိမိတ် Button
//    ကြားမှာ ဟနေတယ်၊ အဲ့ကြားထဲ နံပါတ်ပြနေတာရှိရင် ဖျောက်လိုက်ပါ”)။ အရေအတွက်/zoom အကြိုပြသည်လည်း
//    ခလုတ်၏ အောက်တွင် သီးသန့် pill အဖြစ် မပေါ်တော့ဘဲ **ခလုတ် ထဲတွင်သာ** ပြသည် (ကြားကွက် ထဲ နံပါတ် မကျန်ရ)။
//  · 🏷 base prop ပေးထားလျှင် — အကွက် ဖွင့်ချိန် base မြေပုံ (OSM/ဂြိုဟ်တု) ကို **label မပါ** street
//    tile သို့ ခေတ္တ အစားထိုးသည် — OSM tile ထဲ ရိုက်ပါလာသော အိမ်/အကွက် နံပါတ်များ (z17+)
//    QGIS အကွက် နံပါတ်များနှင့် မရောစေရန်။ ပိတ်လျှင် မူလ base ပြန်ရောက်သည်။
//
//  ဒေတာသည် client/public/plots/ မှ — `cd client && npm run plots:import` ဖြင့် ထုတ်သည်။
//  Server/DB မလိုပါ · မသွင်းရသေးလျှင် ဤခလုတ် လုံးဝ မပေါ်ပါ။
//  .map-box (position: relative) အတွင်းတွင် ထည့်သုံးပါ — mapRef လိုအပ်သည်။
// ============================================================// Tooltip (နံပါတ်) အများဆုံး အရေအတွက် — perf ကာကွယ်ရန်။ permanent tooltip တစ်ခုချင်းစီသည်
// DOM element ဖြစ်ပြီး zoom/pan တိုင်း position ပြန်တွက်သဖြင့် ထောင်ချီ ချိတ်လျှင် နှေးသည်။
// cap ကျော်သည့် feature များတွင် label မပါသော်လည်း အကွက် (canvas) + click popup ရှိနေသည်။
// ⚠️ cap ကို **မြင်ကွင်း (viewport) အတွင်း features** အပေါ်သာ ရေတွက်သည် — ဖိုင် အစီအစဉ် မဟုတ်။
// (ဖိုင် အစီအစဉ် ပထမ 400 ကိုသာ ချိတ်ခဲ့လျှင် ဒေတာ နေရာ ကွဲနေသည့် အတိုင်း တစ် အစုလုံး label လုံးဝ မပေါ်နိုင် —
// ပြဿနာ 2026-09-25: ‟Plot No မပေါ်ဘူး” — 730 အကွက် ဖိုင်တွင် ပထမ 400 က အနောက် အစု၌ စုနေသဖြင့်
// ကြည့်နေသည့် အရှေ့ အစု မှာ label 0 လုံး ကျန်ခဲ့သည်။)
//
// 2026-10-08 — ကန့်သတ်ချက် **အတွင်း** ရွေးချယ်သည့် အစီအစဉ်ကို ပြင်သည် (@see pickLabels · lib/plots.js)။
// ယခင် — မြင်ကွင်း အတွင်း ကွက်များကို **ဖိုင် အစီအစဉ်** (QGIS ထုတ်လုပ်သည့် အစီအစဉ် ≈ မြောက်→တောင်)
// အတိုင်း ပထမ 400 ခု ယူသဖြင့် — 400 ကျော်သည့် ဒေသတွင် မြောက်ဘက် အစုသာ နံပါတ် ပေါ်ပြီး
// တောင်ဘက် (= မြေပုံ အောက်ပိုင်း) လုံးဝ ပျောက်သည် (အသုံးပြုသူ တိုင်ချက်: ‟Zoom တူတူ၊
// အပေါ်ပိုင်းလောက်ပဲ အကွက် ပေါ်တယ်၊ အောက်ရောက်တာနဲ့ အကွက်နံပါတ် ပျောက်တယ်”)။
// ထုတ်လုပ်မှု ဒေတာ (northdagon-1 = 1458 ကွက်) z17 တွင် တိုင်းတာ — မြင်ကွင်း အတွင်း ၅၅၅ ကွက် ·
// padded view (×1.5) တွင် ၇၇၉ ကွက် ရှိသဖြင့် 400 သည် ၅၁% သာ ဖုံးခဲ့သည်။
// ယခု — ၈၀၀ (ထို အထူဆုံး ဒေသကိုပါ အပြည့် ဖုံးရန်) + အလယ်ဗဟို ဦးစားပေး ရွေးချယ်မှု။
// ကန့်သတ်ချက် ကျော်သည့် ဒေတာ (ဥပမာ ၅၀၀၀ ကွက်) တွင်မူ မြင်ကွင်း အလယ်က အကွက်များ ပေါ်မည်။
const MAX_LABELS = 800;

// 🧱 **ချိတ်ထားနိုင်သည့်** label အများဆုံး အရေအတွက် — `unbind` မလုပ်တော့သဖြင့် (ချဲ့/ချုံ့ တိုင်း
// ပြန်ချိတ်ရခြင်း မရှိစေရန် — @see updateLabels) ချိတ်ထားသည့် DOM များက zoom/pan တစ်လျှောက်
// စုလာနိုင်သည်။ ဖိုင် ကြီးလွန်းသည့် layer (အကွက် ၁၀,၀၀၀ ကျော်) တွင် memory မပေါက်စေရ ဤသတ်မှတ်
// အရေအတွက်အထိသာ ချိတ်သည် — ကျော်သည့် ကွက်များတွင် နံပါတ် မပေါ် (မီတာ ချိတ်ထားသည့် ၈၀၀ က
// မြင်ကွင်း အလယ်အလိုက် ရွေးချတ်ခံရဆဲ — တူညီသော ရှုခင်း အသွင်အပြင်)။
const MAX_BOUND_LABELS = 2000;

// 🧱 ညာဘက်အောက်ထောင့် ခလုတ်စု box ကို ဤမျှ (px) ချဲ့၍ စစ်သည် — tooltip သည် anchor ၏ **အလယ်**တွင်
// ရှိသဖြင့် box အပြင်ဘက် အနည်းငယ်မှ anchor ဖြစ်လည် စာသား တစ်ဝက်ခန့် အတွင်းသို့ ကျော်ဝင်နိုင်သည်။
const CORNER_PAD_PX = 12;

// ⚠️ base tile ကို **မထိ**ပါ — ယခင် "အကွက် ဖွင့်ချိန် CARTO no-labels tile ဖြင့် အစားထိုးခြင်း"
// ကို ဖျက်လိုက်သည် (CARTO က API key လိုအပ်လာပြီး key မပါလျှင် watermark tile ပြန် → မြေပုံတစ်ခုလုံး
// "API KEY REQUIRED" ပြခဲ့သည်)။ ဤ component က အကွက် layer များသာ ဆွဲသည် — base က MapPage/SiteMap ၏
// တာဝန် (OSM ↔ ဂြိုဟ်တု) ဖြစ်သည်။
export default function PlotsLayer({ mapRef, pollMs = 60000, prefetch = true, auto = true, interactive = true }) {
  const { t } = useLang();
  const [sets, setSets] = useState([]);
  const [on, setOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState(''); // လက်ရှိ ပြနေသည့် အကွက် အရေအတွက်
  // လက်ရှိ zoom တွင် အကွက် မမြင်ရလျှင် ချဲ့ရမည့် zoom (ဥပမာ { value: 17 } → "zoom 17+")
  const [zoomHint, setZoomHint] = useState(null);
  const [legend, setLegend] = useState([]); // လက်ရှိ ပြနေသည့် layer များ (အရောင် အတိုက်အခံ)

  const groupRef = useRef(null); // L.layerGroup — zoom အလိုက် ပြ/ဖျောက်ရာ
  const layersRef = useRef(new Map()); // id → L.geoJSON (ဆွဲပြီးသား)
  const setsRef = useRef([]);
  const filesRef = useRef(new Map()); // file url → GeoJSON (တစ်ကြိမ် ရယူပြီး ပြန်သုံး)
  const rendererRef = useRef(null); // ⚡ canvas renderer တစ်ခုတည်း — vector အားလုံး ဆွဲရာ
  const prefetchingRef = useRef(new Set()); // ကြိုဆွဲနေသည့် file URL များ — နှစ်ကြိမ် မဆွဲရန်
  const pendingRef = useRef(new Map()); // set.id → build Promise — တစ်ပြိုင်နက် နှစ်ကြိမ် ဆွဲမိုး (zoomend အမြန်)
  const buildSeqRef = useRef(0); // build အစီအစဉ် — ဟောင်း build ပြီးဆုံးလာလျှင် အသစ် group ကို မဖျက်ရ
  // 🏷 label စီမံခန့်ခွဲမှု — tooltip များကို လက်ရှိ မြင်ကွင်းအတွင်း features အပေါ်သာ ချိတ်သည် (MAX_LABELS)။
  // registry — set.id → { set, layer, items: Map(fl → { fl, text, latLng, attached }) } (addLayerOf မှ မှတ်သည်)
  const labelRegRef = useRef(new Map());
  const boundRef = useRef(new Set()); // tooltip ချိတ်ထားပြီးသော fl (updateLabels မှ · ဖျောက်ထားသည့် ဟာလည် ပါ)
  // 👁 လက်ရှိ **မြင်ရနေသည့်** label များ — မမြင်ရသည့်ဟာများကို `unbind` မလုပ်ဘဲ `display` ဖြင့် ဖျောက်
  const shownRef = useRef(new Set());
  const labelSeqRef = useRef(0); // updateLabels အစီအစဉ် — async build ပြီးလျှင် ဟောင်း မပြန်လုပ်ရ
  const zoomSeqRef = useRef(0); // syncZoom အစီအစဉ် — zoom ဟောင်း၏ ရလဒ်က အသစ်ကို မလွှမ်းရ
  const updateLabelsRef = useRef(null); // moveend (pan) တွင် ခေါ်ရန် — syncZoom က label ပြန်ချိန်ရာ
  const aliveRef = useRef(true);
  const onRef = useRef(false); // effect များထဲ နောက်ကျနေသည့် state မဖတ်ရန် (auto-refresh အတွက်)
  const autoRef = useRef(auto); // prop — အလိုအလျောက် (QGIS zoom အတိုင်း)
  // prop — မြေပုံပေါ်ရှိ အကွက် (polygon) များကို click/နှိပ်၍ ရနိုင်/မရနိုင်။
  // `interactive={false}` — **ကြည့်ရှုရန် အလွှာ** အဖြစ်သာ ဆွဲသည် (popup မချိတ် · click များ
  // မြေပုံသို့ တိုက်ရိုက် ရောက်သည်) — ဖောင်တွင် နေရာရွေးခြင်း/ခြံကွက်ဆွဲခြင်းကို
  // အကွက် polygon များက မနှောင့်ယှက်စေရ (MapDrawer ကဲ့သို့ စာရင်းသွင်းသည့် မြေပုံများ)။
  const interactiveRef = useRef(interactive);
  useEffect(() => { interactiveRef.current = interactive; }, [interactive]);
  // ခလုတ်ကို အသုံးပြုသူ ကိုယ်တိုင် နှိပ်ခဲ့ပြီးလျှင် — အလိုအလျောက် ပြန်မဖွင့်/မပိတ်
  // (လူ၏ ဆုံးဖြတ်ချက်ကို လေးစားသည် — မဟုတ်လျှင် ပိတ်ထားလည် နောက် zoom တွင် ပြန်ပေါ်လာမည်)
  const manualRef = useRef(false);
  const autoBusyRef = useRef(false); // အလိုအလျောက် ဖွင့်နေစဉ် — ထပ် ထပ် မခေါ်ရ (render တိုင်း effect လည်သည်)
  // 🧭 **မြေပုံကို လုံးဝ မထိ** (၂၀၂၆-၁၀-၁၂ အသုံးပြုသူ တောင်းဆိုချက် — “အကွက်နှိပ်ရင် ဘာလို့ အကွက်နေရာတွေကို
  // zoom ဖြစ်သွားတာလဲ? ပုံမှန် user ထားတဲ့ zoom မှာပဲ ရှိနေစေချင်တယ်”)။ ယခင် (၂၀၂၆-၁၀-၀၈) က ခလုတ်သည်
  // အကွက် မြင်ရမည့် zoom (z16/17) သို့ ချိန် + အကွက်ရှိရာ ရွှေ့သည် (ထို zoom တွင် မြို့လုံး ဖြန့်ထားသည့်
  // marker များ မြင်ကွင်းအပြင်သို့ ရောက်သဖြင့် ပြန်ပိတ်ချိန် မူလ မြင်ကွင်းသို့ ပြန်ပို့ခဲ့သည်)။
  // ထို အပြုအမူ အားလုံးကို ဖျက်လိုက်ပြီ — ယခု ခလုတ်သည် လက်ရှိ zoom/အလယ်အမှတ်အတိုင်း layer ကိုသာ
  // ဖွင့်/ပိတ်သည် (zoom မရောက်သေးလျှင် “🔍 ချဲ့ကြည့်ရန်” သာ ပြ · ကိုယ်တိုင် ချဲ့လျှင် အကွက်များ ပေါ်လာသည်)။
  useEffect(() => { setsRef.current = sets; }, [sets]);
  useEffect(() => { onRef.current = on; }, [on]);
  useEffect(() => { autoRef.current = auto; }, [auto]);
  // setup မှာ true ပြန်သတ်မှတ်ရမည် — React.StrictMode (dev) က mount→unmount→mount
  // ပြုလုပ်သဖြင့် cleanup သီးသန့် ထားလျှင် aliveRef=false အတိ ကျန်သွားသည်
  // (sets state ဘယ်တော့မှ မရ — ခလုတ် လုံးဝ မပေါ်)။
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);


  const loadIndex = useCallback(() =>
    fetch(PLOTS_INDEX_URL, { cache: 'no-cache', headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (aliveRef.current) setSets(parsePlotsIndex(j).sets);
        return j;
      })
      .catch(() => null), // အကွက် မရှိသည့် deploy — တိတ်တဆိတ် ချန်
  []);

  // ⚡ နောက်ကွယ်မှ ဖိုင် ကြိုဆွဲ (prefetch) — sets ရောက်ပြီးမှ requestIdleCallback (မရလျှင် setTimeout)
  // ဖြင့် geojson ဖိုင်များကို ကြိုတင် ရယူ၍ files cache ထဲ ထားသည် — အသုံးပြုသူက "အကွက်"
  // နှိပ်သည့် အချိန်တွင် network စောင့်ချိန် မရှိတော့ဘဲ ချက်ချင်း ဆွဲပြသည် (cache ထဲမှ ဖတ်)။
  // မဆွဲနိုင်လျှင် တိတ်တဆိတ် ချန် — နှိပ်ချိန်မှာ ပုံမှန် fetch ဆက်လုပ်သည်။
  useEffect(() => {
    if (!sets.length || !prefetch) return undefined;
    const run = () => {
      for (const set of sets) {
        const url = plotsFileUrl(set.file, set.hash);
        if (!url || filesRef.current.has(url) || prefetchingRef.current.has(url)) continue;
        prefetchingRef.current.add(url);
        fetch(url, { headers: { Accept: 'application/json' } })
          .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`plots ${r.status}`))))
          .then((gj) => { if (aliveRef.current) filesRef.current.set(url, gj); })
          .catch(() => { /* cache မရ — နှိပ်ချိန်မှ ပြန်ဆွဲမည် */ })
          .finally(() => { prefetchingRef.current.delete(url); });
      }
    };
    const idle = typeof window !== 'undefined' && window.requestIdleCallback
      ? window.requestIdleCallback(run, { timeout: 4000 })
      : setTimeout(run, 1500);
    return () => {
      if (typeof window !== 'undefined' && window.cancelIdleCallback && idle) window.cancelIdleCallback(idle);
      else clearTimeout(idle);
    };
  }, [sets, prefetch]);

  // index.json — တစ်ကြိမ် ဆွဲ (မရှိ/format မှား → ခလုတ် မပေါ်)
  // cache: 'no-cache' — static server က ၎င်းဖိုင်ကို ၇ ရက် cache ပေးထားသဖြင့်
  // QGIS မှ ပြန်သွင်းပြီးလျှင် အဟောင်း ကိန်းဂဏန်း မပြနိုင်စေရ (revalidate သာ)
  useEffect(() => { loadIndex(); }, [loadIndex]);

  // 🧱 Admin က ဤစာမျက်နှာထဲမှာပဲ အကွက် ဖန်တီး/ဖျက်လျှင် — ၆၀ စက္ကန့် poll ကို မစောင့်ဘဲ
  // ချက်ချင်း ပြန်ဆွဲသည် (QgisImportPanel/ParcelDrawEditor က `plots:refresh` လွှင့်သည်)။
  // ပြန်ဆွဲခြင်းကို အောက်က `[sets]` fingerprint effect က ဆက်လုပ်သည်။
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onRefresh = () => { loadIndex(); };
    window.addEventListener('plots:refresh', onRefresh);
    return () => window.removeEventListener('plots:refresh', onRefresh);
  }, [loadIndex]);

  // 🔄 Auto-update — Admin က QGIS export အသစ် တင်လိုက်လျှင် မြေပုံ ဖွင့်ထားသည့်
  // စာမျက်နှာများတွင် **ချက်ချင်း** ပြောင်းသည် (refresh မလုပ်ရ)။ အချိန်အတိုင်းအတာ
  // တစ်ခုချင်း index.json ၏ fingerprint (layer id+hash+count) ကို စစ်၍ ပြောင်းနေလျှင်
  // sets state ကို အစားထိုးသည် — ပြီးလျှင် layer effect က အသစ် ပြန်ဆွဲသည်။
  // · စာမျက်နှာ ဖျောက်ထားလျှင် (hidden tab) — စစ်မည်မဟုတ် (network မဖြုန်ရန်)
  // · fingerprint မတူမှသာ re-render — တူလျှင် ဘာမှ မလုပ်
  const fpRef = useRef('');
  // layer ဖွင့်ထားသူများတွင် Admin ၏ ပြောင်းလဲမှု (အရောင်/label/zoom · export အသစ်) ကို
  // **အလိုအလျောက်** ပြန်ဆွဲ — fingerprint (= id+hash+count+style+label+zoom) ပြောင်းလျှင်
  useEffect(() => {
    const fp = indexFingerprint(sets);
    const prev = fpRef.current;
    fpRef.current = fp;
    if (!prev || prev === fp) return undefined; // ပထမဆုံး load / မပြောင်း — ဘာမှ မလုပ်
    const map = mapRef.current;
    if (!onRef.current || !map) return undefined; // layer ပိတ်ထား — နောက် ဖွင့်ချိန်တွင် အသစ် ရမည်
    removeLayers();
    (async () => {
      try {
        await buildGroup(map);
        if (aliveRef.current) syncZoom(map);
      } catch { /* ပြန်ဆွဲ မရ — အဟောင်းအတိုင်း ဆက် */ }
    })();
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sets]);

  useEffect(() => {
    if (typeof document === 'undefined' || document.hidden) return undefined;
    if (!(pollMs > 0)) return undefined; // 0 — polling ပိတ် (test/သီးသန့် အသုံးပြုမှု)
    // index.json ဆွဲ (sets state အသစ်) — ပြောင်းလဲမှု စစ်ခြင်း/ပြန်ဆွဲခြင်းကို
    // အထက်က `[sets]` effect က fingerprint နှိုင်း၍ လုပ်သည်။ ⚠️ ဤနေရာတွင် fpRef ကို
    // ကြိုတင် မသတ်မှတ်ရ — သတ်မှတ်လျှင် ထို effect က "မပြောင်း" ဟု မှတ်မိသွားမည်။
    const timer = setInterval(() => { if (!document.hidden) loadIndex(); }, pollMs);
    return () => clearInterval(timer);
  }, [loadIndex, pollMs]);

  /**
   * QGIS zoom အပိုင်းအခြား အတိုင်း — မြေပုံ zoom ရောက်သည်နှင့် layer များကို **အလိုအလျောက်** ဖွင့်သည်
   * (ခလုတ် နှိပ်ရန် မလို — QGIS web map ကဲ့သို့)။
   *  · လူက ခလုတ် နှိပ်ပြီးသား (manualRef) · ပိတ်ထားခြင်း · auto prop မလိုလျှင် — ဘာမှ မလုပ်
   *  · ⚠️ zoom ကို မချိန် · မြေပုံကို မရွှေ့ — zoom အပိုင်းအခြား ရောက်ပြီးသား ဖြစ်သဖြင့်
   *    (မြင်ရမည့် layer များသာ ဆွဲသည့် lazy build ကလည်း ရောက်နေသည့် layer ကိုသာ ဆွဲသည်)
   */
  const tryAuto = useCallback((map) => {
    if (!autoRef.current || manualRef.current || onRef.current) return;
    const m = map || mapRef.current;
    if (!m || !setsRef.current.length) return;
    let view = null;
    try {
      const b = m.getBounds();
      if (b && typeof b.getSouth === 'function') view = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
    } catch { view = null; /* မြေပုံ မရ — မြင်ကွင်း စစ်ခြင်း ကျော် */ }
    if (!autoShowAtView(setsRef.current, m.getZoom(), view)) return;
    if (autoBusyRef.current) return;
    autoBusyRef.current = true;
    // silent=true — အလိုအလျောက် ဖြစ်သဖြင့် သတိပေးစာ မလွှင့် (open က zoom/မြင်ကွင်း မထိ)
    Promise.resolve(open({ silent: true })).finally(() => { autoBusyRef.current = false; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** layer အသစ် ဆွဲပြီးတိုင်း/zoom ပြောင်းပြီးတိုင်း — zoom အလိုက် layer များ ပြ/ဖျောက် + လိုအပ်လျှင် lazy ဆွဲ + legend/info မွမ်းမံ */
  const syncZoom = useCallback(async (map) => {
    const group = groupRef.current;
    if (!map || !group) return;
    // 🔁 အစီအစဉ် (seq) — zoom မြန်မြန် ဆက်တိုက် ပြောင်းလျှင် (ဥပမာ ခလုတ် နှိပ်၍ fitBounds က z13 သို့
    // ရောက်ပြီး ချက်ချင်း z16 သို့ ပြန်ချိန်သည့် အခါ) **အဟောင်း zoom ၏ ရလဒ်** သည် fetch/await
    // ကြောင့် နောက်ကျမှ ပြီး၍ အသစ်၏ legend/group membership ကို လွှမ်းမိုးတတ်သည် —
    // ခလုတ် ဖွင့်ထားသော်လည်း အကွက် မပေါ်ဘဲ legend က ရပ်ကွက် ဖြစ်နေခဲ့သည် (၂၀၂၆-၁၀-၀၈ တိုင်းတာ)။
    // နောက်ဆုံး ခေါ်ဆိုမှုသာ ရေးရမည် — ဟောင်းများ ရလဒ် မတင်တော့။
    const seq = ++zoomSeqRef.current;
    const z = map.getZoom();
    const show = visibleSets(setsRef.current, z);

    // ⚡ lazy — မြင်ရမည့် layer ကို ဆွဲထားခြင်း မရှိသေးလျှင် ဤနေရာမှသာ ဆွဲသည်
    // (နှိပ်ချက်မှာ မမြင်ရသည့် layer အားလုံး ကြိုဆွဲရခြင်း မရှိ — နှေးမှု အကြောင်းရင်း)
    const missing = show.filter((s) => !layersRef.current.has(s.id));
    for (const set of missing) {
      try { await addLayerOf(map, set); } catch { /* fetch မရ — နောက် zoomend တွင် ပြန်စစ် */ }
      if (seq !== zoomSeqRef.current) return; // zoom အသစ် ဝင်လာ — ဤရလဒ် မလိုတော့
    }
    if (seq !== zoomSeqRef.current) return;

    // ⚠️ ယခင် ဤနေရာတွင် layer တစ်ခုလုံး၏ feature **တိုင်း**ကို ဖြတ်၍ bound tooltip များကို ပြန် style
    // လုပ်ခဲ့သည် (zoom တစ်ချက် = feature ၁၅၀၀ × getBounds + projection)။ ယခု — `updateLabels` သည်
    // လက်ရှိ **မြင်ရသည့်** label များကိုသာ တစ်ကြိမ် style လုပ်သဖြင့် ထို ပတ်လမ်း မလိုတော့ပါ
    // (ဖျောက်ထားသည့် label များကို ပြန်ပေါ်ချိန်တွင် style လုပ်သည်)။
    const showIds = new Set(show.map((s) => s.id));
    for (const [id, layer] of layersRef.current) {
      const want = showIds.has(id);
      const has = group.hasLayer(layer);
      if (want && !has) group.addLayer(layer);
      if (!want && has) group.removeLayer(layer);
    }
    // 🏷 label များ — မြင်ကွင်းအတွင်း features အပေါ်သာ ချိတ်/ဖျုတ် (MAX_LABELS · ဖိုင် အစီအစဉ် မဟုတ်)
    await updateLabels(map);
    if (seq !== zoomSeqRef.current) return; // အသစ် ဝင်လာပြီ — ဤ legend/info/hint မတင်ရ
    const ward = areaLabel(setsRef.current);
    setLegend(show.map((s) => ({
      id: s.id,
      color: s.style.fill || (s.kind === 'plot' ? '#14b8a6' : '#1b9bff'),
      label: s.kind === 'plot' ? s.label : (ward || s.label),
      count: s.count,
    })));
    const plots = show.filter((s) => s.kind === 'plot').reduce((n, s) => n + s.count, 0);
    setInfo(plots ? String(plots) : '');
    // အကွက် မမြင်ရလျှင် ချဲ့ရမည့် zoom — (က) minZoom အောက် ရောက်နေလျှင် (ခ) minZoom ရောက်ပြီး
    // ဖြစ်သော်လည်း Ward ဦးစားပေး စည်းမျဉ်းက ဖျောက်ထားလျှင် (zoomHintFor — lib/plots.js)
    const need = plots ? null : zoomHintFor(setsRef.current, z);
    setZoomHint(need == null ? null : { value: need });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // zoom ပြောင်းတိုင်း အလိုက် (mapRef.current သည် မြေပုံ ဖန်တီးပြီးမှ ရှိလာသည် — render တိုင်း စစ်)
  const attachedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return undefined;
    // မြေပုံ ရောက်ပြီးသား (မဆွဲနိုင်သေးလျှင်) — index ရောက်နေလျှင် အလိုအလျောက် ဖွင့်/မဖွင့် စစ်
    tryAuto(map);
    if (attachedRef.current) return undefined;
    attachedRef.current = true;
    const onZoom = () => { syncZoom(map); tryAuto(map); };
    // မြေပုံ ရွှေ့တိုင်း (pan) လည်း စစ် — ဒေတာ နေရာထဲ ရောက်လာလျှင် အလိုအလျောက် ပေါ်ရန်။
    // ⚠️ pan တွင် syncZoom မခေါ်ရ — label အရွယ် ပြန်တွက်ခြင်း/legend state များသည်
    // ရွှေ့တိုင်း ပြန်လုပ်ရသဖြင့် နေရာမှား နှေးသွားမည် (zoomend တွင်သာ လိုအပ်သည်)
    // 🏷 pan ပြီးတိုင်း — မြင်ကွင်းအတွင်း label များ ပြောင်းလဲနိုင်သဖြင့် ပြန်စစ် (syncZoom က နှေးသွားနိုင်သဖြင့် updateLabels တစ်ခုတည်း)
    const onMove = () => { tryAuto(map); if (updateLabelsRef.current) updateLabelsRef.current(map); };
    map.on('zoomend', onZoom);
    map.on('moveend', onMove);
    return () => {
      map.off('zoomend', onZoom);
      map.off('moveend', onMove);
      attachedRef.current = false;
    };
  });

  // unmount — layer များ ရှင်း
  useEffect(() => () => {
    const map = mapRef.current;
    if (map && groupRef.current) { try { map.removeLayer(groupRef.current); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
    groupRef.current = null;
    layersRef.current = new Map();
    labelRegRef.current = new Map();
    boundRef.current = new Set();
    shownRef.current = new Set();
    labelSeqRef.current += 1;
  }, [mapRef]);

  async function loadSet(set) {
    const url = plotsFileUrl(set.file, set.hash);
    if (!url) throw new Error('bad file');
    if (!filesRef.current.has(url)) {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`plots ${res.status}`);
      filesRef.current.set(url, await res.json());
    }
    return filesRef.current.get(url);
  }

  /** QGIS label — font · အရောင် · halo (buffer) · offset အားလုံး style ဖိုင်အတိုင်း */
  const labelOf = (set, raw) => {
    if (raw == null || raw === '') return '';
    return /plot|lot|ကွက်/i.test(String(set.labelField || '')) ? normalizeLot(raw) : String(raw);
  };

  /**
   * Label အရွယ် — QGIS ကိန်း (ဥပမာ Plot_No 13px · Ward 130px) ကို ceiling အဖြစ် ထား၍
   * ထို feature (polygon) မြေပုံပေါ်တွင် မည်မျှ ကြီးသည်ကို ကြည့်ပြီး အံဝင်သည့် အရွယ် ချိန်သည်
   * (zoom ပြောင်းတိုင်း ပြန်ချိန် — နယ်နိမိတ် ကျော်လွန်ခြင်း မရှိစေရ)။
   */
  /**
   * feature (polygon) ၏ lat/lng bounds — **တစ်ကြိမ်သာ တွက်၍** layer ပေါ် မှတ်ထားသည်။
   * ⚠️ `fl.getBounds()` သည် ခေါ်တိုင်း LatLngBounds အသစ် တည်၍ vertex တိုင်းကို LatLng အဖြစ်
   * ပြန်ပြောင်းသဖြင့် (အကွက် ၁၅၀၀ ခန့် တွင် object သောင်းနှင့်ချီ) — zoom/pan တိုင်း နှစ်ကြိမ်
   * (syncZoom + updateLabels) ခေါ်သည့် ဤလမ်းတွင် အလဟဿ ကြီးသည်။ bounds သည် feature တစ်ခုလျှင်
   * မပြောင်းသဖြင့် cache လုပ်နိုင်သည် (layer အသစ် ဆွဲတိုင်း layer object အသစ် — cache အလိုအလျောက် ပျောက်)။
   */
  const boundsOf = (fl) => {
    if (fl.__plotBounds) return fl.__plotBounds;
    const b = fl.getBounds();
    if (b) fl.__plotBounds = b;
    return b;
  };

  /** feature (polygon) ၏ မြေပုံပေါ် အရွယ် (px) — bbox ကို container point ၂ ခု ပြောင်း၍ တွက် */
  const boxOf = (fl, map) => {
    if (!fl || !map || typeof fl.getBounds !== 'function') return null;
    try {
      const b = boundsOf(fl);
      const sw = map.latLngToContainerPoint(b.getSouthWest());
      const ne = map.latLngToContainerPoint(b.getNorthEast());
      return { w: Math.abs(ne.x - sw.x), h: Math.abs(ne.y - sw.y) };
    } catch { return null; /* မြေပုံ မရ — QGIS အရွယ်အတိုင်း ထား */ }
  };

  /**
   * 🧱 ညာဘက်အောက်ထောင့် ခလုတ်စု (`.map-corner-stack`) ၏ မျက်နှာပြင် box — မြေပုံ container px
   * အဖြစ် ({x, y} = ဘယ်ထိပ် · {w, h} = အကျယ်/အမြင့်)။
   *
   * ⚠️ ခလုတ်စုသည် `.map-box` ထဲ (မြေပုံ container ၏ **ညီအစ်ကို** — အထဲ မဟုတ်) တွင် ရှိသဖြင့်
   * `map.getContainer()` တစ်ခုတည်း ဆဲါလျှင် မတွေ့ပါ — `.map-box` (မရလျှင် parent) မှ ရှာသည်။
   * box မရ/မြေပုံ မရ လျှင် null — updateLabels က မစစ်ထုတ်ဘဲ ဆက်လုပ်သည် (label များ ပုံမှန်အတိုင်း)။
   */
  const cornerBoxOf = (map) => {
    try {
      const container = map && typeof map.getContainer === 'function' ? map.getContainer() : null;
      if (!container || typeof container.getBoundingClientRect !== 'function') return null;
      const host = (container.closest && container.closest('.map-box')) || container.parentElement || container;
      const stack = host && host.querySelector ? host.querySelector('.map-corner-stack') : null;
      if (!stack || typeof stack.getBoundingClientRect !== 'function') return null;
      const cr = container.getBoundingClientRect();
      const sr = stack.getBoundingClientRect();
      if (!sr || !(sr.width > 0) || !(sr.height > 0)) return null;
      return { x: sr.left - cr.left, y: sr.top - cr.top, w: sr.width, h: sr.height };
    } catch { return null; /* မြေပုံ/box မရ — မစစ်ထုတ် */ }
  };

  /**
   * 🏷 label ၏ anchor (polygon အတွင်းအမှတ် · မရလျှင် bbox အလယ်) ကို မြေပုံ container px အဖြစ်
   * — label ကို ထို အမှတ်တွင် ချထားသဖြင့် ထောင့် ခလုတ်စု အောက် ကျ/မကျ ဤ အမှတ်ဖြင့် စစ်သည်။
   * မရ/မမှန် လျှင် null — ချိတ်ခြင်း ကို မပိတ်ရ (anchor မရသည့် ကွက်များ နံပါတ် မဆုံးရှုံးစေရ)။
   */
  const labelAnchorPx = (item, map) => {
    if (!item || !map || typeof map.latLngToContainerPoint !== 'function') return null;
    let anchor = item.latLng;
    if (!anchor && item.fl && typeof item.fl.getBounds === 'function') {
      try {
        const b = item.fl.getBounds();
        anchor = b && typeof b.getCenter === 'function' ? b.getCenter() : null;
      } catch { anchor = null; }
    }
    if (!anchor) return null;
    try { return map.latLngToContainerPoint(anchor); } catch { return null; }
  };

  const styleLabelEl = (set, el, layer, map) => {
    if (!el) return;
    const s = set.style || {};
    if (s.labelFont) el.style.font = s.labelFont;
    // 🖋 နံပါတ် အထူ — `font` shorthand သည် font-weight ကို reset လုပ်သဖြင့် **အလွန်** ချိန်ရမည်။
    // မသတ်မှတ်ထားလျှင် (null) — CSS မူလ (`.plot-label` 600 · `.plot-label-area` 800) အတိုင်း ထား
    el.style.fontWeight = s.labelWeight ? String(s.labelWeight) : '';
    if (s.labelColor) el.style.color = s.labelColor;
    // feature ၏ မြေပုံပေါ် အရွယ် (px) — (၁) အံဝင်သည့် label အရွယ် ချိန်ရန် (၂) zoom အဝေးတွင်
    // နံပါတ်များ တစ်ခုပေါ်တစ်ခု ထပ်၍ မြေပုံ ဖုံးမသွားစေရန် label ဖျောက်/ပြ ဆုံးဖြတ်ရန်
    const box = boxOf(layer, map);
    if (box) {
      const fits = labelFitsOnBox({ boxWidthPx: box.w, boxHeightPx: box.h });
      el.style.display = fits ? '' : 'none';
      // မမြင်ရလျှင် အရွယ် တွက်စရာ မလို — ပြန်မြင်ရချိန် (zoomend) တွင် ပြန်တွက်သည်
      if (fits) el.style.fontSize = `${fitLabelPx({ qgisPx: s.labelPx, boxWidthPx: box.w, boxHeightPx: box.h })}px`;
    }
    // 🖍 နံပါတ် အနားလိုက် — QGIS text buffer ကို **stroke** အဖြစ် (blur/shadow မဟုတ်)။
    // `paint-order: stroke fill` က `.plot-label` CSS ထဲ (label တိုင်း တူညီသဖြင့် inline မလို)။
    // တန်ဖိုး မရှိလျှင်လည်း အမြဲ ရေးရမည် — style ပြောင်းချိန် အနားလိုက် အဟောင်း မကျန်စေရ။
    el.style.webkitTextStroke = haloStrokeOf(s.haloColor, s.haloWidth);
    if (s.offsetX) el.style.marginLeft = `${s.offsetX}px`;
    if (s.offsetY) el.style.marginTop = `${s.offsetY}px`;
  };

  /**
   * 🏷 label တစ်ခုကို **မမြင်ရ**စေခြင်း — `display: none` သာဖြစ်သည် (`unbind` မလုပ် — @see updateLabels)။
   * tooltip DOM ကို ချန်ထား၍ နောက် ပြန်ပေါ်လျှင် ထို DOM ကိုပင် ပြန်သုံးသည်။
   */
  const hideLabelEl = (fl) => {
    try {
      const tip = fl.getTooltip && fl.getTooltip();
      const el = tip && tip.getElement && tip.getElement();
      if (el) el.style.display = 'none';
    } catch { /* mock များ/ပုံစံ မမှန် — ဖျောက်ခြင်း ကျော် */ }
  };

  /**
   * 🏷 label တစ်ခုကို **မြင်ရ**စေသည် — `display` ပြ + QGIS style (font/အရောင်/halo/အရွယ်) ချိန် +
   * အတွင်းအမှတ် (interior point) တွင် ချထား။ zoom တိုင်း ခေါ်သည် — QGIS ကိန်းအရွယ်သည် feature ၏
   * မြေပုံပေါ် အရွယ်အပေါ် မူတည်သဖြင့် ချဲ့/ချုံ့ တိုင်း ပြန်ချိန်ရမည် (ဖျောက်ထားခဲ့သည့် ဟာလည် ပြန်ချိန်)။
   * ⚠️ `'tooltipopen'` handler ကို item တစ်ခုလျှင် **တစ်ကြိမ်သာ** ချိတ် — ထပ်ချိတ်လျှင် handler များ စုလိုက်
   * သဖြင့် (`fl.on` က ရှင်းမပစ်) memory ကြီးသွားမည်။
   */
  const showLabelEl = (item, set, map) => {
    try {
      if (!item.attached) {
        item.attached = true;
        item.fl.on('tooltipopen', (e) => styleLabelEl(set, e.tooltip && e.tooltip.getElement && e.tooltip.getElement(), item.fl, map));
      }
      const tip = item.fl.getTooltip && item.fl.getTooltip();
      const el = tip && tip.getElement && tip.getElement();
      if (el && el.style.display === 'none') el.style.display = ''; // ဖျောက်ထားခဲ့သည့် ဟာ — ပြန်ပြ
      if (tip && item.latLng) tip.setLatLng([item.latLng[0], item.latLng[1]]);
      if (el) styleLabelEl(set, el, item.fl, map);
    } catch { /* mock များ/ပုံစံ မမှန် — label သာ ပြ */ }
  };

  /**
   * 🏷 label များကို **လက်ရှိ မြင်ကွင်းအတွင်း features** အပေါ်သာ ချိတ်/ဖျုပ် (MAX_LABELS အတိုင်း)။
   * ဖိုင် အစီအစဉ် ပထမ 400 ကို ချိတ်ခြင်း မဟုတ်တော့ — ဒေတာ နေရာ ကွဲနေသည့် ဖိုင် (ဥပမာ
   * အနောက်/အရှေ့ အစု နှစ်ခု) တွင်လည်း ကြည့်နေသည့် အစုမှာ နံပါတ်များ အမြဲ ပေါ်သည်။
   * pan/zoom ပြီးတိုင်း ခေါ်သည် — ချိတ်ပြီးသား tooltip များကို မထိဘဲ ကွဲသည့်များကိုသာ ပြောင်းသည်
   * (DOM လုပ်ငန်း အနည်းဆုံး)။ view မရလျှင် ဘာမှ မလုပ် (မူလ အခြေအနေ ဆက်)။
   * ⚠️ 2026-10-08 — (က) ဤ zoom တွင် နံပါတ် မထည့်နိုင်သည့် (feature သေးလွန်းသည့်) ကွက်များကို
   *             မူလက **ချိတ်ပြီးမှ** `display:none` လုပ်သဖြင့် zoom အဝေး (z15–16) တွင် DOM ရာနှင့်ချီ
   *             အလကား ဖန်တီး၍ cap ကို ဖြုန်းခဲ့သည် — ယခု မချိတ်တော့ (box ကို ကြိုစစ်)။
   *             (ခ) ရွေးချယ်မှုကို ဖိုင် အစီအစဉ် အစား **မြင်ကွင်း အလယ်ဗဟို ဦးစားပေး** ဖြင့် ရွေးသည်     *             (@see pickLabels) — ဖိုင် အစီအစဉ်အတိုင်း ဖြတ်လျှင် မြောက်ဘက် အစုသာ ပေါ်ခဲ့သည်။
     *             (ဂ) ညာဘက်အောက်ထောင့် ခလုတ်စု (`.map-corner-stack` — အကွက်/နယ်နိမိတ် ခလုတ်များ) ၏
     *             မျက်နှာပြင် ဧရိယာ အောက်တွင် ကျသည့် label များကို ချန်သည် — ခလုတ် ၂ ခု ကြားကွက်
     *             ထဲမှ အကွက်နံပါတ် ခိုးပေါ်ခြင်း ကာရန် (2026-10-08၊ @see pointInRect · lib/plots.js)။
     */
  const updateLabels = useCallback(async (map) => {
    const group = groupRef.current;
    if (!map || !group) return;
    // 🏷 ဗဟိုချက်ချိန်ကို CSS က လုပ်နိုင်သည့် browser တွင် Leaflet ၏ offsetWidth/Height ဖတ်ချက်
    // (label တစ်ခုစီ forced reflow → zoom တွင် ရာနှင့်ချီ · @see lib/plotLabelDom.js) ကို ဖယ်ရှားသည်။
    // ⚠️ updateLabels ခေါ်စဉ် **တစ်ကြိမ်သာ** စစ် — label တစ်ခုစီ စစ်လျှင် အလဟဿ ဖြစ်သည်
    const fastLabelPos = labelCenterSupported();
    let view = null;
    try {
      const b = map.getBounds();
      if (b && typeof b.getSouth === 'function') view = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
    } catch { view = null; }
    if (!view) return; // မြင်ကွင်း မရ — မှတ်ထားသည့် label များ ဆက်သုံး
    const seq = ++labelSeqRef.current;
    // ဤ zoom တွင် နံပါတ် ပြနိုင်သည့် ကွက်များသာ စာရင်း (box မရ = မြေပုံ မရ — ချိတ်သည်)
    const candidates = [];
    // 🧱 ထောင့် ခလုတ်စု box (မြေပုံ မရ/null လျှင် null) — ၎င်း အောက်တွင် နံပါတ် မပေါ်စေရ
    const corner = cornerBoxOf(map);
    for (const entry of labelRegRef.current.values()) {
      if (!group.hasLayer(entry.layer)) continue; // zoom အပိုင်းအခြား ပြင်ပ — ချိတ်ထားသူများနှင့် မထိ
      for (const item of entry.items.values()) {
        if (!item.latLng) continue;
        const box = boxOf(item.fl, map);
        if (box && !labelFitsOnBox({ boxWidthPx: box.w, boxHeightPx: box.h })) continue;
        // 🧱 ညာဘက်အောက်ထောင့် ခလုတ်စု (အကွက်/နယ်နိမိတ်) အောက် ကျလျှင် ချန် — ကြားကွက် ထဲ နံပါတ် မပေါ်ရ
        if (corner && pointInRect(labelAnchorPx(item, map), corner, CORNER_PAD_PX)) continue;
        candidates.push({ item, set: entry.set });
      }
    }
    // 🏷 padded view အတွင်း ကွက်များထဲမှ မြင်ကွင်း အလယ် အနီးဆုံး MAX_LABELS ခု
    const want = pickLabels(candidates, view, { max: MAX_LABELS });
    const wantSet = new Set(want.map((w) => w.item.fl));
    // 🏷 မမြင်ရတော့သည့် label များကို **`unbind` မလုပ်တော့** — `display: none` ဖြင့်သာ ဖျောက်သည်။
    //
    // ⚠️ အကွောင်းရင်း (၂၀၂၆-၁၀-၁၆ တိုင်းတာချက် — Chromium 1200 အကွက်/800 label တွင်):
    //   · tooltip တစ်ခု ဖန်တီး/ဖျက် (bind/unbind) = **~1ms** (DOM + Leaflet tooltip ၏ compositing layer)
    //     → ၈၀၀ ကွက် အတွက် ~၈၀၀ms။
    //   · `display` style တစ်ခု ရေးခြင်း = ~0.01ms → ၈၀၀ ကွက် ~၂ms။
    // ယခင် နည်းလမ်းတွင် zoom အဆင့် တစ်ဆင့် ကူးတိုင်း (label အံဝင်/မဝင် ပြောင်းတိုင်း) — ၈၀၀ ခု
    // ဖြုတ်၍ ပြန်ချိတ်သဖြင့် **~၀.၈ စက္ကန့် ရပ်သည်** (အသုံးပြုသူ တိုင်ချက် — “Zoom in, Zoom out မှာ
    // QGIS Data လွတ်တာ အရမ်းကြာ”)။ ယခု — တစ်ကြိမ် ချိတ်ပြီးသား DOM ကိုပင် ပြန်သုံးသဖြင့်
    // ကူးတိုင်း ~၂ms (ဆိုလိုသည်မှာ ချုံ့/ချဲ့ တိုင်း နှေး​တော့မည် မဟုတ်)။
    for (const fl of [...shownRef.current]) {
      if (wantSet.has(fl)) continue;
      hideLabelEl(fl);
      shownRef.current.delete(fl);
    }
    for (const { item, set } of want) {
      if (!boundRef.current.has(item.fl)) {
        if (seq !== labelSeqRef.current) return; // ခေါ်ဆိုမှု အသစ် ဝင်လာ — ရပ်
        if (boundRef.current.size >= MAX_BOUND_LABELS) continue; // 🧱 memory ကာကွယ်ရန် (@see MAX_BOUND_LABELS)
        if (typeof item.fl.bindTooltip !== 'function') continue;
        item.fl.bindTooltip(item.text, {
          permanent: true,
          direction: 'center',
          interactive: false,
          className: `plot-label${set.kind === 'plot' ? '' : ' plot-label-area'}`,
        });
        boundRef.current.add(item.fl);
        // 🏷 နေရာချခြင်း — CSS က ဗဟိုချက်ချိန်သည့် browser များတွင် Leaflet ကို offset မတွက်ခိုင်း
        // (offsetWidth/Height ဖတ်ချက် = forced reflow · zoom တစ်ချက်လျှင် label အရေအတွက် အတိုင်း)
        if (fastLabelPos) {
          try { applyFastLabelPosition(L, item.fl.getTooltip && item.fl.getTooltip()); } catch { /* mock — မူလ အတိုင်း */ }
        }
      }
      showLabelEl(item, set, map);
      shownRef.current.add(item.fl);
    }
  }, []);
  useEffect(() => { updateLabelsRef.current = updateLabels; }, [updateLabels]);

  /** layer တစ်ခု ဆွဲ (lazy — မြင်ရမည့် zoom တွင်မှ syncZoom/buildGroup မှ ခေါ်သည်) + group ထဲ ထည့် */
  const addLayerOf = async (map, set) => {
    const group = groupRef.current;
    if (!group || layersRef.current.has(set.id)) return;
    // zoomend အမြန်ဆက်တိုင်း syncZoom နှစ်ခု တစ်ပြိုင်နက် ဝင်လာနိုင်သည် —
    // တစ်ခုသာ ဆွဲ၍ ကျန်သည် ထို Promise ကို စောင့်သည် (layer နှစ်ခု ထပ်တပ်မိုး)
    const inflight = pendingRef.current.get(set.id);
    if (inflight) return inflight;
    const build = (async () => {
      const gj = await loadSet(set);
      const feats = Array.isArray(gj?.features) ? gj.features : [];
      // fetch ကြာစဉ် group ပြောင်း/layer အခြား နေရာမှ ဆွဲပြီးသွားလျှင် — ရပ်
      if (groupRef.current !== group || layersRef.current.has(set.id) || !feats.length) return;
      const isPlot = set.kind === 'plot';
      // ⚡ canvas renderer တစ်ခုတည်း — အကွက် ၃၈၆ ကွက်ကို SVG path ၃၈၆ ခု (DOM ကြီးမား)
      // အစား canvas တစ်ခုတည်းဖြင့် ဆွဲသဖြင့် ဖွင့်မှု/zoom များ အမြန်ဖြစ်သည်
      // (tooltip/popup များသည် DOM ပေါ်တွင် သီးခြား ကျန်သည်)။
      const renderer = rendererRef.current || (rendererRef.current = L.canvas({ padding: 0.3 }));
      const ward = areaLabel(setsRef.current);
      // 🏷 label registry — tooltip ချက်ချင်း မချိတ် (လက်ရှိ မြင်ကွင်းအတွင်းမှသာ updateLabels က ချိတ်သည်)
      const reg = { set, layer: null, items: new Map() };
      labelRegRef.current.set(set.id, reg);
      const layer = L.geoJSON(gj, {
        renderer,
        // ကြည့်ရှုရန် အလွှာ (interactive=false) — click များသည် အောက်ရှိ မြေပုံသို့ ရောက်သည်
        // (မြေပုံပေါ် နေရာရွေးချယ်ခြင်း/ခြံကွက်ဆွဲခြင်း မပျက်စေရ)
        interactive: interactiveRef.current !== false,
        // QGIS style — အရောင် · အထူ · fill ဖျော့မှု (Admin ချိန်ညှိနိုင်)။
        // fillOpacity — rgba() ထဲ alpha ပါပြီးသားလျှင် 1 ကိုသာ ဆက်သုံး (နှစ်ဆ ဖျော့မိစေရန် မဟုတ်);
        // Admin က fillOpacity (0..1) ချိန်ထားလျှင် ထိုတန်ဖိုး — hex fill တွင် ထိုမျှ ဖျော့သည်။
        style: {
          color: set.style.stroke || '#0f766e',
          weight: Math.max(1, set.style.weight || 1),
          // 🖌 အဖြည့် ပုံစံ (QGIS Fill style) — hatch/dense လျှင် CanvasPattern ·
          // `No Brush` လျှင် transparent · Solid/မရလျှင် အရောင် (lib/plotPatterns.js)
          fillColor: fillPatternValue(set.style),
          fillOpacity: set.style.fillOpacity != null && Number.isFinite(Number(set.style.fillOpacity)) ? Number(set.style.fillOpacity) : 1,
        },
        className: isPlot ? 'plot-parcel' : 'plot-area',
        onEachFeature: (feature, fl) => {
          const raw = set.labelField ? feature?.properties?.[set.labelField] : null;
          // label စာသား — Admin ရွေးထားသည့် ကော်လံများ (Plot No · Ward · အကျယ်) ကို ' · ' ဖြင့် ဆက်သည်
          const text = labelTextOf(set, feature) || labelOf(set, raw);
          if (text) {
            // Leaflet က vector tooltip ကို bbox-center မှာ ထားသည် — စပ်နေသော အကွက်များတွင်
            // နံပါတ်က အကွက်အပြင် ရောက်သည် (QGIS မှာ အတွင်းမှာသာ)။ polygon အတွင်း
            // အမှတ် တွက်ပြီး ထိုနေရာမှာ ချထားသည် (latLng fallback = null ဆို bbox-center)။
            let latLng = null;
            try { latLng = labelPointOf(feature?.geometry); } catch { /* ပုံစံမမှန် — bbox-center */ }
            // 🏷 registry ထဲ မှတ် — tooltip ချိတ်ခြင်းကို updateLabels (မြင်ကွင်း) က ဆုံးဖြတ်သည်
            reg.items.set(fl, { fl, text, latLng });
          }
          // popup — interactive အလွှာ (ခလုတ်/မြေပုံ ကြည့်ရန်) တွင်သာ
          if (isPlot && interactiveRef.current !== false) {
            const parts = [`${t('အကွက်အမှတ်')} ${normalizeLot(raw)}`];
            if (ward) parts.push(ward);
            // 🧭 Get Direction (၂၀၂၆-၁၀-၀၈ တောင်းဆိုချက် — “အကွက်ရှာရင်လဲ Get Direction ပေါ်စေချင်တယ်”) —
            // property marker popup များနှင့် တူညီစွာ အကွက် popup ထဲတွင်ပါ Google Maps လမ်းကြောင်းပြ ချိတ်သည်။
            // destination — အကွက်၏ label anchor (မရလျှင် bounds အလယ်) · နှစ်ခုလုံး မရလျှင် link မချ
            let dest = null;
            try { dest = labelPointOf(feature?.geometry); } catch { /* ပုံစံမမှန် — bounds အလယ် သုံး */ }
            if (!dest) {
              try {
                const b = fl.getBounds && fl.getBounds();
                if (b && typeof b.isValid === 'function' && b.isValid()) { const c = b.getCenter(); dest = [c.lat, c.lng]; }
              } catch { /* မရ — link မချ */ }
            }
            // ⚠️ စာသား အတို (၂၀၂၆-၁၀-၀၈ တောင်းဆိုချက် — “စာအရမ်းရှည်တယ် · လမ်းကြောင်းပြ လောက်ဆိုရပြီ”)
            const nav = dest
              ? `<a class="mm-nav" href="https://www.google.com/maps/dir/?api=1&destination=${Number(dest[0])},${Number(dest[1])}" target="_blank" rel="noreferrer">🧭 ${t('လမ်းကြောင်းပြ')}</a>`
              : '';
            fl.bindPopup(
              `<div class="map-marker-popup"><div class="mm-body"><div class="mm-title">${parts.join(' · ')}</div></div>${nav}</div>`,
              { className: 'map-marker-popup-wrap' }
            );
          }
        },
      });
      reg.layer = layer;
      layersRef.current.set(set.id, layer);
      group.addLayer(layer);
    })();
    pendingRef.current.set(set.id, build);
    try { await build; } finally { pendingRef.current.delete(set.id); }
  };

  /** group (ဗလာ) ဖန်တီး၍ မြေပုံပေါ် ထည့် — layer များကို လက်ရှိ zoom တွင်မှ lazy ဆွဲသည် */
  const buildGroup = async (map) => {
    // ⚠️ build နှစ်ခု တစ်ပြိုင်နက် ဝင်လျှင် (async ဆွဲနေစဉ် refresh ရောက်) အသစ် group ပေါ်
    // ဟောင်း layer များ ထပ်တပ်နိုင်သဖြင့် — အစီအစဉ် (seq) ဖြင့် ကာသည်
    const seq = ++buildSeqRef.current;
    const group = L.layerGroup();
    const prevGroup = groupRef.current;
    groupRef.current = group;
    if (prevGroup && prevGroup !== group) {
      try { map.removeLayer(prevGroup); } catch { /* ဖျက်ပြီးသား */ }
    }
    group.addTo(map);
    // lazy ဆွဲ — လက်ရှိ zoom တွင် မြင်ရမည့် layer များသာ (မမြင်ရသည့် layer ကို မဆွဲပါ)
    const show = visibleSets(setsRef.current, map.getZoom());
    let built = 0;
    for (const set of show) {
      // ဆွဲနေစဉ် unmount/ပိတ်/build အသစ် ဝင်လာလျှင် — ဤ build ၏ ရလဒ် မတပ်တော့
      if (!aliveRef.current || groupRef.current !== group || buildSeqRef.current !== seq) return;
      try { await addLayerOf(map, set); built += 1; } catch { /* layer တစ်ခု မရ — ကျန်များ ဆက် */ }
    }
    // မြင်ရမည့် layer ရှိလျှင်လည်း တစ်ခုမှ မဆွဲနိုင် (network ပြတ်စသည်) — ခလုတ် ပြန်ပိတ်ရန် အမှား ပြန်ပစ်
    if (show.length && !built) throw new Error('plots unavailable');
  };

  const removeLayers = () => {
    const map = mapRef.current;
    buildSeqRef.current += 1; // ဆွဲနေသည့် build ရပ် — ရလဒ် မတပ်
    if (map && groupRef.current) { try { map.removeLayer(groupRef.current); } catch { /* မြေပုံ ဖျက်ပြီးသား */ } }
    groupRef.current = null;
    layersRef.current = new Map();
    rendererRef.current = null; // canvas အသစ် — ဟောင်း container နှင့် အတူ ပျောက်သည်
    labelRegRef.current = new Map(); // 🏷 label registry ရှင်း — အသစ် ဆွဲတိုင်း ပြန်မှတ်သည်
    boundRef.current = new Set();
    shownRef.current = new Set(); // ဖျောက်/ပြ မှတ်တမ်း ရှင်း (tooltip DOM များလည် layer နှင့် အတူ ပျောက်)
    labelSeqRef.current += 1; // လည်ပတ်နေသည့် updateLabels ရပ်
    zoomSeqRef.current += 1; // လည်ပတ်နေသည့် syncZoom ရပ်
    setLegend([]);
    setInfo('');
    setZoomHint(null);
    // base tile ကို ဤနေရာတွင် မထိ — ဤ layer က ဆွဲထားတဲ့ အကွက်/marker များကိုသာ ဖျက်သည်
  };

  /**
   * layer များကို ဖွင့် (lazy build → syncZoom)။
   * ⚠️ မြေပုံကို **မထိ** — zoom/မြင်ကွင်း လုံးဝ မပြောင်း (၂၀၂၆-၁၀-၁၂ တောင်းဆိုချက်)။ လက်ရှိ
   * zoom တွင် မြင်ရသည့် layer များသာ ဆွဲသည် — မမြင်ရသေးလျှင် ခလုတ်ထဲတွင် “ချဲ့ကြည့်ရန်” သာ ပြသည်။
   * @param {{silent?: boolean}} p
   *   silent — အမှား ဖြစ်လျှင် သတိပေးစာ မလွှင့် (အလိုအလျောက် ဖွင့်ခြင်း)
   */
  const open = async ({ silent = false } = {}) => {
    const map = mapRef.current;
    if (!map || onRef.current) return;
    setOn(true);
    setErr('');
    setLoading(true);
    try {
      await buildGroup(map);
      if (!aliveRef.current) return;
      syncZoom(map);
    } catch {
      if (aliveRef.current) {
        removeLayers();
        setOn(false);
        setErr(silent ? '' : t('အကွက်များ ရယူ၍ မရပါ'));
      }
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  };

  const toggle = async () => {
    const map = mapRef.current;
    if (!map || loading) return;
    // လူက ကိုယ်တိုင် ဆုံးဖြတ်ပြီ — နောက်ပိုင်း အလိုအလျောက် ပြန်ဖွင့်/မဖျောက် (tryAuto ရပ်)
    manualRef.current = true;

    if (on) {
      // layer များသာ ဖျက်သည် — မြေပုံ (zoom/မြင်ကွင်း) ကို မထိ
      removeLayers();
      setOn(false);
      setErr('');
      return;
    }

    // ⚡ index revalidate ကို နောက်ကွယ်မှသာ လုပ် — နှိပ်ချက်မှာ စောင့်ချိန် မရှိရ
    // (admin က ခုနှစ် တင်ထားလျှင် fingerprint effect က ဖွင့်ထားသူများအား အလိုအလျောက် ပြန်ဆွဲပေးသည်)
    loadIndex();

    // 🧭 zoom/မြင်ကွင်း **မထိ** — လက်ရှိ အနေအထားအတိုင်း အကွက်များ ဆွဲသည် (၂၀၂၆-၁၀-၁၂)
    await open();
  };

  if (!sets.length) return null;

  // 🔢 ခလုတ်၏ status စာသား — ၂၀၂၆-၁၀-၀၈ အသုံးပြုသူ တောင်းဆိုချက်:
  // ‟အကွက် Button ထဲမှာ ဘာဂဏန်းမှ မပြစေချင်ပါ” → ဤ ခလုတ်ထဲတွင် **ဂဏန်း လုံးဝ မပြ**တော့ပါ။
  //  · ဖွင့်ရန် နှိပ်ချိန် zoom ကို မထိတော့သဖြင့် (၂၀၂၆-၁၀-၁၂) ချဲ့ရမည့် zoom ကို ဂဏန်းဖြင့်
  //    မပြရ — “🔍 ချဲ့ကြည့်ရန်” ဟူသည့် စကားလုံးသာ။
  //  · ဖွင့်ထားပြီး လက်ရှိ zoom တွင် အကွက် မမြင်ရသေးလျှင် (info ဗလာ + zoomHint ရှိ) — ဂဏန်း
  //    မပါသော အကြံပြ "ချဲ့ကြည့်ရန်" သာ ပြသည် (အသုံးပြုသူ ဘာမှ မမြင်ရခြင်းကို ရှင်းသည်)။
  //  · အရေအတွက် အကြိုပြ (စုစုပေါင်း/မြင်ရသည့် အရေအတွက်) များကို ချန်လှပ် — legend popup
  //    (`.map-plots-legend` · `mpl-count`) တွင်သာ အရေအတွက် ရှိနေဆဲ။
  const status = on && !info && zoomHint != null ? `🔍 ${t('ချဲ့ကြည့်ရန်')}` : '';

  return (
    <div className="map-plots-wrap">
      {on && legend.length > 0 && (
        <div className="map-plots-legend" role="tooltip">
          {legend.map((row) => (
            <div className="mpl-row" key={row.id}>
              <span className="mpl-dot" style={{ background: row.color }} />
              <span className="mpl-text">{row.label}</span>
              {row.count > 1 && <span className="mpl-count">{row.count}</span>}
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        className={`map-boundary-btn${on ? ' active' : ''}${loading ? ' loading' : ''}`}
        onClick={toggle}
        title={t('အကွက်များ ဖွင့်/ပိတ်ရန်')}
        aria-pressed={on}
        aria-label={t('အကွက်')}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 8l9-5 9 5-9 5-9-5z" />
          <path d="M3 8v8l9 5 9-5V8" />
        </svg>
        <span>{t('အကွက်')}</span>
        {status && <span className="map-boundary-info">{status}</span>}
      </button>
      {err && <span className="map-plots-err" role="alert">{err}</span>}
    </div>
  );
}
