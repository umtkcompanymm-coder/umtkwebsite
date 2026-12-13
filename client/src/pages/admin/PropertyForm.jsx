import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, Link, useLocation } from 'react-router-dom';
import { api, toYmd } from '../../api.js';
import { useToast } from '../../components/Toast.jsx';
import MapDrawer, { makeGmapLink } from '../../components/MapDrawer.jsx';
import Modal from '../../components/Modal.jsx';
import { PageSkeleton } from '../../components/Skeleton.jsx';
import SearchableSelect from '../../components/SearchableSelect.jsx';
import { useSettings } from '../../context/SettingsContext.jsx';
import { useLang } from '../../context/LangContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { useConfirm } from '../../components/ConfirmDialog.jsx';
import { confirmLargeFiles } from '../../lib/largeFileConfirm.js';
import { OPTION_DEFAULTS, UNIT_LABELS, TYPE_LABELS, STATUS_LABELS, mergeDropdowns, fmtNum, kyatToLakh, lakhToKyat, KYAT_UNITS, kyatToUnit, unitToKyat, labelOptions } from '../../components/Labels.jsx';
import SocialEditor, { PROPERTY_SOCIAL_ROWS } from '../../components/SocialEditor.jsx';
import SocialContentModal from '../../components/SocialContentModal.jsx';
import MediaUploader from '../../components/MediaUploader.jsx';
import CoverPosModal from '../../components/CoverPosModal.jsx';
import UploadProgress from '../../components/UploadProgress.jsx';
import { IconUpload } from '../../components/Icons.jsx';
import { myanmarOnly } from '../../lib/myanmarText.js';
import MoneyInput from '../../components/MoneyInput.jsx';
// 🌐 ဘာသာပြန် အကွက် (မြန်မာ မူရင်း / English / 中文 tab) — မြန်မာ မထိဘဲ en/zh ဖည့်ရန်
import TranslatableInput from '../../components/TranslatableInput.jsx';

const EMPTY = {
  title: '', type: 'land', status: 'available', purpose: 'sale',
  price: '', rent_price: '', currency: 'MMK',
  price_unit: 'lakh', rent_unit: 'lakh',
  entry_date: '',
  area_value: '', area_unit: 'acres',
  description: '', address: '', township: '', region: 'ရန်ကုန်',
  building_name: '', ward_village: '', street: '', lot_no: '', parcel_no: '',
  land_type: '', doc_type: '', owner_status: '',
  // Online ကြော်ငြာမှတ်တမ်း — အိမ်ခြံမြေတစ်ခုတွင် ကြော်ငြာ အများအပြား (website/ရက်/ဈေး မတူ) ထည့်နိုင်သည်
  ads: [],
  dim_length: '', dim_width: '', frontage_ft: '', price_per_sqft: '',
  latitude: '', longitude: '', google_map_url: '',
  fb_url: '', tiktok_url: '', youtube_url: '', instagram_url: '', linkedin_url: '', x_url: '',
  bedrooms: '', bathrooms: '', floors: '', facing: '',
  project_status: '', payment_plan: '',   // 🆕 New Projects — pre-sale/တည်ဆောက်နေမှု + installment plan
  owner_name: '', owner_phone: '', agent_name: '', agent_phone: '', agent_phone2: '', tags: [], features: [],
};

const OWNER_STATUSES = [['alive', 'အသက်ရှင်'], ['deceased', 'သေဆုံး']];
const ownerStatusLabel = (t, k) => k === 'alive' ? t('အသက်ရှင်') : k === 'deceased' ? t('သေဆုံး') : k;

// 1 စတုရန်းပေ ဈေး auto တွက်ရန် — ယူနစ်အားလုံးကို စတုရန်းပေအဖြစ် ပြောင်း
const AREA_TO_SQFT = { sqft: 1, acres: 43560, sqm: 10.7639, perches: 272.25 };

export default function PropertyForm({ initial = null, importMode = false, importConf = null }) {
  const { id } = useParams();
  const isEdit = !!id;
  const navigate = useNavigate();
  const { t } = useLang();
  const { toast } = useToast();
  const confirm = useConfirm();
  const { user } = useAuth();
  // ⭐ Portal mode — Agent အကောင့် (role='agent') ကို Admin form တစ်ခုတည်း သုံးစေရန် —
  // API endpoints များ /api/agent/* ဆီ ပြောင်းပြီး admin-only UI (အကျိုးဆောင်စာရင်း · ဆင်တူစစ် · AI) များကို ဖျောက်သည်
  const isPortal = user?.role === 'agent';
  const EP = {
    create: isPortal ? '/api/agent/properties' : '/api/properties',
    one: (pid) => (isPortal ? `/api/agent/properties/${pid}` : `/api/properties/${pid}`),
    mediaUpload: (pid) => (isPortal ? `/api/agent/properties/${pid}/media` : `/api/media/property/${pid}`),
    mediaDel: (mid) => (isPortal ? `/api/agent/media/${mid}` : `/api/media/property-media/${mid}`),
    mediaCover: (mid) => (isPortal ? `/api/agent/media/${mid}/cover` : `/api/media/property-media/${mid}/cover`),
  };
  const goAfterSave = (pid) => navigate(isPortal ? '/portal/properties' : `/app/properties/${pid}`);
  const { settings, refresh: refreshSettings } = useSettings() || {};
  // dropdown စာရင်းများ — Admin မှ ပြင်ဆင်ထားလျှင် ၎င်းကို၊ မရလျှင် မူရင်းစာရင်း သုံးမည်
  // အမျိုးအစား အတွက် "key:label" ပုံစံ ထည့်နိုင် (ဥပမာ villa:ဗီလာ)
  const dd = settings ? mergeDropdowns(settings.dropdown_options) : null;
  const OPTIONS = dd || OPTION_DEFAULTS;
  // ဈေးနှုန်း ယူနစ် ရွေးစရာများ (ကျပ် · သိန်း) — ကြော်ငြာဈေး ဖောင်နှင့် တူညီသော ဇယား
  // (DB တွင် အလုံးစုံ ကျပ် (base) အဖြစ်သာ သိမ်းသည် — ရွေးထားသော ယူနစ်က input/ပြသမှုအတွက်သာ)
  const PRICE_UNIT_OPTIONS = KYAT_UNITS.map((u) => ({ value: u.value, label: t(u.label) }));
  // Default ယူနစ် — Settings → ရွေးထားသော money_unit (ကျပ်/သိန်း) · မရ/ဆက်တင်ဟောင်း လျှင် သိန်း
  // (ကြော်ငြာဈေး row အသစ်များနှင့် edit ဖွင့်ချိန် ပြသယူနစ် အလိုအလျောက် ဖြစ်စေရန်)
  const defUnit = settings?.money_unit === 'kyat' ? 'kyat' : 'lakh';
  const typeOptions = (OPTIONS.property_types || []).map((t) => {
    const i = t.indexOf(':');
    return i > 0 ? { key: t.slice(0, i).trim(), label: t.slice(i + 1).trim() || t } : { key: t, label: TYPE_LABELS[t] || t };
  });
  const [form, setForm] = useState(initial ? { ...EMPTY, ...initial } : EMPTY);
  // 🌐 ဘာသာပြန် (i18n JSONB) — { en: { title: '…' }, zh: { … } } · မြန်မာ မူရင်း ကော်လံများ မထိ
  const [i18n, setI18n] = useState({});
  // 📥 Social Post Import — parser ကနေ ကူးလာတဲ့ fields ဖြင့် အလိုအလျောက် ဖြည့်သည် (prop မပါလျှင် route state ကြည့်)
  const location = useLocation();
  useEffect(() => {
    if (initial) return;
    const si = location.state?.socialImport;
    if (si && !isEdit) {
      setForm((f) => ({ ...f, ...si }));
      window.history.replaceState({}, ''); // state စားပြီး — refresh ပြန်ဖြည့်မနေစေရန်
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [polygon, setPolygon] = useState(null);
  const [marker, setMarker] = useState(null);
  const [tab, setTab] = useState('info');
  // importMode — Social Post Import မှ ခေါ်သည် — data ပါ section တွေ အလိုအလျောက် ဖွင့်ပြ · ကျန်တွေ "➕ ဖွင့်မည်" collapsed
  // (Form နှစ်ခု မဖြစ်စေရန် — PropertyForm တစ်ခုတည်းကိုပဲ mode prop ဖြင့် ထိန်းသည် — standalone form မထိခိုက်)
  const [secOpen, setSecOpen] = useState({});
  const hasVal = (v) => v !== undefined && v !== null && String(v).trim() !== '';
  const secAuto = (k) => {
    if (k === 'media') return (mediaList || []).length > 0;
    if (k === 'land') return Boolean(form.building_name || form.street || form.lot_no || form.parcel_no || form.land_type || form.doc_type || form.owner_status || form.address) || !String(form.ward_village || '').trim();
    if (k === 'desc') return Boolean(form.description || (form.tags || []).length);
    if (k === 'map') return Boolean(form.latitude || form.longitude || (polygon && polygon.length));
    if (k === 'extra') return Boolean(form.bedrooms || form.bathrooms || form.floors || form.facing || form.agent_name || form.agent_phone || form.agent_phone2 || (form.ads || []).length);
    return false;
  };
  const secIsOpen = (k) => secOpen[k] ?? secAuto(k);
  const secToggle = (k) => setSecOpen((m) => ({ ...m, [k]: !secIsOpen(k) }));
  const secWrap = (k, icon, title, children) => {
    if (!importMode) return children;
    const open = secIsOpen(k);
    return (
      <div style={{ border: '1px solid var(--border)', borderRadius: 10, marginBottom: 14, overflow: 'hidden' }}>
        <button type="button" onClick={() => secToggle(k)} className="row-between"
          style={{ width: '100%', gap: 8, padding: '11px 14px', background: open ? 'transparent' : 'var(--card-2, rgba(127,127,127,0.10))', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13.5 }}>
          <span>{open ? '▾' : '▸'} {icon} {title}</span>
          <span className="text-xs muted">{open ? 'ပိတ် ↑' : '➕ ဖွင့်မည် (optional)'}</span>
        </button>
        {open && <div style={{ padding: '2px 14px 12px' }}>{children}</div>}
      </div>
    );
  };
  // tab ပြောင်းတိုင်း အပေါ်ဆုံးသို့ — tab အသစ်၏ content သည် ပိုတိုပါက browser က scroll ကို
  // အောက်ဆုံးသို့ clamp လုပ်တတ်သည် (ရှည်သော tab အောက်ရောက်နေချိန်မှာ ပြောင်းလျှင် အောက်ဆုံးကို မြင်နေရသည်)
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  // 🩺 load error — 404 (မရှိ/ပိုင်ဆိုင်မှုမရှိ) ကို toast ချည်း ပြပြီး အလွတ် form ပွင့်နေခြင်းကို တား
  // 404 → "မတွေ့ပါ" + ပြန် လင့် · အခြား error → ErrorState + ပြန်ကြိုးစား
  const [loadError, setLoadError] = useState('');
  // 📝 မပြီးသေးသော စာရင်း (draft) — စာရိုက်နေစဉ် တခြား page သို့ သွားလျှင် အလိုအလျောက် သိမ်းပြီး ပြန်လာလျှင် ပြန်ဖြည့်ပေးရန်
  const draftKey = isEdit ? `umtk:propertyDraft:edit:${id}` : 'umtk:propertyDraft:new';
  const baselineRef = useRef(null);
  const [hydrated, setHydrated] = useState(!isEdit);
  const [pendingDraft, setPendingDraft] = useState(null);
  const [showSocial, setShowSocial] = useState(false); // 📱 Script Studio — FB/TikTok/Video Script ထုတ်ပေးရန်
  const [genDesc, setGenDesc] = useState(false); // ✨ ဖော်ပြချက် auto-generate လုပ်နေချိန်
  // ✨ ဖော်ပြချက် auto-generate — လက်ရှိ form အကွက်များကို အသုံးပြု၍ မြန်မာလို ကြော်ငြာစာသား ထုတ်ပေးသည်
  // (Gemini key မရှိလျှင်လည်း template ဖြင့် အလုပ်လုပ်သည်)
  const genDescription = async () => {
    setGenDesc(true);
    try {
      const j = await api.post('/api/ai/describe', {
        type: form.type, purpose: form.purpose, region: form.region, township: form.township,
        ward_village: form.ward_village, price: form.price, rent_price: form.rent_price,
        area_value: form.area_value, area_unit: form.area_unit, bedrooms: form.bedrooms,
        bathrooms: form.bathrooms, facing: form.facing, dim_length: form.dim_length, dim_width: form.dim_width,
        description: form.description,
      }, { skipGuard: true });
      if (j && j.description) set('description', j.description);
    } catch { /* silent — network error ဖြစ်လျှင် button နှိပ်ရုံသာ */ } finally {
      setGenDesc(false);
    }
  };
  // မီဒီယာ — edit ဖြင့် ရှိပြီးသား ဖိုင်များ · အသစ်ဆိုလျှင် ဖိုင်ရွေးချက်ချင်း draft အိမ်ခြံမြေ ဖန်တီး၍
  // ချက်ချင်း upload တင်သည် (Create နှိပ်ချိန်ထိ စောင့်စရာမလို — ရွေးချက်ချင်း တန်းတင်မည်)
  const [mediaList, setMediaList] = useState([]);
  // မူလပုံ ပြသပုံ (focal point) ချိန်ညှိရန် — ရွေးထားသော ပုံ
  const [coverPosFor, setCoverPosFor] = useState(null);
  const [createdId, setCreatedId] = useState(null); // အသစ်ဖောင်တွင် ဖိုင်ရွေးလျှင် ချက်ချင်း draft ဖန်တီးထားသော id
  const [uploadKind, setUploadKind] = useState('photo');
  const [drag, setDrag] = useState(false);
  const [upProgress, setUpProgress] = useState(null); // မီဒီယာ တင်နေစဉ် progress
  const fileInputRef = useRef(null);
  const [locs, setLocs] = useState({ regions: [], townships: [], wards: [], townshipsByRegion: {}, wardsByTownship: {} });
  const [agents, setAgents] = useState([]);
  // အကျိုးဆောင်သစ် — စာရင်းထည့်တုန်း တစ်ခါတည်း ထည့်ချင်လျှင် (dropdown တွင် "အသစ်ထည့်မည်" ရွေးပါ)
  const [addingAgent, setAddingAgent] = useState(false);
  const [newAgent, setNewAgent] = useState({ name: '', phone: '' });
  // dropdown အသစ်များ — အမျိုးအစား / မြေအမျိုးအစား / စာရွက်စာတမ်းအမျိုးအစား / ပိုင်ရှင်အခြေအနေ / ငွေကြေး / မြို့နယ် / တိုင်း —
  // စာရင်းထဲမရှိလျှင် တစ်ခါတည်း ထည့်ချင်လျှင် (dropdown တွင် "အသစ်ထည့်မည်" ရွေးပါ)
  const [addingOpt, setAddingOpt] = useState(null); // 'type' | 'land_type' | 'doc_type' | 'owner_status' | 'currency' | 'region' | 'township' | 'ward_village'
  // add-new ရိုက်ထည့်ထားသော အမည်များ — field တစ်ခုချင်းစီ သီးခြား သိမ်းသည်
  // (ယခင်က တစ်ခုတည်း မျှဝေသုံးသောကြောင့် — မြို့နယ်/အခြား add-new ဖွင့်လိုက်လျှင် တိုင်း ရိုက်ထားသော အမည် ပျက်သွားသည်)
  const [newOpts, setNewOpts] = useState({});
  // နေရာနာမည် အသစ်များ (တိုင်း/မြို့နယ်/ရပ်ကွက်) — မြန်မာစာဖြင့်သာ ထည့်နိုင်ရန် စစ်သည်
  // (အခြား dropdown အသစ်များ — ငွေကြေး ကဲ့သို့ — ကိုမူ မထိပါ)
  const LOCATION_OPTS = ['region', 'township', 'ward_village'];
  const setNewLocOpt = (field, v) => {
    const val = LOCATION_OPTS.includes(field) ? myanmarOnly(v) : v;
    setNewOpts((m) => ({ ...m, [field]: val }));
  };
  const clearNewOpt = (field) => setNewOpts((m) => {
    if (!(field in m)) return m;
    const n = { ...m };
    delete n[field];
    return n;
  });
  // ➕ Enter နှိပ်၍ အသစ် တိုက်ရိုက် သိမ်းသည် — form value + new_<field> marker နှစ်ခုလုံး ချက်ချင်း ထားပေး
  // (add-box နှစ်ဆင့် မလိုတော့ — save ပြီးရင် server က dropdown_options/locations ထဲ ထည့်ပေးမည်)
  // ➕ dropdown အောက်ဆုံး "အသစ်ထည့်မည်…" ကို စာ မရိုက်ဘဲ ရွေးလျှင် (onAdd() — argument မပါ) —
  // ရိုက်ထည့်ရန် box ဖွင့်ပေးသည် (save ချိန်တွင် new_<field> အဖြစ် ပါသွားမည်)။
  // ⚠️ ဤအပိုင်း မရှိလျှင် ➕ ခလုတ်သည် တစ်ခုမှ မလုပ်နိုင်ဘဲ (box မပေါ်) အသစ်ထည့်လို့ မရပါ။
  // ပြန်တန်ဖိုး — false ဖြစ်လျှင် "အသစ်ထည့်ခြင်း မအောင်မြင်ပါ" (dropdown က trigger တွင် အမည် မ ပြရ)
  const addNewOpt = (field, q) => {
    const name = String(q || '').trim();
    if (!name) { setNewLocOpt(field, ''); setAddingOpt(field); return false; }
    const val = LOCATION_OPTS.includes(field) ? myanmarOnly(name) : name;
    if (!val) { toast(t('မြန်မာစာဖြင့်သာ ထည့်ပါ — English စာလုံး မသုံးပါနှင့်'), 'warning'); return false; }
    setAddingOpt(null);
    set(field, val);
    setNewOpts((m) => ({ ...m, [field]: val }));
    return true;
  };
  // save ချိန်တွင် — field တိုင်း၏ add-new အမည် (ရိုက်ပြီးသား) အကုန်ကို form + new_<field> marker အဖြစ် ပို့မည်
  const pendingNewOpts = () => Object.fromEntries(
    Object.entries(newOpts)
      .filter(([, v]) => String(v || '').trim())
      .map(([k, v]) => [k, String(v).trim()])
  );
  // dropdown စာရင်းထဲ မပါသော်လည်း အိမ်ခြံမြေတွင် သုံးထားသော တန်ဖိုး (အသစ်ထည့်ထား/import) ကိုပါ ရွေး/ပြနိုင်ရန် —
  // မရှိလျှင် select ထဲမှာ ဗလာ ဖြစ်နေမည် (edit ပြန်လုပ်သည့်အခါ)
  const allTypeOptions = form.type && !typeOptions.some((o) => o.key === form.type)
    ? [...typeOptions, { key: form.type, label: TYPE_LABELS[form.type] || form.type }]
    : typeOptions;
  const allLandTypes = form.land_type && !OPTIONS.land_types.includes(form.land_type)
    ? [...OPTIONS.land_types, form.land_type] : OPTIONS.land_types;
  const allDocTypes = form.doc_type && !OPTIONS.doc_types.includes(form.doc_type)
    ? [...OPTIONS.doc_types, form.doc_type] : OPTIONS.doc_types;
  const allOwnerStatuses = form.owner_status && !OWNER_STATUSES.some(([k]) => k === form.owner_status)
    ? [...OWNER_STATUSES, [form.owner_status, form.owner_status]] : OWNER_STATUSES;
  const allCurrencies = form.currency && !OPTIONS.currencies.includes(form.currency)
    ? [...OPTIONS.currencies, form.currency] : OPTIONS.currencies;
  // Update သိမ်းခါနီး — "Last Update ကို အခုပြင်ဆင်ချိန်မှ သတ်မှတ်မလား?" မေးရန်
  const [askReset, setAskReset] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  // ဆင်တူစာရင်း စစ်ခြင်း — Online ကြော်ငြာများ ထပ်နေမှု ကာကွယ်ရန်
  const [similars, setSimilars] = useState([]);
  const [similarBusy, setSimilarBusy] = useState(false);
  const [checkedOnce, setCheckedOnce] = useState(false);

  // ရှိပြီးသား မြို့နယ် / တိုင်း / ရပ်ကွက် စာရင်း — စာရိုက်မှားမှု မဖြစ်အောင် ရွေးလို့ရအောင်
  // loadLocs — save ပြီးတိုင်း ပြန်ခေါ်ရန်လည်း ထားသည် (အသစ်ထည့်ထားသော မြို့နယ်/ရပ်ကွက် ချက်ချင်း ပေါ်ရန်)
  const loadLocs = async () => {
    try {
      const res = await api.get('/api/properties/locations');
      setLocs({ regions: res.regions || [], townships: res.townships || [], wards: res.wards || [], townshipsByRegion: res.townshipsByRegion || {}, wardsByTownship: res.wardsByTownship || {} });
    } catch { /* datalist က optional ဖြစ်လို့ မရရင် ရိုးရိုးရိုက်လို့ရတယ် */ }
  };
  useEffect(() => { loadLocs(); }, []);

  // အကျိုးဆောင်စာရင်း — Administration → အကျိုးဆောင်များမှ စီမံထားသော စာရင်း (ရွေးရန်)
  // (Portal mode — ကိုယ့်အကောင့်ကိုယ်တိုင် အကျိုးဆောင်ဖြစ်ပြီးသား — admin agent စာရင်း မလို)
  useEffect(() => {
    if (isPortal) return;
    (async () => {
      try {
        const res = await api.get('/api/agents');
        setAgents((res.items || []).filter((a) => a.active));
      } catch { /* မရရင် ရိုးရိုးရိုက်လို့ရတယ် */ }
    })();
  }, []);

  useEffect(() => {
    if (!isEdit) return;
    (async () => {
      try {
        const res = await api.get(EP.one(id));
        const p = res.property;
        const unit = p.currency === 'MMK' ? 'lakh' : 'kyat';
        // Online ကြော်ငြာမှတ်တမ်း — လက်ရှိ active ကြော်ငြာများ အကုန် ဖောင်တွင် ဖြည့်ပေး
        // (superseded/သမိုင်း များကို မပြ — timeline မှ ကြည့်ရသည် · ပြန်သိမ်းပါက မထပ်စေရန်)
        const ads = (res.ads || [])
          .filter((a) => a.status === 'active')
          .map((a) => ({
            ad_id: a.ad_id || '', ad_website: a.ad_website || '', ad_date: toYmd(a.ad_date),
            ad_price: a.price ?? '', ad_currency: a.currency || 'MMK', ad_unit: defUnit,
          }));
        setForm({
          title: p.title || '', type: p.type, status: p.status, purpose: p.purpose,
          price: p.price ?? '', rent_price: p.rent_price ?? '', currency: p.currency || 'MMK',
          price_unit: unit, rent_unit: unit,
          entry_date: toYmd(p.entry_date),
          area_value: p.area_value ?? '', area_unit: p.area_unit || 'acres',
          description: p.description || '', address: p.address || '', township: p.township || '', region: p.region || '',
          building_name: p.building_name || '', ward_village: p.ward_village || '', street: p.street || '',
          lot_no: p.lot_no || '', parcel_no: p.parcel_no || '',
          land_type: p.land_type || '', doc_type: p.doc_type || '', owner_status: p.owner_status || '',
          ads,
          dim_length: p.dim_length ?? '', dim_width: p.dim_width ?? '',
          frontage_ft: p.frontage_ft ?? '', price_per_sqft: p.price_per_sqft ?? '',
          latitude: p.latitude ?? '', longitude: p.longitude ?? '', google_map_url: p.google_map_url || '',
          fb_url: p.fb_url || '', tiktok_url: p.tiktok_url || '', youtube_url: p.youtube_url || '', instagram_url: p.instagram_url || '',
          linkedin_url: p.linkedin_url || '', x_url: p.x_url || '',
          bedrooms: p.bedrooms ?? '', bathrooms: p.bathrooms ?? '', floors: p.floors ?? '', facing: p.facing || '',
          owner_name: p.owner_name || '', owner_phone: p.owner_phone || '',
          agent_name: p.agent_name || '', agent_phone: p.agent_phone || '', agent_phone2: p.agent_phone2 || '',
          tags: p.tags || [], features: p.features && typeof p.features === 'object' && !Array.isArray(p.features) ? p.features : {},
        });
        // 🌐 ဘာသာပြန် (en/zh) — ဖောင်တွင် tab များဖြင့် ပြသရန်
        setI18n(p.i18n && typeof p.i18n === 'object' && !Array.isArray(p.i18n) ? p.i18n : {});
        setPolygon(p.polygon || null);
        setMarker(p.latitude && p.longitude ? [Number(p.latitude), Number(p.longitude)] : null);
        setMediaList(res.media || []);
      } catch (e) {
        if (e.status === 404) setLoadError('__NOT_FOUND__');
        else setLoadError(e.message || '');
      } finally {
        setLoading(false);
        setHydrated(true);
      }
    })();
  }, [id, isEdit, toast]);

  // 📝 မပြီးသေးသော စာရင်း (draft) — စာရိုက်နေစဉ် တခြား page သို့ သွားလျှင် အလိုအလျောက် သိမ်းပြီး ပြန်လာလျှင် ပြန်ဖြည့်ပေးရန်
  const baselineSetRef = useRef(false);
  useEffect(() => {
    if (isEdit) return;
    try {
      const rawD = localStorage.getItem(draftKey);
      if (rawD) {
        const d = JSON.parse(rawD);
        if (d && d.savedAt) setPendingDraft(d);
      }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (!isEdit || !hydrated || baselineSetRef.current) return;
    baselineSetRef.current = true;
    baselineRef.current = JSON.stringify({ form, i18n, polygon, marker, newOpts, createdId, mediaList });
    try {
      const rawD = localStorage.getItem(draftKey);
      if (rawD) {
        const d = JSON.parse(rawD);
        if (d && d.savedAt) setPendingDraft(d);
      }
    } catch { /* ignore */ }
  }, [hydrated, isEdit, form, i18n, polygon, marker, newOpts, createdId, mediaList]);

  // dirty စစ် — ပြင်ဆင်ထားသော အချက်အလက် ရှိမရှိ
  const isDirtyNow = () => {
    if (isEdit) {
      if (!baselineRef.current) return false;
      return JSON.stringify({ form, i18n, polygon, marker, newOpts, createdId, mediaList }) !== baselineRef.current;
    }
    return JSON.stringify(form) !== JSON.stringify(EMPTY) || !!createdId || (mediaList || []).length > 0;
  };
  // Autosave draft — debounce 700ms
  useEffect(() => {
    if (!hydrated) return;
    if (!isDirtyNow()) { try { localStorage.removeItem(draftKey); } catch {} return; }
    const tid = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ form, i18n, polygon, marker, newOpts, createdId, mediaList, savedAt: Date.now() }));
      } catch { /* ignore */ }
    }, 700);
    return () => clearTimeout(tid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, i18n, polygon, marker, createdId, newOpts, mediaList, hydrated]);

  // Tab/browser ပိတ်ခါနီး သတိပေး
  useEffect(() => {
    const h = (e) => {
      if (!hydrated || !isDirtyNow()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, form, i18n, polygon, marker, createdId, newOpts, mediaList]);

  const restoreDraft = () => {
    if (!pendingDraft) return;
    const d = pendingDraft;
    if (d.form) setForm(d.form);
    if (d.i18n) setI18n(d.i18n);
    if (d.polygon !== undefined) setPolygon(d.polygon);
    if (d.marker !== undefined) setMarker(d.marker);
    if (d.newOpts) setNewOpts(d.newOpts);
    if (d.createdId) setCreatedId(d.createdId);
    if (Array.isArray(d.mediaList)) setMediaList(d.mediaList);
    setPendingDraft(null);
    toast(t('မပြီးသေးသော စာရင်း ပြန်ဖြည့်ပြီးပါပြီ'));
  };
  const discardDraft = () => {
    try { localStorage.removeItem(draftKey); } catch {}
    setPendingDraft(null);
  };

  // ---- မီဒီယာ — edit: ဖျက်ခြင်း / မူလပုံ သတ်မှတ်ခြင်း · အသစ်: ရွေးထားသော ဖိုင်များ စောင့်ခြင်း ----
  const delMedia = async (m) => {
    try {
      await api.del(EP.mediaDel(m.id));
      setMediaList((l) => l.filter((x) => x.id !== m.id));
      toast(t('မီဒီယာ ဖျက်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };
  const setCover = async (m) => {
    try {
      await api.patch(EP.mediaCover(m.id));
      setMediaList((l) => l.map((x) => ({ ...x, is_cover: x.id === m.id })));
      toast(t('မူလပုံ သတ်မှတ်ပြီးပါပြီ'));
    } catch (e) { toast(e.message, 'error'); }
  };
  // ဖောင်တစ်ခုလုံး body — save() နှင့် draft ဖန်တီးခြင်း နှစ်ခုလုံးတွင် သုံးသည်
  const buildBody = () => {
    const pend = pendingNewOpts();
    return {
      ...form,
      // 🌐 English/中文 ဘာသာပြန် (i18n JSONB) — မြန်မာ မူရင်း ကော်လံများ မထိ
      ...(Object.keys(i18n).length ? { i18n } : {}),
      ...pend,
      ...Object.fromEntries(Object.entries(pend).map(([k, v]) => [`new_${k}`, v])),
      polygon: polygon || null,
      latitude: marker ? marker[0] : form.latitude || null,
      longitude: marker ? marker[1] : form.longitude || null,
      ...(addingAgent ? { new_agent_name: newAgent.name.trim(), new_agent_phone: newAgent.phone.trim() } : {}),
    };
  };
  // ဖိုင်ရွေးချက်ချင်း upload — အသစ်ဖောင်တွင် ပထမဆုံး ဖိုင်ရွေးလျှင် draft အိမ်ခြံမြေကို ချက်ချင်း ဖန်တီးပြီး
  // ၎င်းသို့ ချက်ချင်း upload တင်သည် (Create နှိပ်ချိန်ထိ မစောင့်) — edit ဖောင်မှာ ရှိပြီးသား အိမ်ခြံမြေသို့ ချက်ချင်း တင်သည်
  const uploadNow = async (files) => {
    const arr = Array.from(files || []);
    if (!arr.length) return;
    if (!form.title.trim()) { toast(t('ခေါင်းစဉ် ဦးစွာ ထည့်ပါ'), 'warning'); setTab('info'); return; }
    // 📄 100MB+ စာရွက် — admin ကို confirm မေး · Portal (agent) က ပယ် (server ကလည်း စစ်သည်)
    if (!(await confirmLargeFiles(arr, { confirm, toast, role: user?.role, kind: uploadKind }))) return;
    let pid = createdId;
    try {
      if (!isEdit && !pid) {
        // draft အိမ်ခြံမြေ — ခေါင်းစဉ်တည်းဖြင့် ချက်ချင်း ဖန်တီးသည် (မီဒီယာများ ချက်ချင်း တင်ရန် နေရာ ရှိရန်)
        // ဖောင်အပြည့်အစုံမှာ Create/သိမ်းမည် နှိပ်သည့်အခါ PUT ဖြင့် ပြန်ဖြည့်သည်
        const res = await api.post(EP.create, { title: form.title.trim() });
        pid = res.property.id;
        setCreatedId(pid);
      }
      const fd = new FormData();
      fd.append('kind', uploadKind);
      arr.forEach((f) => fd.append('files', f));
      const totalBytes = arr.reduce((s, f) => s + (f.size || 0), 0);
      setUpProgress({ pct: 0, loaded: 0, total: totalBytes, files: arr.length });
      const res = await api.uploadProgress(EP.mediaUpload(pid), fd, ({ loaded, total }) => {
        const cur = total ? Math.min(totalBytes, (loaded / total) * totalBytes) : 0;
        setUpProgress({ pct: totalBytes ? Math.round((cur / totalBytes) * 100) : 0, loaded: cur, total: totalBytes, files: arr.length });
      });
      setUpProgress((p) => ({ ...p, pct: 100, loaded: totalBytes }));
      setMediaList((l) => [...l, ...(res.media || [])]);
      toast(t('မီဒီယာ တင်ပြီးပါပြီ'));
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setUpProgress(null);
    }
  };
  const addQueued = (e) => {
    const files = e.target.files;
    if (!files || !files.length) return;
    uploadNow(files);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  // cascade — အကြံပြုစာရင်း (တိုင်းရွေးလျှင် ထိုတိုင်း၏ မြို့နယ်များသာ · မြို့နယ်ရွေးလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်များသာ — ရိုက်ထည့်လို့လည်း ရသေးသည်)
  const townshipOpts = form.region ? (locs.townshipsByRegion[form.region] || []) : locs.townships;
  // ရပ်ကွက် — မြို့နယ်ရွေးထားလျှင် ထိုမြို့နယ်၏ ရပ်ကွက်များသာ · မြို့နယ် မရွေးရသေးလျှင် (တိုင်းသာ ရွေးထားလျှင်)
  // ထိုတိုင်းအတွင်းမှ ရပ်ကွက်များသာ ပြသည် (တိုင်းရွေးကတည်းက သက်ဆိုင်ရာ ရပ်ကွက်များ မြင်ရန်)
  const wardsInRegion = form.region
    ? Object.entries(locs.wardsByTownship || {})
        .filter(([ts]) => (locs.townshipsByRegion?.[form.region] || []).includes(ts))
        .flatMap(([, ws]) => ws)
    : locs.wards;
  const wardOpts = form.township ? (locs.wardsByTownship[form.township] || []) : wardsInRegion;
  // စာရင်းထဲ မပါသော်လည်း အိမ်ခြံမြေတွင် သုံးထားသော မြို့နယ်/တိုင်း (import/အသစ်ထည့်ထား) ကိုပါ ရွေး/ပြနိုင်ရန်
  const allRegions = form.region && !locs.regions.includes(form.region)
    ? [...locs.regions, form.region] : locs.regions;
  const allTownships = form.township && !townshipOpts.includes(form.township)
    ? [...townshipOpts, form.township] : townshipOpts;
  const allWards = form.ward_village && !wardOpts.includes(form.ward_village)
    ? [...wardOpts, form.ward_village] : wardOpts;

  // ---- Online ကြော်ငြာမှတ်တမ်း — list (row ထည့်/ပြင်/ဖယ်) ----
  // ad_unit — ကြော်ငြာဈေး ရိုက်ေသာ ယူနစ် (ကျပ်/သိန်း) · ad_price သည် အမြဲ ကျပ် (base) — timeline/trend တွက်ချက်မှု မပျက်စေရ
  const EMPTY_AD_ROW = { ad_id: '', ad_website: '', ad_date: '', ad_price: '', ad_currency: 'MMK', ad_unit: defUnit };
  const addAdRow = () => setForm((f) => ({ ...f, ads: [...f.ads, { ...EMPTY_AD_ROW }] }));
  const setAdRow = (i, k, v) => setForm((f) => ({ ...f, ads: f.ads.map((a, j) => (j === i ? { ...a, [k]: v } : a)) }));
  const removeAdRow = (i) => setForm((f) => ({ ...f, ads: f.ads.filter((_, j) => j !== i) }));

  // ငွေကြေးပြောင်းရင် ယူနစ်ကိုပါ ချိန်ပေး — USD/THB/SGD ဆိုရင် သိန်း မသုံးတော့ဘဲ တန်ဖိုးအတိုင်း
  // (ငွေကြေးပြောင်းတိုင်း ဈေးနှုန်းတွေကို ရှင်းပေးသည် — မတူတဲ့ယူနစ်နဲ့ ရောထွေးမသွားစေရန်)
  const setCurrency = (v) => setForm((f) => {
    const nonMmk = v !== 'MMK';
    return {
      ...f,
      currency: v,
      price: '', rent_price: '', price_per_sqft: '',
      price_unit: nonMmk ? 'kyat' : 'lakh',
      rent_unit: nonMmk ? 'kyat' : 'lakh',
    };
  });

  const toggleFeature = (feat) => {
    setForm((f) => {
      const feats = Array.isArray(f.features) ? {} : { ...f.features };
      feats[feat] = !feats[feat];
      return { ...f, features: feats };
    });
  };

  // 1 စတုရန်းပေ ဈေး = ဈေးနှုန်း ÷ စတုရန်းပေ ဧရိယာ (ဈေးနှုန်းနဲ့ ဧရိယာ နှစ်ခုလုံးရှိမှ)
  // ဈေး/ဧရိယာ ရှင်းလိုက်ရင် အရင်က auto တွက်ထားတဲ့ တန်ဖိုးဟောင်းကိုပါ ရှင်းပေး (ဒေတာ မပိန်စေရန်)
  const autoPerSqft = (f) => {
    if (f.currency !== 'MMK') return { ...f, price_per_sqft: '' };
    const price = parseFloat(f.price);
    const area = parseFloat(f.area_value);
    const factor = AREA_TO_SQFT[f.area_unit] || 1;
    if (price > 0 && area > 0) {
      const per = price / (area * factor);
      return { ...f, price_per_sqft: String(Math.round(per)) };
    }
    return { ...f, price_per_sqft: '' };
  };

  // ရွေးထားသော ယူနစ်အတိုင်း ဈေးနှုန်းကို ကျပ် (base) အဖြစ် သိမ်းပေး — သိန်း 1500 = ကျပ် 150,000,000
  // · သိန်း 15000 = ကျပ် 1,500,000,000 (unitToKyat — ကြော်ငြာဈေးဖောင်နှင့် တူညီသော ယူနစ်ဇယား)
  const setPrice = (k, v, unitKey) => {
    setForm((f) => {
      const unit = f.currency === 'MMK' ? (f[unitKey] || 'lakh') : 'kyat';
      const kyat = f.currency === 'MMK'
        ? unitToKyat(v, unit)
        : (v === '' || v === null || v === undefined ? '' : String(v).replace(/[^0-9.]/g, ''));
      const next = { ...f, [k]: kyat };
      // ရောင်းဈေး ထည့်လိုက်ရင် 1sqft ဈေးကိုပါ auto တွက်ပေး
      return k === 'price' ? autoPerSqft(next) : next;
    });
  };

  // ဧရိယာ/ယူနစ် ပြောင်းလိုက်ရင် 1sqft ဈေးကို auto ပြန်တွက်ပေး
  const setArea = (k, v) => setForm((f) => autoPerSqft({ ...f, [k]: v }));

  // 1 စတုရန်းပေ ဈေး — DB တွင် ကျပ်ဖြင့်သာ သိမ်းပြီး input/hint တွင် "သိန်း" ဖြင့် ရိုက်/ပြသည်
  // (MMK မဟုတ်သော ငွေကြေးများတွင်တော့ မူရင်းငွေကြေးဖြင့်သာ)
  const perSqftDisplay = (kyat) => (form.currency === 'MMK' ? kyatToLakh(kyat) : (kyat === null || kyat === undefined ? '' : String(kyat)));
  const setPerSqft = (v) => setForm((f) => ({ ...f, price_per_sqft: f.currency === 'MMK' ? lakhToKyat(v) : v }));
  const perSqftHint = (kyat) => {
    const empty = kyat === '' || kyat === null || kyat === undefined || isNaN(Number(kyat));
    if (form.currency !== 'MMK') {
      return empty
        ? `တန်ဖိုးကို ${form.currency} ဖြင့် တိုက်ရိုက် ရိုက်ပါ`
        : `= ${form.currency} ${Number(kyat).toLocaleString()} (တစ်စတုရန်းပေ)`;
    }
    if (empty) return t('ဈေးနှုန်းနှင့် ဧရိယာ ထည့်ပြီးပါက အလိုအလျောက် တွက်ပေးမည် (ဈေး ÷ စတုရန်းပေ) — ကိုယ်တိုင်လည်း ပြန်ပြင်နိုင်သည်');
    return `= ${Number(kyat).toLocaleString()} ကျပ် (တစ်စတုရန်းပေ) · သိန်းဖြင့် ရိုက်ပါ (1 သိန်း = 100,000 ကျပ်)`;
  };

  // ကျပ် (base) → ရွေးထားသော ယူနစ်၏ ဂဏန်း (kyatToUnit — ကျပ်/သိန်း)
  const displayPrice = (kyat, unit) => kyatToUnit(kyat, unit);

  // ရိုက်ထားသော ဂဏန်း၏ တကယ့်တန်ဖိုး (ကျပ် အပြည့်အစုံ) + ရွေးထားသည့် ယူနစ်ဖြင့် တန်ဖိုး
  const priceHint = (kyat, currency, unit = 'kyat') => {
    if (currency !== 'MMK') {
      if (kyat === '' || kyat === null || kyat === undefined || isNaN(Number(kyat))) {
        return `တန်ဖိုးကို ${currency} ဖြင့် တိုက်ရိုက် ရိုက်ပါ — ဥပမာ ${currency === 'USD' ? '50,000' : '1,500,000'}`;
      }
      return `= ${currency} ${Number(kyat).toLocaleString()}`;
    }
    if (kyat === '' || kyat === null || kyat === undefined || isNaN(Number(kyat))) {
      return 'သိန်းဖြင့် ရိုက်ပါ — ဥပမာ 1500 = ကျပ် 150,000,000 (ကျပ်/သိန်း ဖြင့်လည်း ရိုက်နိုင်သည်)';
    }
    const n = Number(kyat);
    if (unit === 'kyat') return `= ${currency || 'MMK'} ${n.toLocaleString()}`;
    const unitLabel = t((KYAT_UNITS.find((u) => u.value === unit) || KYAT_UNITS[1]).label);
    const shown = Number(kyatToUnit(n, unit)).toLocaleString();
    return `= ${currency || 'MMK'} ${n.toLocaleString()} (${shown} ${unitLabel})`;
  };

  // အလျား × အနံ ထည့်လိုက်ရင် ဧရိယာ (စတုရန်းပေ) ကို အလိုအလျောက် တွက်ပြီး 1sqft ဈေးကိုပါ auto ပေး
  const setDim = (k, v) => {
    setForm((f) => {
      const next = { ...f, [k]: v };
      const l = parseFloat(k === 'dim_length' ? v : next.dim_length);
      const w = parseFloat(k === 'dim_width' ? v : next.dim_width);
      if (l > 0 && w > 0) {
        next.area_value = String(l * w);
        next.area_unit = 'sqft';
      }
      return autoPerSqft(next);
    });
  };

  // ဆင်တူစာရင်း စစ်ခြင်း — Online ကြော်ငြာများ ထပ်နေမှု ကာကွယ်ရန်
  const checkSimilar = async () => {
    setSimilarBusy(true);
    try {
      const res = await api.post('/api/properties/similar', {
        township: form.township, ward_village: form.ward_village, street: form.street, lot_no: form.lot_no,
        exclude_id: id ? Number(id) : undefined,
      }, { skipGuard: true });
      setSimilars(res.items || []);
      setCheckedOnce(true);
    } catch (e) { toast(e.message, 'error'); }
    finally { setSimilarBusy(false); }
  };

  const onMapChange = (data) => {
    // polygon: null ဆိုလျှင်လည်း ရှင်းပေးရန် (ရှင်းမည် ခလုတ် နှိပ်လျှင် ဟောင်းနေသော ပုံ ပြန်မသိမ်းစေရန်)
    if (data.polygon !== undefined) setPolygon(data.polygon);
    if (data.latlng !== undefined && data.latlng !== null) {
      setMarker(data.latlng);
      set('latitude', data.latlng[0].toFixed(6));
      set('longitude', data.latlng[1].toFixed(6));
      // Google Map URL ကို marker နှင့် အလိုအလျောက် ထပ်တူပြုသည် —
      // (မြေပုံ tab ရှိ "Google Maps လင့်မှ နေရာထည့်ရန်" တစ်နေရာတည်းက ဖြည့်ရုံပင် နှစ်ခုစလုံး ပြည့်သည်)
      set('google_map_url', makeGmapLink(data.latlng));
    } else if (data.latlng === null) {
      setMarker(null);
      set('google_map_url', '');
    }
  };

  const save = async (e) => {
    e.preventDefault();
    if (importMode) setSecOpen((m) => ({ ...m, land: true, desc: true })); // အဆင်မပြေသေးလျှင် — section တွေ ဖွင့်ပြ
    if (!form.title.trim()) { toast(t('ခေါင်းစဉ် ထည့်ရပါမည်'), 'warning'); setTab('info'); return; }
    if (!form.region && !newOpts.region) { toast(t('တိုင်း/ပြည်နယ် ထည့်ရပါမည်'), 'warning'); setTab('info'); return; }
    if (!form.township && !newOpts.township) { toast(t('မြို့နယ် ထည့်ရပါမည်'), 'warning'); setTab('info'); return; }
    // ရပ်ကွက်/ကျေးရွာ — မထည့်မနေရ မဟုတ် (တချို့ စာရင်းမှာ ရပ်ကွက် မရှိ/မသိရလို့) — ကျော်လိုက်သည်
    if (addingAgent && !newAgent.name.trim()) { toast(t('အကျိုးဆောင်သစ် အမည် ထည့်ပါ'), 'warning'); setTab('extras'); return; }
    if (addingOpt && !String(newOpts[addingOpt] || '').trim()) { toast(t('အသစ်ထည့်မည့် အမည် ထည့်ပါ'), 'warning'); setTab('info'); return; }
    setBusy(true);
    try {
      const body = buildBody();
      // save ပြီးတိုင်း settings + locations ပြန်ဆွဲ — အသစ်ထည့်ထားသော အမျိုးအစား/မြို့နယ်/မြေအမျိုးအစား စာရင်းများ
      // နောက်တစ်ခါ dropdown ဖွင့်လျှင် ချက်ချင်း ပေါ်လာစေရန် (cache 30s ကို ကျော်သည်)
      refreshSettings();
      loadLocs();
      if (isEdit) {
        await api.put(EP.one(id), body);
        toast(t('အိမ်ခြံမြေ ပြင်ဆင်ပြီးပါပြီ'));
      } else if (createdId) {
        // ဖိုင်ရွေးစဉ် draft ဖန်တီးပြီးသား ဖြစ်၍ ယခု ပြင်ဆင်သိမ်းသည် (မီဒီယာများကို ရွေးချက်ချင်း တင်ပြီးဖြစ်သည်)
        await api.put(EP.one(createdId), body);
        toast(t('အိမ်ခြံမြေ အသစ် ထည့်ပြီးပါပြီ'));
        try { localStorage.removeItem(draftKey); } catch {}
        goAfterSave(createdId);
        return;
      } else {
        const res = await api.post(EP.create, body);
        toast(t('အိမ်ခြံမြေ အသစ် ထည့်ပြီးပါပြီ'));
        try { localStorage.removeItem(draftKey); } catch {}
        goAfterSave(res.property.id);
        return;
      }
      try { localStorage.removeItem(draftKey); } catch {}
      goAfterSave(id);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  // Update သိမ်းမည့်အခါ — မသိမ်းခင် "Last Update ကို အခုပြင်ဆင်ချိန်မှ သတ်မှတ်မလား?" မေး
  // ဟုတ် → reset_last_update=true (updated_at = now) · မလို → entry_date မှ ဆက်တွက်နေမည်
  const validateBeforeSave = () => {
    if (importMode) setSecOpen((m) => ({ ...m, land: true, desc: true }));
    if (!form.title.trim()) { toast(t('ခေါင်းစဉ် ထည့်ရပါမည်'), 'warning'); setTab('info'); return false; }
    // save() နှင့် စစ်ချက် တူညီစေ — Confirm Modal မထွက်မီ တိုင်း/ပြည်နယ် + မြို့နယ် ပယ်ရန်
    // (ယခင်က save() မှာသာ ပယ်သဖြင့် "သိမ်းမည်" နှိပ်ပြီးမှ Toast ဖြင့် form မှာပဲ ဆက်နေရပုံ ဖြစ်ခဲ့သည်)
    if (!form.region && !newOpts.region) { toast(t('တိုင်း/ပြည်နယ် ထည့်ရပါမည်'), 'warning'); setTab('info'); return false; }
    if (!form.township && !newOpts.township) { toast(t('မြို့နယ် ထည့်ရပါမည်'), 'warning'); setTab('info'); return false; }
    if (addingAgent && !newAgent.name.trim()) { toast(t('အကျိုးဆောင်သစ် အမည် ထည့်ပါ'), 'warning'); setTab('extras'); return false; }
    if (addingOpt && !String(newOpts[addingOpt] || '').trim()) { toast(t('အသစ်ထည့်မည့် အမည် ထည့်ပါ'), 'warning'); setTab('info'); return false; }
    return true;
  };
  const handleSaveClick = (e) => {
    e.preventDefault();
    if (!validateBeforeSave()) return;
    // Enter/ဖန်တီးမည် နှိပ်လျှင် — Confirm modal ပြပြီးမှသာ သိမ်း
    if (!isEdit) { setShowConfirm(true); return; }
    setAskReset(true);
  };
  const doSaveWithReset = async (reset) => {
    setAskReset(false);
    setBusy(true);
    try {
      const pend = pendingNewOpts();
      const body = {
        ...form,
        // dropdown အသစ် — inline မှ ရိုက်ထည့်လာလျှင် field value ကို အဲ့ဒီနာမည်အတိုင်း သိမ်းပြီး
        // new_<field> ကိုပါ ပို့ပေးမည် — server မှ dropdown_options (settings) ထဲ ထည့်ပေးသည် (filter/dropdown များတွင် ပါစေရန်)
        // (field တိုင်း သီးခြား သိမ်းထားသော add-new အမည်အားလုံး — နောက် field ဖွင့်လိုက်လျှင် အရင်တန်ဖိုး မပျက်)
        ...pend,
        ...Object.fromEntries(Object.entries(pend).map(([k, v]) => [`new_${k}`, v])),
        // အကျိုးဆောင်သစ် — server မှ စာရင်းထည့်ပြီး agent_name/agent_phone ဖြည့်ပေးမည်
        ...(addingAgent ? { new_agent_name: newAgent.name.trim(), new_agent_phone: newAgent.phone.trim() } : {}),
        ...(Object.keys(i18n).length ? { i18n } : {}),
        reset_last_update: reset,
        polygon: polygon || null,
        latitude: marker ? marker[0] : form.latitude || null,
        longitude: marker ? marker[1] : form.longitude || null,
      };
      await api.put(EP.one(id), body);
      // save ပြီးတိုင်း settings + locations ပြန်ဆွဲ — အသစ်ထည့်ထားသော dropdown စာရင်းများ ချက်ချင်း ပေါ်ရန်
      refreshSettings();
      loadLocs();
      toast(reset ? t('ပြင်ဆင်ပြီးပါပြီ — Last Update ကို ယခုပြင်ဆင်ချိန်မှ သတ်မှတ်လိုက်ပါပြီ') : t('ပြင်ဆင်ပြီးပါပြီ — Last Update က Data သွင်းသည့်နေ့မှ ဆက်တွက်နေပါမည်'));
      try { localStorage.removeItem(draftKey); } catch {}
      goAfterSave(id);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <PageSkeleton variant="form" />;
  if (isEdit && loadError === '__NOT_FOUND__') return (
    <div className="empty" role="alert">
      <div style={{ fontSize: 40, marginBottom: 8 }}>🔍</div>
      <h2 style={{ marginBottom: 6 }}>{t('ဤအိမ်ခြံမြေ မတွေ့ပါ')}</h2>
      <p className="text-sm muted" style={{ marginBottom: 16 }}>
        {t('ဖျက်ပြီး ဖြစ်နိုင်သည် (သို့) လင့် မှားနေသည်။')}
      </p>
      <Link to={isPortal ? '/portal/properties' : '/app/properties'} className="btn btn-primary">← {t('အိမ်ခြံမြေ စာရင်းသို့ ပြန်')}</Link>
    </div>
  );
  if (isEdit && loadError) return (
    <div className="empty" role="alert">
      <div style={{ fontSize: 40, marginBottom: 8 }}>😕</div>
      <h2 style={{ marginBottom: 6 }}>{loadError}</h2>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-outline" onClick={() => window.location.reload()}>{t('ပြန်ကြိုးစားရန်')}</button>
        <Link to={isPortal ? '/portal/properties' : '/app/properties'} className="btn btn-primary">← {t('အိမ်ခြံမြေ စာရင်းသို့ ပြန်')}</Link>
      </div>
    </div>
  );

  return (
    <div>
      <div className="row-between mb-4">
        <div>
          <h1 style={{ marginBottom: 2 }}>{isEdit ? t('အိမ်ခြံမြေ ပြင်ဆင်ရန်') : t('အိမ်ခြံမြေ အသစ်ထည့်ရန်')}</h1>
          <div className="muted text-sm">{t('မြေပုံပေါ်တွင် ခြံကွက်/မြေကွက် ဆွဲ၍ ဧရိယာတွက်ချက်နိုင်သည်')}</div>
        </div>
        <div className="row">
          <Link to={isPortal ? '/portal/properties' : '/app/properties'} className="btn btn-outline">{t('ပြန်သွားရန်')}</Link>
          <button className="btn btn-primary" onClick={handleSaveClick} disabled={busy}>
            {busy ? t('သိမ်းနေသည်…') : isEdit ? t('သိမ်းမည်') : t('ဖန်တီးမည်')}
          </button>
        </div>
      </div>

      {pendingDraft && (
        <Modal open onClose={discardDraft} title={t('မပြီးသေးသော စာရင်း တွေ့ရှိသည်')} size="sm">
          <p className="text-sm" style={{ whiteSpace: 'pre-line', margin: '0 0 16px', lineHeight: 1.7 }}>
            {t('စာရိုက်နေစဉ် အလိုအလျောက် သိမ်းထားသော အချက်အလက်များ ရှိသည်။ ပြန်ဖြည့်မည်လား?')}
          </p>
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={discardDraft}>{t('မလိုပါ — စတင်မည်')}</button>
            <button type="button" className="btn btn-primary" onClick={restoreDraft}>{t('ပြန်ဖြည့်မည်')}</button>
          </div>
        </Modal>
      )}
      <div className="card">
        {!importMode && (
        <div className="tabs" style={{ padding: '0 20px' }}>
          <button type="button" className={`tab ${tab === 'info' ? 'active' : ''}`} onClick={() => setTab('info')}>{t('၁. အချက်အလက်များ')}</button>
          <button type="button" className={`tab ${tab === 'map' ? 'active' : ''}`} onClick={() => setTab('map')}>{t('၂. မြေပုံ & နေရာ')}</button>
          <button type="button" className={`tab ${tab === 'extras' ? 'active' : ''}`} onClick={() => setTab('extras')}>{t('၃. အသေးစိတ်')}</button>
        </div>
        )}

        <form onSubmit={(e) => e.preventDefault()} style={{ padding: 22 }}>
          {(tab === 'info' || importMode) && (
            <div>
              {secWrap('media', '📷', t('ဓာတ်ပုံ/ဗီဒီယို/စာရွက်စာတမ်း'), (
              <>
              <div className="card-title" style={{ marginBottom: 8 }}>📷 {t('ဓာတ်ပုံ/ဗီဒီယို/စာရွက်စာတမ်း')} <span className="text-xs muted">({t('ပုံတင်ပါက စာရင်း/ကတ်များတွင် ပုံပြမည်')})</span></div>
              {isEdit ? (
                <div className="mb-4">
                  <MediaUploader url={`/api/media/property/${id}`} onUploaded={(m) => setMediaList((l) => [...l, ...m])} />
                  {mediaList.length > 0 && (
                    <div className="row" style={{ gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
                      {mediaList.map((m) => (
                        <div key={m.id} style={{ width: 118 }}>
                          {m.kind === 'photo' ? (
                            <img src={m.url} alt="" style={{ width: 118, height: 84, objectFit: 'cover', borderRadius: 8, border: m.is_cover ? '2px solid var(--accent, #166534)' : '1px solid var(--border)' }} />
                          ) : m.kind === 'video' ? (
                            // 🎬 ဗီဒီယို — icon သာ မပြ၊ ကိုယ်တိုင် ကြည့်နိုင်သည့် preview ပြသည်
                            // (မှားသည့် ဗီဒီယို ရွေးမိမှန်း တင်ပြီးချင်း သိရအောင်)
                            <video src={m.url} controls preload="metadata" playsInline
                              style={{ width: 118, height: 84, borderRadius: 8, border: '1px solid var(--border)', background: '#000', objectFit: 'cover' }} />
                          ) : (
                            <div style={{ width: 118, height: 84, borderRadius: 8, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, background: 'var(--card-2, #f3f4f6)' }}>📄</div>
                          )}
                          {m.kind !== 'photo' && (
                            // 📄 ဖိုင် အမည် (မူရင်း) — ဘယ်ဖိုင် တင်မိသည်ကို ဖတ်ရအောင်
                            <div className="text-xs muted" style={{ marginTop: 4, maxWidth: 118, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.original_name || m.filename || ''}>
                              {m.original_name || m.filename || ''}
                            </div>
                          )}
                          <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                            {m.kind === 'photo' && m.is_cover && (
                              <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: 11, padding: '1px 6px' }} title={t('မူလပုံ ပြသပုံ ချိန်ညှိရန်')} onClick={() => setCoverPosFor(m)}>🎯 {t('ပြသပုံ')}</button>
                            )}
                            {m.kind === 'photo' && !m.is_cover && (
                              <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: 11, padding: '1px 6px' }} onClick={() => setCover(m)}>{t('မူလပုံ')}</button>
                            )}
                            <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: 11, padding: '1px 6px' }} title={t('ဖျက်မည်')} onClick={() => delMedia(m)}>🗑</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mb-4">
                  <div className="row" style={{ marginBottom: 10, gap: 6 }}>
                    <span className="text-sm muted">{t('အမျိုးအစား:')}</span>
                    {['photo', 'video', 'document'].map((k) => (
                      <button key={k} type="button" className={`pill ${uploadKind === k ? 'active' : ''}`} onClick={() => setUploadKind(k)}>
                        {k === 'photo' ? t('ဓာတ်ပုံ') : k === 'video' ? t('ဗီဒီယို') : t('စာရွက်စာတမ်း')}
                      </button>
                    ))}
                  </div>
                  <div
                    className={`dropzone ${drag ? 'drag' : ''}${upProgress ? ' busy' : ''}`}
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                    onDragLeave={() => setDrag(false)}
                    onDrop={(e) => { e.preventDefault(); setDrag(false); const fs = e.dataTransfer.files; if (fs && fs.length) uploadNow(fs); }}
                    role="button"
                    tabIndex={0}
                    aria-label={t('ဖိုင်ရွေးရန်')}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
                  >
                    {upProgress ? <div className="spinner" style={{ margin: '0 auto 8px', width: 26, height: 26 }} /> : <IconUpload />}
                    <div className="bold">{upProgress ? t('တင်နေသည်…') : t('ဖိုင်များ ဆွဲချ၍ဖြစ်စေ၊ နှိပ်၍ဖြစ်စေ ရွေးနိုင်သည် — ရွေးချက်ချင်း အလိုအလျောက် တင်မည်')}</div>
                    <button type="button" className="btn btn-sm btn-outline" disabled={!!upProgress}
                      onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}
                      style={{ marginTop: 8 }}>{t('ဖိုင်ရွေးရန်')}</button>
                    <div className="text-sm muted" style={{ marginTop: 6 }}>{t('ဓာတ်ပုံ (JPG/PNG)၊ ဗီဒီယို (MP4)၊ စာရွက်စာတမ်း (PDF/DOCX) — တစ်ကြိမ်လျှင် ၂၀ ဖိုင် အထိ')}</div>
                    <input ref={fileInputRef} type="file" multiple hidden
                      accept={uploadKind === 'photo' ? 'image/*' : uploadKind === 'video' ? 'video/*' : '.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv'}
                      onChange={addQueued} />
                  </div>
                  {mediaList.length > 0 && (
                    <div className="row" style={{ gap: 12, flexWrap: 'wrap', marginTop: 14 }}>
                      {mediaList.map((m) => (
                        <div key={m.id} style={{ width: 118 }}>
                          {m.kind === 'photo' ? (
                            <img src={m.url} alt="" style={{ width: 118, height: 84, objectFit: 'cover', borderRadius: 8, border: m.is_cover ? '2px solid var(--accent, #166534)' : '1px solid var(--border)' }} />
                          ) : m.kind === 'video' ? (
                            // 🎬 ဗီဒီယို — icon သာ မပြ၊ ကိုယ်တိုင် ကြည့်နိုင်သည့် preview ပြသည်
                            // (မှားသည့် ဗီဒီယို ရွေးမိမှန်း တင်ပြီးချင်း သိရအောင်)
                            <video src={m.url} controls preload="metadata" playsInline
                              style={{ width: 118, height: 84, borderRadius: 8, border: '1px solid var(--border)', background: '#000', objectFit: 'cover' }} />
                          ) : (
                            <div style={{ width: 118, height: 84, borderRadius: 8, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, background: 'var(--card-2, #f3f4f6)' }}>📄</div>
                          )}
                          {m.kind !== 'photo' && (
                            // 📄 ဖိုင် အမည် (မူရင်း) — ဘယ်ဖိုင် တင်မိသည်ကို ဖတ်ရအောင်
                            <div className="text-xs muted" style={{ marginTop: 4, maxWidth: 118, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m.original_name || m.filename || ''}>
                              {m.original_name || m.filename || ''}
                            </div>
                          )}
                          <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                            {m.kind === 'photo' && m.is_cover && (
                              <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: 11, padding: '1px 6px' }} title={t('မူလပုံ ပြသပုံ ချိန်ညှိရန်')} onClick={() => setCoverPosFor(m)}>🎯 {t('ပြသပုံ')}</button>
                            )}
                            {m.kind === 'photo' && !m.is_cover && (
                              <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: 11, padding: '1px 6px' }} onClick={() => setCover(m)}>{t('မူလပုံ')}</button>
                            )}
                            <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: 11, padding: '1px 6px' }} title={t('ဖျက်မည်')} onClick={() => delMedia(m)}>🗑</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {upProgress && (
                    <UploadProgress
                      pct={upProgress.pct}
                      label={upProgress.pct >= 100 ? t('မီဒီယာများ ပြင်ဆင်နေသည်…') : t('မီဒီယာများ တင်နေသည်…')}
                      sub={`${t('ဖိုင်')} ${upProgress.files}`}
                    />
                  )}
                </div>
              )}
              </>))}
              <div className="grid grid-2 grid-stack">
                <TranslatableInput
                  field="title"
                  label={t('ခေါင်းစဉ်')}
                  required
                  value={form.title}
                  onChange={(v) => set('title', v)}
                  i18n={i18n}
                  onI18nChange={setI18n}
                  placeholder={t('ဥပမာ — ဗဟန်းမြို့နယ် မြေကွက် အရောင်း')}
                />
                <div className="field">
                  <label>{t('အမျိုးအစား')}</label>
                  <SearchableSelect
                    options={allTypeOptions.map((o) => ({ value: o.key, label: o.label }))}
                    value={newOpts.type || form.type}
                    onChange={(v) => { setAddingOpt(null); clearNewOpt('type'); set('type', v); }}
                    addLabel={t('➕ အမျိုးအစားသစ် ထည့်မည်…')}
                    onAdd={(q) => addNewOpt('type', q)}
                  />
                  {addingOpt === 'type' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 အမျိုးအစားသစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.type || ''} onChange={(e) => setNewLocOpt('type', e.target.value)} placeholder={t('ဥပမာ — ဗီလာ')} autoFocus />
                    </div>
                  )}
                </div>
                <div className="field">
                  <label>{t('ရည်ရွယ်ချက်')}</label>
                  <SearchableSelect options={[{ value: 'sale', label: t('ရောင်းရန်') }, { value: 'rent', label: t('ငှားရန်') }, { value: 'both', label: t('နှစ်မျိုးလုံး') }]} value={form.purpose} onChange={(v) => set('purpose', v)} placeholder={t('ရည်ရွယ်ချက်')} />
                </div>
                <div className="field">
                  <label>{t('Data သွင်းသည့်နေ့')}</label>
                  <input className="input" type="date" value={form.entry_date}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => set('entry_date', e.target.value)} aria-label={t('Data သွင်းသည့်နေ့')} />
                  <div className="hint">{t('Last Update သည် ဤနေ့မှ စတင်တွက်သည် — Update ပြင်ဆင်တိုင်း')} "{t('ယခုပြင်ဆင်ချိန်မှ သတ်မှတ်မလား?')}" {t('မေးပါမည်')}</div>
                </div>
{isEdit && (
                  <div className="field">
                    <label>{t('အခြေအနေ')}</label>
                    <SearchableSelect
                      options={[
                        { value: 'available_sale', label: t('ရောင်းရန်') },
                        { value: 'sold', label: t('ရောင်းပြီး') },
                        { value: 'available_rent', label: t('ငှားရန်') },
                        { value: 'rented', label: t('ငှားပြီး') },
                        { value: 'withdrawn', label: t('ရုပ်သိမ်း') },
                      ]}
                      value={form.status === 'available' ? (form.purpose === 'rent' ? 'available_rent' : 'available_sale') : form.status}
                      onChange={(v) => {
                        if (v === 'available_sale') { set('status', 'available'); set('purpose', 'sale'); }
                        else if (v === 'available_rent') { set('status', 'available'); set('purpose', 'rent'); }
                        else set('status', v);
                      }}
                      placeholder={t('အခြေအနေ')} />
                  </div>
                )}
                <div className="field">
                  <label>{t('ဈေးနှုန်း')} ({form.currency})</label>
                  {/* ယူနစ် + ငွေကြေး — ဈေးရိုက်ကွက်နှင့် ကပ်လျက် အကျဉ်း (ငွေကြေးအတွက် ကော်လံ သီးသန့် မလိုတော့ပါ) */}
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <MoneyInput style={{ flex: 1, minWidth: 0 }} value={displayPrice(form.price, form.price_unit)}
                      onChange={(d) => setPrice('price', d, 'price_unit')} placeholder={form.currency === 'MMK' ? t('ဥပမာ 1500') : t('ဥပမာ 50000')} />
                    {form.currency === 'MMK' && (
                      <SearchableSelect style={{ width: 104, flex: '0 0 auto' }} options={PRICE_UNIT_OPTIONS} value={form.price_unit} onChange={(v) => set('price_unit', v)} placeholder={t('ယူနစ်')} />
                    )}
                    {!importMode ? (
                      <SearchableSelect style={{ width: 96, flex: '0 0 auto' }} options={allCurrencies}
                        value={newOpts.currency || form.currency}
                        onChange={(v) => { setAddingOpt(null); clearNewOpt('currency'); setCurrency(v); }}
                        addLabel={t('➕ ငွေကြေးသစ် ထည့်မည်…')}
                        onAdd={(q) => addNewOpt('currency', q)} />
                    ) : (form.currency !== 'MMK' && <span className="price-unit-tag">{form.currency}</span>)}
                  </div>
                  {addingOpt === 'currency' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8, marginTop: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 ငွေကြေးသစ် — အမည် (ကုဒ်) ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.currency || ''} onChange={(e) => setNewLocOpt('currency', e.target.value)} placeholder={t('ဥပမာ — CNY')} autoFocus />
                    </div>
                  )}
                  <div className="hint">{priceHint(form.price, form.currency, form.price_unit)}</div>
                </div>
                {(!importMode || hasVal(displayPrice(form.rent_price, form.rent_unit))) && (
                <div className="field">
                  <label>{t('ငှားဈေး/လ')} ({form.currency})</label>
                  {/* ယူနစ် — ငွေကြေးကို အပေါ် (ဈေးနှုန်း) ကွက်တွင် ရွေးသည် · MMK မဟုတ်လျှင် ယူနစ် မလိုပါ */}
                  <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                    <MoneyInput style={{ flex: 1, minWidth: 0 }} value={displayPrice(form.rent_price, form.rent_unit)}
                      onChange={(d) => setPrice('rent_price', d, 'rent_unit')} placeholder={form.currency === 'MMK' ? t('ဥပမာ 15') : t('ဥပမာ 1000')} />
                    {form.currency === 'MMK' && (
                      <SearchableSelect style={{ width: 104, flex: '0 0 auto' }} options={PRICE_UNIT_OPTIONS} value={form.rent_unit} onChange={(v) => set('rent_unit', v)} placeholder={t('ယူနစ်')} />
                    )}
                  </div>
                  <div className="hint">{priceHint(form.rent_price, form.currency, form.rent_unit)}</div>
                </div>
                )}
                <div className="field">
                  <label>{t('ဧရိယာ — ဧက (ကိုယ်တိုင်ထည့်လိုပါက)')}</label>
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input" type="number" value={form.area_value} onChange={(e) => setArea('area_value', e.target.value)} placeholder={t('ဥပမာ — 0.5')} />
                    <SearchableSelect style={{ width: 160 }} options={OPTIONS.area_units.map((u) => ({ value: u, label: UNIT_LABELS[u] || u }))} value={form.area_unit} onChange={(v) => setArea('area_unit', v)} placeholder={t('ယူနစ်')} />
                  </div>
                  <div className="hint">{t('ဥပမာ — 0.5 ဧက = 21,780 စတုရန်းပေ · မြေပုံပေါ်တွင် ခြံကွက်ဆွဲပါကလည်း ကိုယ်တိုင်တွက်ပေးမည်')}</div>
                </div>
                <div className="field">
                  <label>{t('အလျားအနံ (ပေ)')}</label>
                  <div className="row" style={{ gap: 8 }}>
                    <input className="input" type="number" value={form.dim_length} onChange={(e) => setDim('dim_length', e.target.value)} placeholder={t('အလျား — ဥပမာ 40')} />
                    <span className="muted">×</span>
                    <input className="input" type="number" value={form.dim_width} onChange={(e) => setDim('dim_width', e.target.value)} placeholder={t('အနံ — ဥပမာ 60')} />
                  </div>
                  <div className="hint">{t('ဥပမာ — 40 × 60 = 2,400 စတုရန်းပေ (ဧရိယာကို အလိုအလျောက် တွက်ပေးမည်)')}</div>
                </div>
                {(!importMode || hasVal(form.frontage_ft)) && (
                <div className="field">
                  <label>{t('မျက်နှာစာ ပေအကျယ်')}</label>
                  <input className="input" type="number" value={form.frontage_ft} onChange={(e) => set('frontage_ft', e.target.value)} placeholder={t('ဥပမာ — 40')} />
                </div>
                )}
                {(!importMode || hasVal(form.price_per_sqft)) && (
                <div className="field">
                  <label>{t('1 စတုရန်းပေ ဈေးနှုန်း')} ({form.currency === 'MMK' ? t('သိန်း') : form.currency})</label>
                  <MoneyInput decimals={form.currency === 'MMK' ? 2 : 0} value={perSqftDisplay(form.price_per_sqft)}
                    onChange={setPerSqft} placeholder={form.currency === 'MMK' ? t('ဥပမာ — 12.92') : t('ဥပမာ — 350,000')} />
                  <div className="hint">{perSqftHint(form.price_per_sqft)}</div>
                </div>
                )}
                <div className="field">
                  <label>{t('တိုင်း/ပြည်နယ်')} <span style={{ color: 'var(--danger-readable, #ef4444)' }}>*</span></label>
                  <SearchableSelect
                    options={allRegions}
                    value={newOpts.region || form.region}
                    onChange={(v) => { setAddingOpt(null); clearNewOpt('region'); set('region', v); }}
                    emptyLabel={t('— ရွေးပါ —')}
                    addLabel={t('➕ တိုင်း/ပြည်နယ်သစ် ထည့်မည်…')}
                    onAdd={(q) => addNewOpt('region', q)}
                  />
                  {addingOpt === 'region' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 တိုင်း/ပြည်နယ်သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.region || ''} onChange={(e) => setNewLocOpt('region', e.target.value)} placeholder={t('ဥပမာ — ဧရာဝတီ')} autoFocus />
                      <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                    </div>
                  )}
                  <div className="hint">{t('ရှိပြီးသားစာရင်းမှ ရွေးနိုင်သည် — အသစ်ဖြစ်လျှင်လည်း ထည့်နိုင်သည်')}</div>
                </div>
                <div className="field">
                  <label>{t('မြို့နယ်')} <span style={{ color: 'var(--danger-readable, #ef4444)' }}>*</span></label>
                  <SearchableSelect
                    options={allTownships}
                    value={newOpts.township || form.township}
                    onChange={(v) => { setAddingOpt(null); clearNewOpt('township'); set('township', v); }}
                    emptyLabel={t('— ရွေးပါ —')}
                    addLabel={t('➕ မြို့နယ်သစ် ထည့်မည်…')}
                    onAdd={(q) => addNewOpt('township', q)}
                  />
                  {addingOpt === 'township' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 မြို့နယ်သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.township || ''} onChange={(e) => setNewLocOpt('township', e.target.value)} placeholder={t('ဥပမာ — ဗဟန်း')} autoFocus />
                      <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                    </div>
                  )}
                  <div className="hint">{t('တိုင်း/ပြည်နယ် ရွေးထားပါက ထိုတိုင်း၏ မြို့နယ်များ ပြမည် — အသစ်ဖြစ်လျှင်လည်း ထည့်နိုင်သည်')}</div>
                </div>
              </div>

              {!isPortal && (<>
              <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 12 }}>
                <button type="button" className="btn btn-sm" onClick={checkSimilar} disabled={similarBusy}
                  style={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', color: '#fff', border: 'none', boxShadow: '0 2px 8px rgba(99,102,241,0.35)', fontWeight: 600, letterSpacing: 0.3 }}>
                  {similarBusy ? t('စစ်နေသည်…') : t('🔍 ဆင်တူ စာရင်း စစ်ဆေးရန်')}
                </button>
                <span className="hint" style={{ margin: 0 }}>{t('မြို့နယ်/ရပ်ကွက်/လမ်း/အိမ်အမှတ် ဖြည့်ပြီး စစ်ပါ — Online ကြော်ငြာများ ထပ်နေမှု ကာကွယ်ရန်')}</span>
              </div>
              {similars.length > 0 && (
                <div style={{ marginTop: 10, padding: '10px 12px', border: '1px solid rgba(16,185,129,0.4)', borderRadius: 8, background: 'rgba(16,185,129,0.06)' }}>
                  <div className="bold" style={{ fontSize: 13 }}>{t('⚠️ ဆင်တူသော စာရင်းများ တွေ့ရှိသည် — ထပ်မံထည့်ရန် သေချာစေရန်')}:</div>
                  {similars.map((s) => (
                    <div key={s.id} className="row-between" style={{ padding: '6px 0', borderBottom: '1px dashed var(--border)' }}>
                      <div>
                        <div className="bold" style={{ fontSize: 13 }}>{s.title} <span className="muted text-xs">({s.code})</span></div>
                        <div className="muted text-xs">{[s.township, s.ward_village, s.street, s.lot_no].filter(Boolean).join('၊ ') || '—'}</div>
                        <div className="text-xs" style={{ color: 'var(--brand, #059669)' }}>{s.reason}</div>
                      </div>
                      <div className="text-right">
                        <div className="bold" style={{ fontSize: 13 }}>{s.price != null ? fmtNum(s.price, s.currency) : '—'}</div>
                        <Link to={`/app/properties/${s.id}`} className="text-xs" style={{ color: 'var(--brand, #059669)' }}>{t('ကြည့်ရန်')} →</Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {checkedOnce && !similarBusy && similars.length === 0 && (
                <div className="hint" style={{ marginTop: 8 }}>{t('✅ ဆင်တူစာရင်း မတွေ့ပါ — အသစ်ထည့်နိုင်သည်')}</div>
              )}
              </>)}

              {secWrap('land', '🏛️', t('မြေမှတ်တမ်း — ပိုင်ဆိုင်မှု အသေးစိတ်'), (
              <>
              <div className="card-title" style={{ marginTop: 8 }}>{t('🏛️ မြေမှတ်တမ်း (ပိုင်ဆိုင်မှု အသေးစိတ်)')}</div>
              <div className="grid grid-2 grid-stack">
                <div className="field">
                  <label>{t('အဆောက်အဦး / အိမ် / ကွင်းအမည်')}</label>
                  <input className="input" value={form.building_name} onChange={(e) => set('building_name', e.target.value)} placeholder={t('ဥပမာ — ရွှေလှိုင်အိမ်ရာ')} />
                </div>
                <div className="field">
                  <label>{t('ရပ်ကွက် / ကျေးရွာ')} <span className="text-xs muted">({t('ရွေးချယ်')})</span></label>
                  <SearchableSelect
                    options={allWards}
                    value={newOpts.ward_village || form.ward_village}
                    onChange={(v) => { setAddingOpt(null); clearNewOpt('ward_village'); set('ward_village', v); }}
                    emptyLabel={t('— ရွေးပါ —')}
                    addLabel={t('➕ ရပ်ကွက်/ကျေးရွာသစ် ထည့်မည်…')}
                    onAdd={(q) => addNewOpt('ward_village', q)}
                  />
                  {addingOpt === 'ward_village' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 ရပ်ကွက်/ကကျေြာသစ်_သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.ward_village || ''} onChange={(e) => setNewLocOpt('ward_village', e.target.value)} placeholder={t('ဥပမာ — အမှတ်(၁)ရပ်ကွက်')} autoFocus />
                      <div className="hint" style={{ marginBottom: 0 }}>{t('မြန်မာစာဖြင့်သာ ထည့်ပါ')}</div>
                    </div>
                  )}
                  <div className="hint">{t('မြို့နယ် ရွေးထားပါက ထိုမြို့နယ်၏ ရပ်ကွက်များ ပြမည် — အသစ်ဖြစ်လျှင်လည်း ထည့်နိုင်သည်')}</div>
                </div>
                <div className="field">
                  <label>{t('လမ်း')}</label>
                  <input className="input" value={form.street} onChange={(e) => set('street', e.target.value)} placeholder={t('ဥပမာ — ကျန်စစ်သားလမ်း')} />
                  <div className="hint">{t('Online ကြော်ငြာများ ဆင်တူစစ်ဆေးရာတွင် အသုံးပြုမည်')}</div>
                </div>
                <div className="field">
                  <label>{t('အိမ် / ကွင်း / အကွက်အမှတ်')}</label>
                  <input className="input mono" value={form.lot_no} onChange={(e) => set('lot_no', e.target.value)} placeholder={t('ဥပမာ — Lot 45 / ကွင်း(၁၂)')} />
                </div>
                <div className="field">
                  <label>{t('ဦးပိုင် / မြေကွက်အမှတ်')}</label>
                  <input className="input mono" value={form.parcel_no} onChange={(e) => set('parcel_no', e.target.value)} placeholder={t('ဥပမာ — မြေကွက် ၁၂၃')} />
                </div>
                <div className="field">
                  <label>{t('မြေအမျိုးအစား')}</label>
                  <SearchableSelect
                    options={labelOptions(allLandTypes)}
                    value={newOpts.land_type || form.land_type}
                    onChange={(v) => { setAddingOpt(null); clearNewOpt('land_type'); set('land_type', v); }}
                    emptyLabel={t('— ရွေးပါ —')}
                    addLabel={t('➕ မြေအမျိုးအစားသစ် ထည့်မည်…')}
                    onAdd={(q) => addNewOpt('land_type', q)}
                  />
                  {addingOpt === 'land_type' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 မြေအမျိုးအစားသစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.land_type || ''} onChange={(e) => setNewLocOpt('land_type', e.target.value)} placeholder={t('ဥပမာ — ဂရန်းမြေ')} autoFocus />
                    </div>
                  )}
                </div>
                <div className="field">
                  <label>{t('စာရွက်စာတမ်းအမျိုးအစား')}</label>
                  <SearchableSelect
                    options={labelOptions(allDocTypes)}
                    value={newOpts.doc_type || form.doc_type}
                    onChange={(v) => { setAddingOpt(null); clearNewOpt('doc_type'); set('doc_type', v); }}
                    emptyLabel={t('— ရွေးပါ —')}
                    addLabel={t('➕ စာရွက်စာတမ်းအမျိုးအစားသစ် ထည့်မည်…')}
                    onAdd={(q) => addNewOpt('doc_type', q)}
                  />
                  {addingOpt === 'doc_type' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 စာရွက်စာတမ်းအမျိုးအစားသစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.doc_type || ''} onChange={(e) => setNewLocOpt('doc_type', e.target.value)} placeholder={t('ဥပမာ — မြေလွှာ')} autoFocus />
                    </div>
                  )}
                </div>
                <div className="field">
                  <label>{t('ပိုင်ရှင် အသက်ရှိ / သေဆုံး')}</label>
                  <SearchableSelect
                    options={allOwnerStatuses.map(([k, v]) => ({ value: k, label: ownerStatusLabel(t, v) }))}
                    value={newOpts.owner_status || form.owner_status}
                    onChange={(v) => { setAddingOpt(null); clearNewOpt('owner_status'); set('owner_status', v); }}
                    emptyLabel={t('— ရွေးပါ —')}
                    addLabel={t('➕ ပိုင်ရှင်အခြေအနေသစ် ထည့်မည်…')}
                    onAdd={(q) => addNewOpt('owner_status', q)}
                  />
                  {addingOpt === 'owner_status' && (
                    <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                      <div className="muted text-xs mb-1">{t('🆕 ပိုင်ရှင်အခြေအနေသစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                      <input className="input" value={newOpts.owner_status || ''} onChange={(e) => setNewLocOpt('owner_status', e.target.value)} placeholder={t('ဥပမာ — သံသယရှိ')} autoFocus />
                    </div>
                  )}
                </div>
              </div>
              <TranslatableInput
                field="address"
                label={t('လိပ်စာ')}
                value={form.address}
                onChange={(v) => set('address', v)}
                i18n={i18n}
                onI18nChange={setI18n}
                inputProps={{ 'aria-label': t('လိပ်စာ') }}
              />
              </>))}
              {secWrap('desc', '📝', t('ဖော်ပြချက်'), (
              <div>
                {!isPortal && (
                <div style={{ marginBottom: 6 }}>
                  <button type="button" className="btn btn-outline btn-sm"
                    onClick={genDescription} disabled={genDesc} title={t('လက်ရှိ အချက်အလက်များမှ မြန်မာလို ကြော်ငြာစာသား အလိုအလျောက် ရေးပေးသည်')}>
                    {genDesc ? '…' : '✨ ဖော်ပြချက် auto-generate'}
                  </button>
                </div>
                )}
                <TranslatableInput
                  field="description"
                  label={t('ဖော်ပြချက်')}
                  value={form.description}
                  onChange={(v) => set('description', v)}
                  i18n={i18n}
                  onI18nChange={setI18n}
                  multiline
                  rows={6}
                  placeholder={t('အိမ်ခြံမြေ အကြောင်း အသေးစိတ် ရေးပါ')}
                />
              </div>
              ))}

              <div className="field">
                <label>{t('Tags (Key Search အတွက်)')}</label>
                <input className="input" value={form.tags.join(', ')}
                  onChange={(e) => set('tags', e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
                  placeholder={t('ထောင့်ကွက်, ကားပါကင်, လမ်းမတန်း')} />
                <div className="hint">{t('ကော်မာ (,) ဖြင့် ခြားပါ — ဤ tags များဖြင့်လည်း ရှာဖွေနိုင်သည်')}</div>
              </div>
            </div>
          )}

          {(tab === 'map' || importMode) && secWrap('map', '🗺️', t('မြေပုံ & နေရာ'), (
            <div>
              <div className="card-title">{t('ခြံကွက် / မြေပုံ ဆွဲရန်')}</div>
              <p className="text-sm muted mb-3">
                {t('ဘယ်ဘက်အပေါ်ရှိ')} <b>{t('ပုံသဏ္ဍာန်ဆွဲသည့် tool')}</b> {t('ကိုနှိပ်၍ မြေပုံပေါ်တွင် ခြံကွက်ဆွဲပါ — ဧက/စတုရန်းပေ ကို အလိုအလျောက် တွက်ပေးမည်။')}
                {t('နေရာအတိအကျသိလိုပါက')} "{t('မြေပုံပေါ်နေရာရွေးရန်')}" {t('ကိုနှိပ်၍ နေရာကို နှိပ်ပါ သို့မဟုတ် Google Maps လင့်ကို ချိတ်ပါ။')}
              </p>
              <MapDrawer
                polygon={polygon}
                latlng={marker}
                onChange={onMapChange}
                height={480}
                gmapLinkInit={form.google_map_url}
                // 🗺 QGIS မှ သွင်းထားသည့် အကွက် နံပါတ်များကို စာရင်းသွင်းစဉ်ပါ မြင်ရအောင်
                // (ကြည့်ရှုရန် အလွှာ — နေရာရွေး/ဆွဲခြင်းကို မနှောင့်ယှက်)
                plots
              />
              <div className="grid grid-2 grid-stack mt-4">
                <div className="field">
                  <label>Latitude</label>
                  <input className="input mono" value={form.latitude} onChange={(e) => set('latitude', e.target.value)} placeholder="16.8409" />
                </div>
                <div className="field">
                  <label>Longitude</label>
                  <input className="input mono" value={form.longitude} onChange={(e) => set('longitude', e.target.value)} placeholder="96.1735" />
                </div>
              </div>
            </div>))}

          {(tab === 'extras' || importMode) && secWrap('extra', '⚙️', t('အသေးစိတ် — အိပ်ခန်း/အထပ်/အကျိုးဆောင်/ကြော်ငြာ'), (
            <div>
              <div className="grid grid-3 grid-stack">
                <div className="field"><label>{t('အိပ်ခန်း')}</label><input className="input" type="number" value={form.bedrooms} onChange={(e) => set('bedrooms', e.target.value)} /></div>
                <div className="field"><label>{t('ရေချိုးခန်း')}</label><input className="input" type="number" value={form.bathrooms} onChange={(e) => set('bathrooms', e.target.value)} /></div>
                <div className="field"><label>{t('အထပ်')}</label><input className="input" type="number" value={form.floors} onChange={(e) => set('floors', e.target.value)} /></div>
              </div>
              <div className="grid grid-2 grid-stack">
                <div className="field">
                  <label>{t('မျက်နှာမူ')}</label>
                  <SearchableSelect options={labelOptions(OPTIONS.facings)} value={form.facing} onChange={(v) => set('facing', v)} emptyLabel={t('ရွေးပါ')} placeholder={t('မျက်နှာမူ')} />
                </div>
                <div className="field"><label>{t('ပိုင်ရှင်အမည်')}</label><input className="input" value={form.owner_name} onChange={(e) => set('owner_name', e.target.value)} /></div>
                <div className="field"><label>{t('ပိုင်ရှင်ဖုန်း')}</label><input className="input" value={form.owner_phone} onChange={(e) => set('owner_phone', e.target.value)} /></div>
              </div>
              {/* 🆕 New Projects — condo/development listings အတွက် project status + installment plan */}
              <div className="grid grid-2 grid-stack">
                <div className="field">
                  <label>{t('Project အခြေအနေ')} <span className="text-xs muted">({t('condo/development များ အတွက်')})</span></label>
                  <select className="input" value={form.project_status} onChange={(e) => set('project_status', e.target.value)}>
                    <option value="">{t('— မဟုတ်ပါ —')}</option>
                    <option value="pre_sale">{t('ကြိုတင်အရောင်း (Pre-sale)')}</option>
                    <option value="under_construction">{t('တည်ဆောက်နေဆဲ')}</option>
                    <option value="completed">{t('ပြီးစီးပြီး')}</option>
                  </select>
                </div>
                <div className="field">
                  <label>{t('အရစ်ကျ စနစ်')} <span className="text-xs muted">({t('ဥပမာ — 30% ရှေ့ငွေ · 24 လ')})</span></label>
                  <input className="input" value={form.payment_plan} onChange={(e) => set('payment_plan', e.target.value)} placeholder={t('ဥပမာ — 30% ရှေ့ငွေ · 24 လ')} />
                </div>
              </div>
              <div className="card-title" style={{ marginTop: 18 }}>{t('📣 Social Media ကြော်ငြာလင့်များ')} <span className="text-xs muted">({t('ဤအိမ်ခြံမြေ သီးသန့် — Website အသေးစိတ်မှာ ပြမည်')})</span></div>
              <SocialEditor rows={PROPERTY_SOCIAL_ROWS} form={form} set={set} />
              <div className="card-title" style={{ marginTop: 18 }}>📱 {t('Script Studio — FB/TikTok + Video Script ထုတ်ပေးရန်')} <span className="text-xs muted">({t('လက်ရှိ ဖောင်ဒေတာမှ Script Studio engine ဖြင့်')})</span></div>
              <button type="button" className="btn btn-accent" onClick={() => setShowSocial(true)}>✨ {t('FB / TikTok Script ထုတ်ပေးပါ')}</button>
              <SocialContentModal open={showSocial} onClose={() => setShowSocial(false)} form={form} />
              <div className="grid grid-2 grid-stack">
                <div className="field">
                  <label>{t('အကျိုးဆောင်')} <span className="text-xs muted">({isPortal ? t('ကိုယ့်ကုမ္ပဏီ/အကျိုးဆောင် အမည်') : t('စာရင်းမှ ရွေးပါ သို့မဟုတ် အသစ်ထည့်ပါ')})</span></label>
                  {isPortal ? (
                  <input className="input" value={form.agent_name} onChange={(e) => set('agent_name', e.target.value)} placeholder={t('ကုမ္ပဏီ/အေဂျင်စီ အမည်')} />
                  ) : (
                  <SearchableSelect
                    options={agents.map((a) => ({ value: a.name, label: a.phone ? `${a.name} (${a.phone})` : a.name }))}
                    value={form.agent_name}
                    onChange={(n) => {
                      setAddingAgent(false);
                      const a = agents.find((x) => x.name === n);
                      set('agent_name', n);
                      if (a) set('agent_phone', a.phone || '');
                    }}
                    emptyLabel={t('— အကျိုးဆောင် မရွေးပါ —')}
                    addLabel={t('➕ အကျိုးဆောင်သစ် ထည့်မည်…')}
                    onAdd={() => { setAddingAgent(true); set('agent_name', ''); set('agent_phone', ''); }}
                  />
                  )}
                </div>
                {!isPortal && addingAgent && (
                  <div className="field" style={{ padding: '10px 12px', border: '1px dashed var(--border)', borderRadius: 8 }}>
                    <div className="muted text-xs mb-1">{t('🆕 အကျိုးဆောင်သစ် — အမည် ထည့်လျှင် သိမ်းလိုက်သည်နှင့် စနစ်စာရင်းတွင် ပါသွားမည်')}</div>
                    <div className="grid grid-2 grid-stack">
                      <div className="field" style={{ margin: 0 }}><label>{t('အကျိုးဆောင် အမည်')} *</label><input className="input" value={newAgent.name} onChange={(e) => setNewAgent({ ...newAgent, name: e.target.value })} placeholder={t('ဦးမောင်မောင်')} autoFocus /></div>
                      <div className="field" style={{ margin: 0 }}><label>{t('အကျိုးဆောင် ဖုန်း')}</label><input className="input" value={newAgent.phone} onChange={(e) => setNewAgent({ ...newAgent, phone: e.target.value })} placeholder="09-…" /></div>
                    </div>
                  </div>
                )}
                <div className="field"><label>{t('အကျိုးဆောင် ဖုန်း')}</label><input className="input" value={form.agent_phone} onChange={(e) => set('agent_phone', e.target.value)} placeholder="09-…" disabled={!isPortal && addingAgent} /></div>
                {/* 📞 ဒုတိယ ဆက်သွယ်ရန် နံပါတ် — ကြော်ငြာ post များတွင် နံပါတ် ၂ ခု ပါလေ့ရှိသည်
                    (Social Post Import မှ အလိုအလျောက် ဖြည့်သည် · importMode တွင် တန်ဖိုးရှိမှသာ ပြ) */}
                {(!importMode || hasVal(form.agent_phone2)) && (
                  <div className="field"><label>{t('အကျိုးဆောင် ဖုန်း ၂')}</label><input className="input" value={form.agent_phone2} onChange={(e) => set('agent_phone2', e.target.value)} placeholder="09-…" disabled={!isPortal && addingAgent} /></div>
                )}
              </div>
              <div className="card-title" style={{ marginTop: 18 }}>{t('📡 Online ကြော်ငြာမှတ်တမ်း')} <span className="text-xs muted">({t('ကြော်ငြာတင်သည့်ဆိုက်မှ Data သွင်းရန် — ဈေးနှုန်းသမိုင်း timeline တွင် မှတ်တမ်းဝင်မည် · အိမ်ခြံမြေတစ်ခုတွင် ကြော်ငြာ အများအပြား ထည့်နိုင်သည်')})</span></div>
              {form.ads.length === 0 && <div className="hint">{t('ကြော်ငြာမှတ်တမ်း မရှိသေးပါ — အောက်မှ')} "{t('➕ ကြော်ငြာ ထပ်ထည့်မည်')}" {t('နှိပ်၍ စတင်ပါ')}</div>}
              {form.ads.map((ad, i) => (
                <div key={i} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', marginBottom: 8 }}>
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <span className="muted text-xs">{t('ကြော်ငြာ')} {i + 1}</span>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => removeAdRow(i)}
                      title={t('ဤကြော်ငြာ ဖယ်ရန် (သိမ်းထားသော သမိုင်းကို မဖျက်ပါ)')}>🗑 {t('ဖယ်ရန်')}</button>
                  </div>
                  <div className="grid grid-3 grid-stack">
                    <div className="field" style={{ margin: 0 }}><label>{t('ကြော်ငြာ ID')}</label><input className="input mono" value={ad.ad_id} onChange={(e) => setAdRow(i, 'ad_id', e.target.value)} placeholder={t('ဥပမာ — iMyanmar-12345')} /></div>
                    <div className="field" style={{ margin: 0 }}><label>{t('ကြော်ငြာတင်သည့် Website')}</label><input className="input" value={ad.ad_website} onChange={(e) => setAdRow(i, 'ad_website', e.target.value)} placeholder="iMyanmarHouse.com" /></div>
                    <div className="field" style={{ margin: 0 }}><label>{t('ကြော်ငြာတင်သည့်ရက်')}</label><input className="input" type="date" value={ad.ad_date} onChange={(e) => setAdRow(i, 'ad_date', e.target.value)} /></div>
                  </div>
                  <div style={{ marginTop: 10 }}>
                    <div className="field" style={{ margin: 0 }}>
                      <label>{t('ကြော်ငြာတင်သည့် ဈေးနှုန်း')}</label>
                      {/* ယူနစ် + ငွေကြေး — ဈေးရိုက်ကွက်နှင့် ကပ်လျက် အကျဉ်း */}
                      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                        <MoneyInput decimals={ad.ad_currency === 'MMK' && (ad.ad_unit || defUnit) !== 'kyat' ? 2 : 0}
                          value={ad.ad_currency === 'MMK' ? kyatToUnit(ad.ad_price, ad.ad_unit || defUnit) : ad.ad_price}
                          onChange={(v) => setAdRow(i, 'ad_price', ad.ad_currency === 'MMK' ? unitToKyat(v, ad.ad_unit || defUnit) : v)}
                          placeholder={ad.ad_currency === 'MMK' ? t('ကျပ်') : (ad.ad_currency || '')}
                          style={{ flex: 1, minWidth: 0 }} />
                        {ad.ad_currency === 'MMK' && (
                          <SearchableSelect style={{ width: 104, flex: '0 0 auto' }} options={PRICE_UNIT_OPTIONS} value={ad.ad_unit || defUnit}
                            onChange={(v) => setAdRow(i, 'ad_unit', v)} placeholder={t('ယူနစ်')} />
                        )}
                        <SearchableSelect style={{ width: 96, flex: '0 0 auto' }} options={OPTIONS.currencies} value={ad.ad_currency}
                          onChange={(v) => setAdRow(i, 'ad_currency', v)} placeholder={t('ငွေကြေး')} />
                      </div>
                      {ad.ad_currency === 'MMK' && ad.ad_price !== '' && ad.ad_price != null && (
                        // ad_price သည် ကျပ် (base) ဖြစ်နှင့်ပြီး — timeline/trend တွင် တူတူတန်ဖိုး မှတ်တမ်းဝင်မည်
                        <div className="hint" style={{ marginTop: 4 }}>= {Number(ad.ad_price).toLocaleString()} {t('ကျပ်')}</div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              <button type="button" className="btn btn-outline btn-sm" onClick={addAdRow} style={{ marginTop: 2 }}>{t('➕ ကြော်ငြာ ထပ်ထည့်မည်')}</button>
              <div className="hint" style={{ marginTop: 8 }}>{t('💡 ကြော်ငြာတစ်ခုစီ — website · ရက် · ဈေး သီးသန့် မှတ်တမ်းဝင်မည် · ဈေးနှုန်း/ရက်စွဲ/website ပြောင်းလျှင် timeline တွင် မှတ်တမ်းအသစ် ထပ်ပေါ်မည် — ကြော်ငြာ ID/website တူပါက အဟောင်းကို အလိုအလျောက် အစားထိုးသည်')}</div>
              <div className="field">
                <label>{t('အင်္ဂါရပ်များ')}</label>
                <div className="type-pills" style={{ marginTop: 6 }}>
                  {OPTIONS.features.map((f) => (
                    // 🌐 key/value = မြန်မာမူရင်း (DB ထဲ သိမ်းသည့် တန်ဖိုး) · ပြသစာသားသာ ဘာသာပြန်
                    <button key={f} type="button" className={`pill ${form.features?.[f] ? 'active' : ''}`} onClick={() => toggleFeature(f)}>
                      {t(f)}
                    </button>
                  ))}
                </div>
              </div>
            </div>))}

          <div className="row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
            {!importMode && (<>
            {tab !== 'info' && <button type="button" className="btn btn-outline" onClick={() => setTab(tab === 'extras' ? 'map' : 'info')}>{t('နောက်သို့')}</button>}
            {tab !== 'extras' && <button type="button" className="btn btn-outline" onClick={() => setTab(tab === 'info' ? 'map' : 'extras')}>{t('ရှေ့သို့')}</button>}
            </>)}
            <button type="button" className="btn btn-primary" onClick={handleSaveClick} disabled={busy}>{busy ? t('သိမ်းနေသည်…') : isEdit ? t('သိမ်းမည်') : t('ဖန်တီးမည်')}</button>
          </div>
        </form>
      </div>

      {isEdit && (
        <Modal open={askReset} onClose={() => setAskReset(false)} title={t('Last Update သတ်မှတ်ချိန်')} size="sm">
          <p style={{ lineHeight: 1.7 }}>
            {t('အိမ်ခြံမြေစာရင်း ပြင်ဆင်ပြီးပါပြီ (ပြင်ဆင်သည့် မှတ်တမ်းလဲ မှတ်တမ်းဝင်ပါမည်)။')}<br /><br />
            <b>Last Update</b> {t('ကို')} <b>{t('အခုပြင်ဆင်ချိန်မှ စသတ်မှတ်')}</b>{t('လိုပါသလား?')}<br />
            <span className="text-sm muted">{t('မသတ်မှတ်ပါက Data သွင်းသည့်နေ့မှ ဆက်တွက်နေပါမည်။')}</span>
          </p>
          <div className="row" style={{ justifyContent: 'flex-end', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-outline" disabled={busy} onClick={() => doSaveWithReset(false)}
              style={{ whiteSpace: 'normal', lineHeight: 1.35, textAlign: 'center' }}>
              {t('မလို — Data သွင်းသည့်နေ့မှ ဆက်တွက်မည်')}
            </button>
            <button className="btn btn-primary" disabled={busy} onClick={() => doSaveWithReset(true)}
              style={{ whiteSpace: 'normal', lineHeight: 1.35, textAlign: 'center' }}>
              {t('ဟုတ်သည် — အခုပြင်ဆင်ချိန်မှ သတ်မှတ်မည်')}
            </button>
          </div>
        </Modal>
      )}

      {/* အသစ်ထည့်ရန် Confirm Modal — Card View */}
      <Modal open={showConfirm} onClose={() => setShowConfirm(false)} title={t('✅ အတည်ပြုပါ')} size="md">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Header Card */}
          <div style={{ background: 'linear-gradient(135deg, #059669, #10b981)', borderRadius: 12, padding: '16px 18px', color: '#fff' }}>
            <div style={{ fontSize: 11, opacity: 0.85, marginBottom: 4 }}>{t('အိမ်ခြံမြေ အသစ် ထည့်မည်')}</div>
            <div style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.35 }}>{form.title || '—'}</div>
            <div style={{ fontSize: 12, opacity: 0.8, marginTop: 4 }}>{form.code || 'UMTK (auto)'} · {TYPE_LABELS[form.type] || form.type}</div>
          </div>
          {/* Data Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px' }}>
            {[
              [t('ရည်ရွယ်ချက်'), form.purpose === 'sale' ? t('ရောင်းရန်') : form.purpose === 'rent' ? t('ငှားရန်') : t('နှစ်မျိုးလုံး')],
              [t('အခြေအနေ'), STATUS_LABELS[form.status] || form.status],
              [t('ဈေးနှုန်း'), form.price ? `${Number(form.price).toLocaleString()} ${form.currency || 'MMK'}` : '—'],
              [t('ဧရိယာ'), form.area_value ? `${Number(form.area_value).toLocaleString()} ${UNIT_LABELS[form.area_unit] || form.area_unit}` : '—'],
              [t('မြို့နယ်'), form.township || '—'],
              [t('တိုင်း/ပြည်နယ်'), form.region || '—'],
              [t('အလျား×အနံ'), (form.dim_length && form.dim_width) ? `${form.dim_length}×${form.dim_width} ${t('ပေ')}` : '—'],
              [t('အိပ်ခန်း'), form.bedrooms || '—'],
            ].map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
                <span className="text-sm muted">{k}</span>
                <span className="text-sm bold" style={{ textAlign: 'right' }}>{v}</span>
              </div>
            ))}
          </div>
          {/* Description preview — နောက်ခံ/စာသား နှစ်ခုလုံး theme token ဖြစ်ရမည်။ ရှေးက fallback အဖြူ (#f8fafc)
              box ပေါ် dark mode ၏ --text-2 (ပေါ့သောအရောင်) မိရာ စာမမြင်ရဖြစ်ခဲ့သည် —
              --card-2 ကို base.css တွင် light/dark နှစ်ဘီးလုံး သတ်မှတ်ပြီး */}
          {form.description && (
            <div style={{ background: 'var(--card-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', fontSize: 12, color: 'var(--text-2)', lineHeight: 1.5, maxHeight: 80, overflow: 'hidden' }}>
              {form.description.slice(0, 200)}{form.description.length > 200 ? '…' : ''}
            </div>
          )}
          <div className="text-sm muted" style={{ textAlign: 'center' }}>{t('ဤအချက်အလက်များဖြင့် သိမ်းမည်လား?')}</div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
          <button className="btn btn-outline" onClick={() => setShowConfirm(false)}>{t('ပြန်ပြင်မည်')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={() => { setShowConfirm(false); save({ preventDefault: () => {} }); }}
            style={{ background: 'linear-gradient(135deg, #059669, #10b981)', border: 'none', boxShadow: '0 2px 8px rgba(5,150,105,0.35)' }}>
            {busy ? t('သိမ်းနေသည်…') : `✅ ${t('သိမ်းမည်')}`}
          </button>
        </div>
      </Modal>

      {/* မူလပုံ ပြသပုံ (focal point) ချိန်ညှိရန် */}
      <CoverPosModal
        open={!!coverPosFor}
        media={coverPosFor}
        onClose={() => setCoverPosFor(null)}
        onSaved={(m) => {
          // သိမ်းထားသော နေရာကို စာရင်းထဲ ချက်ချင်း ပြန်ပြရန်
          if (m) setMediaList((l) => l.map((x) => (x.id === m.id ? m : x)));
        }}
      />
    </div>
  );
}
